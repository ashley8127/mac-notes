#!/usr/bin/env node
/* Embed the CozyInk icon + version strings into the Windows exe.
 *
 * Usage:
 *   node tools/embed-win-icon.js [path-to-CozyInk.exe]
 *                                [--icon build/icon.ico]
 *                                [--version x.y.z]
 *
 * Why this exists: package.json sets win.signAndEditExecutable=false
 * because electron-builder's executable editor (rcedit) needs Wine
 * when cross-building on Linux, so electron-builder leaves the stock
 * Electron icon and Electron version strings in CozyInk.exe. The NSIS
 * shortcuts point at CozyInk.exe icon 0, so the desktop/Start-menu/
 * taskbar icon was the Electron logo even though the installer
 * itself (MUI_ICON) had the sakura icon.
 *
 * resedit is a pure-JS PE resource editor (already in the tree as an
 * app-builder-lib dependency; declared in devDependencies so this
 * script does not rely on a transitive dep), so it can rewrite the
 * icon group + version info on Linux with no Wine. build-release.js
 * runs this on dist/win-unpacked/CozyInk.exe after electron-builder
 * packs win-unpacked and before makensis builds the installer.
 *
 * The exe is unsigned (per-user NSIS, no cert), so a strict parse is
 * used on purpose: if a signed exe ever shows up here this throws
 * instead of silently stripping the signature.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ResEdit = require('resedit');

const repo = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));

const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}
const exePath = path.resolve(
  args.find((a) => !a.startsWith('--') && a !== argValue('--icon') && a !== argValue('--version')) ||
    path.join(repo, 'dist', 'win-unpacked', 'CozyInk.exe'));
const iconPath = path.resolve(argValue('--icon') || path.join(repo, 'build', 'icon.ico'));
const version = argValue('--version') || pkg.version;
const productName = (pkg.build && pkg.build.productName) || 'CozyInk';
// Matches the Publisher written by tools/cozyink-installer.nsi.
const companyName = 'ashley8127';
const LANG_EN_US = 1033;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
function iconPayload(item) {
  // RawIconItem (PNG-based, all of build/icon.ico) keeps its bytes in
  // .bin; IconItem (BMP-based) regenerates them.
  return item.isRaw() ? Buffer.from(item.bin) : Buffer.from(item.generate());
}

function main() {
  if (!fs.existsSync(exePath)) throw new Error('exe not found: ' + exePath);
  if (!fs.existsSync(iconPath)) throw new Error('icon not found: ' + iconPath);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('bad version: ' + version);

  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(iconPath));
  if (!iconFile.icons.length) throw new Error('no icons in ' + iconPath);
  const wantHashes = iconFile.icons.map((it) => sha256(iconPayload(it.data)));

  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath));
  const res = ResEdit.NtExecutableResource.from(exe);

  // Replace every existing icon group (Electron ships one: id 1,
  // en-US) so whichever group Windows picks for icon 0 is ours; if
  // there is somehow none, create that same group.
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const targets = groups.length
    ? groups.map((g) => ({ id: g.id, lang: g.lang }))
    : [{ id: 1, lang: LANG_EN_US }];
  for (const t of targets) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      res.entries, t.id, t.lang, iconFile.icons.map((it) => it.data));
  }

  // Version strings: stock Electron says ProductName/FileDescription
  // "Electron", CompanyName "GitHub, Inc.", version = Electron's.
  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = viList[0] || ResEdit.Resource.VersionInfo.createEmpty();
  if (!viList[0]) vi.lang = LANG_EN_US;
  // Sets VS_FIXEDFILEINFO file/product version (x.y.z.0) and the
  // matching strings; the exact x.y.z strings are written below.
  vi.setFileVersion(version, LANG_EN_US);
  vi.setProductVersion(version, LANG_EN_US);
  vi.setStringValues({ lang: LANG_EN_US, codepage: 1200 }, {
    ProductName: productName,
    FileDescription: productName,
    CompanyName: companyName,
    FileVersion: version,
    ProductVersion: version,
    InternalName: productName + '.exe',
    OriginalFilename: productName + '.exe',
  });
  // The stock Electron copyright line is not ours to ship.
  vi.removeStringValue({ lang: LANG_EN_US, codepage: 1200 }, 'LegalCopyright');
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  const out = Buffer.from(exe.generate());

  // Verify the generated binary before touching the exe on disk:
  // re-parse it and prove the icon group payloads are byte-identical
  // to build/icon.ico and the version strings stuck.
  const checkExe = ResEdit.NtExecutable.from(out);
  const checkRes = ResEdit.NtExecutableResource.from(checkExe);
  const checkGroups = ResEdit.Resource.IconGroupEntry.fromEntries(checkRes.entries);
  if (checkGroups.length !== targets.length) {
    throw new Error('icon group count changed: ' + checkGroups.length);
  }
  for (const g of checkGroups) {
    const got = g.icons.map((icon) => {
      const entry = checkRes.entries.find(
        (e) => e.type === 3 && e.id === icon.iconID && e.lang === g.lang);
      if (!entry) throw new Error('missing RT_ICON id ' + icon.iconID);
      return sha256(Buffer.from(entry.bin));
    });
    if (JSON.stringify(got) !== JSON.stringify(wantHashes)) {
      throw new Error('icon payload mismatch in group ' + g.id + ':\n  got  ' +
        got.join('\n  ') + '\n  want ' + wantHashes.join('\n  '));
    }
  }
  const checkVi = ResEdit.Resource.VersionInfo.fromEntries(checkRes.entries)[0];
  const strings = checkVi.getStringValues({ lang: LANG_EN_US, codepage: 1200 });
  for (const [key, want] of Object.entries({
    ProductName: productName, FileDescription: productName,
    CompanyName: companyName, FileVersion: version, ProductVersion: version,
  })) {
    if (strings[key] !== want) {
      throw new Error('version string ' + key + ' is ' + JSON.stringify(strings[key]) +
        ', want ' + JSON.stringify(want));
    }
  }

  // Write via a sibling temp file + rename (resedit advises against
  // writing straight over the source), keeping the original mode.
  const tmp = exePath + '.icon-tmp';
  try {
    fs.writeFileSync(tmp, out, { mode: fs.statSync(exePath).mode });
    fs.renameSync(tmp, exePath);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }

  const sizes = iconFile.icons
    .map((it) => (it.width || 256) + 'x' + (it.height || 256)).join(', ');
  console.log('embedded ' + path.relative(repo, iconPath) + ' (' +
    iconFile.icons.length + ' icons: ' + sizes + ') + version ' + version +
    ' strings into ' + exePath + ' (' + out.length + ' bytes)');
}

main();
