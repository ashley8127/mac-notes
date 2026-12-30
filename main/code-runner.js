// CozyInk — code-box runner (1.1).
// Runs ONLY the code the user typed in their own code box, through
// compilers/interpreters already installed on this Mac. Every
// process is spawned with an argument array (never a shell, so no
// interpolation), in a throwaway folder under userData/tmp, with a
// hard timeout and an output cap. JavaScript runs in the renderer
// sandbox instead (renderer/code-box.js); HTML/CSS preview there.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const TIMEOUT_MS = 5000;
const OUTPUT_CAP = 64 * 1024;
const CODE_CAP = 200 * 1024;
// A GUI-launched app inherits a minimal PATH on macOS, so look in
// the usual install locations too. On Windows, compilers usually
// live under Program Files / a JDK / MinGW and may not be on PATH.
const IS_WIN = process.platform === 'win32';
const EXTRA_DIRS = IS_WIN
  ? [process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin') : '',
     'C:\\Program Files\\Java', 'C:\\msys64\\mingw64\\bin', 'C:\\MinGW\\bin',
     'C:\\Program Files\\LLVM\\bin', 'C:\\Program Files\\nodejs',
     process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Python') : '']
      .filter(Boolean)
  : ['/usr/bin', '/bin', '/usr/local/bin', '/opt/homebrew/bin'];
function toolNames(base) {
  return IS_WIN ? base.map((n) => (n.endsWith('.exe') ? n : n + '.exe')) : base;
}

function findTool(names) {
  names = toolNames(names);
  let dirs = [...(process.env.PATH || '').split(path.delimiter), ...EXTRA_DIRS]
    .filter((d) => !/WindowsApps/i.test(d || '')); // Store stub
  if (IS_WIN) {
    // e.g. C:\Program Files\Java\jdk-21\bin\javac.exe,
    // ...\Programs\Python\Python312\python.exe
    const extra = [];
    for (const d of EXTRA_DIRS) {
      try {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          if (e.isDirectory()) extra.push(path.join(d, e.name), path.join(d, e.name, 'bin'));
        }
      } catch (err) { /* dir absent */ }
    }
    dirs = dirs.concat(extra);
  }
  for (const name of names) {
    for (const dir of dirs) {
      if (!dir) continue;
      const full = path.join(dir, name);
      try {
        fs.accessSync(full, fs.constants.X_OK);
        return full;
      } catch (e) { /* keep looking */ }
    }
  }
  return null;
}

/* Spawn one process (args array, no shell), feed optional stdin,
   collect stdout+stderr up to the cap, kill on timeout.
   Resolves {code, stdout, stderr, timedOut, capped, spawnError}. */
function runProcess(cmd, args, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd || undefined,
        shell: false,
        env: Object.assign({}, process.env, {
          PATH: [...EXTRA_DIRS, process.env.PATH || ''].join(path.delimiter),
        }),
      });
    } catch (e) {
      resolve({ code: null, stdout: '', stderr: '', spawnError: e });
      return;
    }
    let stdout = '', stderr = '', capped = false, timedOut = false, done = false;
    const finish = (code, spawnError) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, capped, spawnError });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch (e) { /* already gone */ }
    }, opts.timeoutMs || TIMEOUT_MS);
    const collect = (which) => (chunk) => {
      const text = chunk.toString('utf8');
      if (which === 'out') stdout += text; else stderr += text;
      if (stdout.length + stderr.length > OUTPUT_CAP && !capped) {
        capped = true;
        try { child.kill('SIGKILL'); } catch (e) { /* already gone */ }
      }
    };
    if (child.stdout) child.stdout.on('data', collect('out'));
    if (child.stderr) child.stderr.on('data', collect('err'));
    child.on('error', (e) => finish(null, e));
    child.on('close', (code) => finish(code, null));
    if (child.stdin) {
      child.stdin.on('error', () => { /* process may exit early */ });
      child.stdin.end(opts.input || '');
    }
  });
}

/* Turn raw compiler/interpreter output into a short, friendly
   message: no temp-file paths, no caret/note dumps, at most the
   first couple of real problems, each with its line number. */
function cleanProblem(line) {
  return String(line || '')
    .replace(/^(?:[A-Za-z]:)?[\/][^:]*[\/](?:main|Main|[A-Za-z_$][\w$]*)\.(?:cpp|java|py):(\d+)(?::\d+)?:\s*/i, 'Line $1: ')
    .replace(/^(?:main|Main|[A-Za-z_$][\w$]*)\.(?:cpp|java|py):(\d+)(?::\d+)?:\s*/i, 'Line $1: ')
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .trim().slice(0, 240);
}
function summarizeError(raw, languageLabel, phase) {
  const text = String(raw || '');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (languageLabel === 'Python') {
    const at = /File "[^"]*", line (\d+)/.exec(text);
    const last = lines.filter((l) => !/^File "/.test(l) &&
      !/^[~^| ]+$/.test(l)).pop() || 'Something went wrong.';
    return 'Python stopped' + (at ? ' on line ' + at[1] : '') + ': ' +
      cleanProblem(last) + '\nCheck that line, fix it, then press Run again.';
  }
  if (phase === 'compile') {
    const problems = lines.filter((l) => /\berror\b/i.test(l) &&
      !/^\d+ errors? generated/i.test(l))
      .map((l) => cleanProblem(l.replace(/\berror:\s*/i, '')))
      .filter((l, i, a) => l && a.indexOf(l) === i).slice(0, 2);
    const head = "Your " + languageLabel + " code didn't compile yet. " +
      'Fix ' + (problems.length > 1 ? 'these first:' : 'this first:');
    return problems.length
      ? head + '\n' + problems.map((l) => '• ' + l).join('\n')
      : head + '\nCheck the code for a typo or a missing semicolon/bracket.';
  }
  const exc = lines.find((l) => /Exception|Error/.test(l) &&
    !/^Exception in thread/.test(l)) ||
    (lines.find((l) => /^Exception in thread/.test(l)) || '')
      .replace(/^Exception in thread "[^"]*"\s*/, '');
  const first = cleanProblem(exc || lines.find((l) =>
    !/^(at\s|Traceback|\^|~)/.test(l)) || '');
  return 'Your ' + languageLabel + (languageLabel === 'SQL' ? '' : ' program') +
    ' stopped with an error' +
    (first ? ': ' + first : '.') +
    '\nCheck the code, fix it, then press Run again.';
}

function result(r, label, opts) {
  opts = opts || {};
  const languageLabel = opts.languageLabel || label;
  let output = r.stdout ? r.stdout.replace(/\n$/, '') : '';
  if (r.capped && output) output += '\n… (output truncated)';
  if (r.timedOut) {
    return { ok: false, timedOut: true, output,
      error: 'Timed out — check for an endless loop.' };
  }
  if (r.spawnError) {
    return { ok: false, output: '',
      error: 'Could not start ' + label + ' on this computer. ' +
        'It may not be installed — install it, then press Run again.' };
  }
  if (r.code !== 0) {
    // Never dump raw stderr: stdout (what the program printed) stays,
    // the failure itself is summarised in plain language.
    if (opts.phase === 'compile') output = '';
    return { ok: false, output, exitCode: r.code,
      error: summarizeError(r.stderr || (opts.phase === 'compile' ? r.stdout : ''),
        languageLabel, opts.phase) };
  }
  return { ok: true, output, exitCode: 0 };
}

function missing(toolLabel, hint) {
  return { ok: false, output: '',
    error: toolLabel + ' is not installed on this computer. ' + hint };
}

/* Java: run the public class the user wrote; a bare snippet with no
   class at all is wrapped in Main.main so practice lines just run. */
function javaSource(code) {
  const pub = /public\s+(?:final\s+|abstract\s+)?class\s+([A-Za-z_$][\w$]*)/.exec(code);
  if (pub) return { className: pub[1], source: code };
  const any = /\bclass\s+([A-Za-z_$][\w$]*)/.exec(code);
  if (any) return { className: any[1], source: code };
  return { className: 'Main',
    source: 'public class Main {\n  public static void main(String[] args) {\n' +
      code + '\n  }\n}\n' };
}

async function runCode(baseDir, input) {
  const language = input && input.language;
  const code = String((input && input.code) || '');
  if (code.length > CODE_CAP) {
    return { ok: false, output: '', error: 'That code is too long to run (over 200 KB).' };
  }
  if (!code.trim()) {
    return { ok: false, output: '', error: 'Write some code first, then press Run.' };
  }
  const tmpRoot = path.join(baseDir, 'tmp');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmpRoot, 'code-' +
    crypto.randomBytes(4).toString('hex') + '-'));
  try {
    if (language === 'python') {
      const python = findTool(IS_WIN ? ['py', 'python', 'python3'] : ['python3', 'python']);
      if (!python) return missing('Python 3 (python3)', 'Install it from python.org' + (IS_WIN ? ' (tick "Add python.exe to PATH")' : '') + ', then try again.');
      const file = path.join(dir, 'main.py');
      fs.writeFileSync(file, code);
      return result(await runProcess(python, ['-u', file], { cwd: dir }), 'Python 3',
        { languageLabel: 'Python', phase: 'run' });
    }
    if (language === 'cpp') {
      const compiler = findTool(IS_WIN ? ['g++', 'clang++', 'c++'] : ['clang++', 'g++', 'c++']);
      if (!compiler) {
        return missing('A C++ compiler (looked for ' +
          (IS_WIN ? 'g++, clang++' : 'clang++, g++') + ')',
          IS_WIN ? 'Install MinGW-w64 or LLVM and add its bin folder to PATH, then try again.'
                 : 'Install the Xcode Command Line Tools (xcode-select --install), then try again.');
      }
      const src = path.join(dir, 'main.cpp');
      const bin = path.join(dir, IS_WIN ? 'main.exe' : 'main');
      fs.writeFileSync(src, code);
      const built = await runProcess(compiler,
        ['-std=c++17', '-O0', '-o', bin, src], { cwd: dir });
      if (built.timedOut || built.spawnError || built.code !== 0) {
        return result(built, 'the C++ compiler',
          { languageLabel: 'C++', phase: 'compile' });
      }
      return result(await runProcess(bin, [], { cwd: dir }), 'your C++ program',
        { languageLabel: 'C++', phase: 'run' });
    }
    if (language === 'java') {
      const javac = findTool(['javac']);
      const java = findTool(['java']);
      if (!javac || !java) {
        return missing('Java (the javac compiler)',
          'Install a JDK (e.g. from adoptium.net), then try again.');
      }
      const { className, source } = javaSource(code);
      const src = path.join(dir, className + '.java');
      fs.writeFileSync(src, source);
      const built = await runProcess(javac, [src], { cwd: dir });
      if (built.timedOut || built.spawnError || built.code !== 0) {
        return result(built, 'the Java compiler (javac)',
          { languageLabel: 'Java', phase: 'compile' });
      }
      return result(await runProcess(java, ['-cp', dir, className], { cwd: dir }),
        'your Java program', { languageLabel: 'Java', phase: 'run' });
    }
    if (language === 'sql') {
      const sqlite = findTool(['sqlite3']);
      if (!sqlite) {
        return missing('SQLite (sqlite3), which SQL needs to run here',
          'Install sqlite3, then try again — or pick another language ' +
          'from the picker on the code box.');
      }
      // Fresh in-memory database each run; code arrives on stdin.
      return result(await runProcess(sqlite,
        ['-batch', '-header', '-column', ':memory:'],
        { cwd: dir, input: code.endsWith('\n') ? code : code + '\n' }),
        'SQLite (sqlite3)', { languageLabel: 'SQL', phase: 'run' });
    }
    return { ok: false, output: '',
      error: 'Pick a language from the picker on the code box ' +
        '(C++, Python, Java, JavaScript, HTML, CSS or SQL), then press Run.' };
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* noop */ }
  }
}


/* ---- Interactive sessions (1.7.1) ----------------------------------
   Run used to close stdin immediately, so input()/cin/Scanner/
   prompt() could never receive anything. A session keeps the
   process alive: stdout streams to the renderer as it is printed
   (prompts included — Python runs -u, JS writes prompts sync),
   the user types a line in the Output area and it is written to
   the process stdin, terminal-style. Stderr is collected (not
   streamed) so failures still get the friendly summary. A long
   cap (2 min) replaces the old 5s kill so waiting for input is
   fine; Stop ends the session at once. */
const SESSION_TIMEOUT_MS = 120 * 1000;
const COMPILE_TIMEOUT_MS = 20000;
const sessions = new Map();

function jsSource(code) {
  // prompt()/input() read one line synchronously from stdin, like
  // Python input(). Runs under Electron-as-Node (or plain Node in
  // tests) so stdin is real. Top-level return/await keep working.
  return [
    "'use strict';",
    "const __fs = require('fs');",
    'function __readLine(promptText) {',
    "  if (promptText != null && promptText !== '') __fs.writeSync(1, String(promptText));",
    '  const bytes = []; const buf = Buffer.alloc(1);',
    '  for (;;) {',
    '    let n = 0;',
    '    try { n = __fs.readSync(0, buf, 0, 1, null); } catch (e) { n = 0; }',
    '    if (!n) break;',
    '    if (buf[0] === 10) break;',
    '    if (buf[0] !== 13) bytes.push(buf[0]);',
    '  }',
    "  return Buffer.from(bytes).toString('utf8');",
    '}',
    'globalThis.prompt = __readLine;',
    'globalThis.input = __readLine;',
    '(async () => {',
    '  try {',
    '    const __ret = await (async () => {',
    code,
    '    })();',
    "    if (__ret !== undefined) console.log(__ret);",
    '  } catch (e) {',
    "    console.error(e && e.message ? e.message : String(e));",
    '    process.exitCode = 1;',
    '  }',
    '})();',
    '',
  ].join('\n');
}

function spawnSession(id, cmd, args, opts, onEvent) {
  opts = opts || {};
  let child;
  try {
    child = spawn(cmd, args, {
      cwd: opts.cwd || undefined,
      shell: false,
      env: Object.assign({}, process.env, opts.env || {}, {
        PATH: [...EXTRA_DIRS, process.env.PATH || ''].join(path.delimiter),
      }),
    });
  } catch (e) {
    return { ok: false, output: '', error: 'Could not start ' + opts.label +
      ' on this computer. It may not be installed — install it, then press Run again.' };
  }
  const pending = sessions.get(id);
  const s = { id, child, stdout: '', stderr: '', capped: false,
    timedOut: false, stopped: !!(pending && pending.stopped),
    done: false, dir: opts.dir,
    label: opts.label, languageLabel: opts.languageLabel };
  sessions.set(id, s);
  const finish = (code, spawnError) => {
    if (s.done) return;
    s.done = true;
    clearTimeout(s.timer);
    sessions.delete(id);
    if (s.dir) { try { fs.rmSync(s.dir, { recursive: true, force: true }); } catch (e) { /* noop */ } }
    let res;
    if (s.stopped) {
      res = { ok: false, stopped: true, output: s.stdout.replace(/\n$/, ''),
        error: 'Stopped.' };
    } else if (s.capped) {
      res = { ok: false, capped: true, output: s.stdout.replace(/\n$/, ''),
        error: '… (output truncated — the program printed too much)' };
    } else if (s.timedOut) {
      res = { ok: false, timedOut: true, output: s.stdout.replace(/\n$/, ''),
        error: 'Timed out after ' + Math.round(SESSION_TIMEOUT_MS / 1000) +
          's — check for an endless loop, then press Run again.' };
    } else {
      res = result({ code, stdout: s.stdout, stderr: s.stderr,
        capped: s.capped, spawnError }, s.label,
        { languageLabel: s.languageLabel, phase: 'run' });
    }
    try { onEvent({ type: 'done', sessionId: id, result: res }); } catch (e) { /* noop */ }
  };
  s.timer = setTimeout(() => {
    s.timedOut = true;
    try { child.kill('SIGKILL'); } catch (e) { /* gone */ }
  }, SESSION_TIMEOUT_MS);
  if (child.stdout) child.stdout.on('data', (chunk) => {
    let text = chunk.toString('utf8');
    const room = OUTPUT_CAP - s.stdout.length - s.stderr.length;
    if (text.length > room) {
      text = text.slice(0, Math.max(0, room));
      if (!s.capped) {
        s.capped = true;
        try { child.kill('SIGKILL'); } catch (e) { /* gone */ }
      }
    }
    if (!text) return;
    s.stdout += text;
    try { onEvent({ type: 'output', sessionId: id, text }); } catch (e) { /* noop */ }
  });
  if (child.stderr) child.stderr.on('data', (chunk) => {
    // Cap stderr too: an endless stderr loop must not grow the
    // string until the main process dies.
    const room = OUTPUT_CAP - s.stdout.length - s.stderr.length;
    if (room <= 0) {
      if (!s.capped) {
        s.capped = true;
        try { child.kill('SIGKILL'); } catch (e) { /* gone */ }
      }
      return;
    }
    s.stderr += chunk.toString('utf8').slice(0, room);
  });
  child.on('error', (e) => finish(null, e));
  child.on('close', (code) => finish(code, null));
  if (child.stdin) child.stdin.on('error', () => { /* exited early */ });
  if (opts.feedStdin != null && child.stdin) {
    // SQL: the code itself arrives on stdin, then EOF.
    child.stdin.end(opts.feedStdin);
  } else if (child.stdin && pending) {
    // Lines typed while compiling were queued, not lost.
    for (const line of pending.queue || []) {
      try { child.stdin.write(line); } catch (e) { /* gone */ }
    }
    if (pending.endInput) { try { child.stdin.end(); } catch (e) { /* gone */ } }
  }
  if (s.stopped) { try { child.kill('SIGKILL'); } catch (e) { /* gone */ } }
  return { ok: true, sessionId: id };
}

/* Start an interactive run. Resolves {ok:true, sessionId} once the
   program is running (after compiling), or a friendly error result.
   onEvent receives {type:'output', text} chunks and a final
   {type:'done', result}. */
async function startSession(baseDir, input, onEvent) {
  const language = input && input.language;
  const code = String((input && input.code) || '');
  const id = String((input && input.sessionId) || '') ||
    crypto.randomBytes(6).toString('hex');
  if (sessions.has(id)) stopSession(id);
  if (code.length > CODE_CAP) {
    return { ok: false, output: '', error: 'That code is too long to run (over 200 KB).' };
  }
  if (!code.trim()) {
    return { ok: false, output: '', error: 'Write some code first, then press Run.' };
  }
  const tmpRoot = path.join(baseDir, 'tmp');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmpRoot, 'code-' +
    crypto.randomBytes(4).toString('hex') + '-'));
  // Register before compiling so Stop / typed lines / End input
  // during compilation are queued instead of silently lost.
  const pending = { id, pending: true, queue: [], stopped: false,
    endInput: false, done: false };
  sessions.set(id, pending);
  const fail = (res) => {
    if (sessions.get(id) === pending) sessions.delete(id);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* noop */ }
    return res;
  };
  const stoppedWhileCompiling = () => {
    if (!pending.stopped) return null;
    sessions.delete(id);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* noop */ }
    try { onEvent({ type: 'done', sessionId: id,
      result: { ok: false, stopped: true, output: '', error: 'Stopped.' } }); }
    catch (e) { /* noop */ }
    return { ok: true, sessionId: id };
  };
  const compile = async (cmd, args, label, languageLabel) => {
    const built = await runProcess(cmd, args,
      { cwd: dir, timeoutMs: COMPILE_TIMEOUT_MS });
    if (built.timedOut || built.spawnError || built.code !== 0) {
      return result(built, label, { languageLabel, phase: 'compile' });
    }
    return null;
  };
  if (language === 'python') {
    const python = findTool(IS_WIN ? ['py', 'python', 'python3'] : ['python3', 'python']);
    if (!python) return fail(missing('Python 3 (python3)', 'Install it from python.org' + (IS_WIN ? ' (tick "Add python.exe to PATH")' : '') + ', then try again.'));
    const file = path.join(dir, 'main.py');
    fs.writeFileSync(file, code);
    return spawnSession(id, python, ['-u', file],
      { cwd: dir, dir, label: 'Python 3', languageLabel: 'Python' }, onEvent);
  }
  if (language === 'javascript') {
    const file = path.join(dir, 'main.js');
    fs.writeFileSync(file, jsSource(code));
    return spawnSession(id, process.execPath, [file],
      { cwd: dir, dir, label: 'JavaScript', languageLabel: 'JavaScript',
        env: { ELECTRON_RUN_AS_NODE: '1' } }, onEvent);
  }
  if (language === 'cpp') {
    const compiler = findTool(IS_WIN ? ['g++', 'clang++', 'c++'] : ['clang++', 'g++', 'c++']);
    if (!compiler) {
      return fail(missing('A C++ compiler (looked for ' +
        (IS_WIN ? 'g++, clang++' : 'clang++, g++') + ')',
        IS_WIN ? 'Install MinGW-w64 or LLVM and add its bin folder to PATH, then try again.'
               : 'Install the Xcode Command Line Tools (xcode-select --install), then try again.'));
    }
    const src = path.join(dir, 'main.cpp');
    const bin = path.join(dir, IS_WIN ? 'main.exe' : 'main');
    fs.writeFileSync(src, code);
    const err = await compile(compiler, ['-std=c++17', '-O0', '-o', bin, src],
      'the C++ compiler', 'C++');
    if (err) return fail(err);
    const stoppedCpp = stoppedWhileCompiling();
    if (stoppedCpp) return stoppedCpp;
    return spawnSession(id, bin, [],
      { cwd: dir, dir, label: 'your C++ program', languageLabel: 'C++' }, onEvent);
  }
  if (language === 'java') {
    const javac = findTool(['javac']);
    const java = findTool(['java']);
    if (!javac || !java) {
      return fail(missing('Java (the javac compiler)',
        'Install a JDK (e.g. from adoptium.net), then try again.'));
    }
    const { className, source } = javaSource(code);
    const src = path.join(dir, className + '.java');
    fs.writeFileSync(src, source);
    const err = await compile(javac, [src], 'the Java compiler (javac)', 'Java');
    if (err) return fail(err);
    const stoppedJava = stoppedWhileCompiling();
    if (stoppedJava) return stoppedJava;
    return spawnSession(id, java, ['-cp', dir, className],
      { cwd: dir, dir, label: 'your Java program', languageLabel: 'Java' }, onEvent);
  }
  if (language === 'sql') {
    const sqlite = findTool(['sqlite3']);
    if (!sqlite) {
      return fail(missing('SQLite (sqlite3), which SQL needs to run here',
        'Install sqlite3, then try again — or pick another language ' +
        'from the picker on the code box.'));
    }
    return spawnSession(id, sqlite,
      ['-batch', '-header', '-column', ':memory:'],
      { cwd: dir, dir, label: 'SQLite (sqlite3)', languageLabel: 'SQL',
        feedStdin: code.endsWith('\n') ? code : code + '\n' }, onEvent);
  }
  return fail({ ok: false, output: '',
    error: 'Pick a language from the picker on the code box ' +
      '(C++, Python, Java, JavaScript, HTML, CSS or SQL), then press Run.' });
}

function writeSession(id, text) {
  const s = sessions.get(String(id || ''));
  if (!s || s.done) return false;
  if (s.pending) { s.queue.push(String(text == null ? '' : text)); return true; }
  if (!s.child.stdin || s.child.stdin.destroyed) return false;
  try { s.child.stdin.write(String(text == null ? '' : text)); return true; }
  catch (e) { return false; }
}
function endSessionInput(id) {
  const s = sessions.get(String(id || ''));
  if (!s || s.done) return false;
  if (s.pending) { s.endInput = true; return true; }
  if (!s.child.stdin) return false;
  try { s.child.stdin.end(); return true; } catch (e) { return false; }
}
function stopSession(id) {
  const s = sessions.get(String(id || ''));
  if (!s || s.done) return false;
  s.stopped = true;
  if (s.child) { try { s.child.kill('SIGKILL'); } catch (e) { /* gone */ } }
  return true;
}

module.exports = { runCode, startSession, writeSession, endSessionInput, stopSession, jsSource, findTool, javaSource, toolNames, summarizeError, IS_WIN, TIMEOUT_MS, SESSION_TIMEOUT_MS, OUTPUT_CAP };
