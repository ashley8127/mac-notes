/* MacNotes QR encoder — dependency-free, offline.
   Byte mode, error-correction level M, versions 1-10 (up to 213 UTF-8
   bytes), mask chosen by the standard penalty rules. Written for the
   share-notebook QR (it encodes import info, not the notebook itself).
   UMD: window.MacNotesQR in the renderer, module.exports under Node
   so the QA harness can verify structure + Reed-Solomon syndromes. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MacNotesQR = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Per version 1..10: total codewords, EC codewords/block, EC blocks,
  // alignment-pattern centers, remainder bits. (EC level M.)
  var TOTAL_CW = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
  var EC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  var NUM_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  var REMAINDER_BITS = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
  var MAX_VERSION = 10;

  function dataCapacityCw(version) {
    return TOTAL_CW[version] - EC_PER_BLOCK[version] * NUM_BLOCKS[version];
  }
  function utf8Bytes(text) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(text));
    var encoded = unescape(encodeURIComponent(text));
    var out = [];
    for (var i = 0; i < encoded.length; i++) out.push(encoded.charCodeAt(i));
    return out;
  }
  function pickVersion(byteLen) {
    for (var v = 1; v <= MAX_VERSION; v++) {
      var headerBits = 4 + (v <= 9 ? 8 : 16);
      if (headerBits + byteLen * 8 <= dataCapacityCw(v) * 8) return v;
    }
    return 0;
  }

  /* ---- Reed-Solomon over GF(256), primitive 0x11D ---- */
  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      if (((y >>> i) & 1) !== 0) z ^= x;
    }
    return z;
  }
  function rsDivisor(degree) {
    var result = [];
    for (var i = 0; i < degree - 1; i++) result.push(0);
    result.push(1);
    var root = 1;
    for (var j = 0; j < degree; j++) {
      for (var k = 0; k < result.length; k++) {
        result[k] = gfMul(result[k], root);
        if (k + 1 < result.length) result[k] ^= result[k + 1];
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    var result = divisor.map(function () { return 0; });
    data.forEach(function (b) {
      var factor = b ^ result.shift();
      result.push(0);
      divisor.forEach(function (coef, i) { result[i] ^= gfMul(coef, factor); });
    });
    return result;
  }

  /* ---- bit stream -> interleaved codewords ---- */
  function buildCodewords(bytes, version) {
    var bits = [];
    function append(value, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    }
    append(0x4, 4); // byte mode
    append(bytes.length, version <= 9 ? 8 : 16);
    bytes.forEach(function (b) { append(b, 8); });
    var capacityBits = dataCapacityCw(version) * 8;
    append(0, Math.min(4, capacityBits - bits.length)); // terminator
    append(0, (8 - (bits.length % 8)) % 8); // align to byte
    for (var pad = 0xEC; bits.length < capacityBits; pad ^= 0xEC ^ 0x11) append(pad, 8);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) {
      var byte = 0;
      for (var j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      data.push(byte);
    }
    // Split into blocks (short blocks first), add EC, interleave.
    var numBlocks = NUM_BLOCKS[version];
    var ecLen = EC_PER_BLOCK[version];
    var totalCw = TOTAL_CW[version];
    var numShort = numBlocks - (totalCw % numBlocks);
    var shortDataLen = Math.floor(totalCw / numBlocks) - ecLen;
    var divisor = rsDivisor(ecLen);
    var blocks = [];
    var offset = 0;
    for (var b = 0; b < numBlocks; b++) {
      var len = shortDataLen + (b >= numShort ? 1 : 0);
      var blockData = data.slice(offset, offset + len);
      offset += len;
      blocks.push({ data: blockData, ec: rsRemainder(blockData, divisor) });
    }
    var out = [];
    var maxData = Math.max.apply(null, blocks.map(function (x) { return x.data.length; }));
    for (var d = 0; d < maxData; d++) {
      blocks.forEach(function (block) { if (d < block.data.length) out.push(block.data[d]); });
    }
    for (var e = 0; e < ecLen; e++) {
      blocks.forEach(function (block) { out.push(block.ec[e]); });
    }
    return out;
  }

  /* ---- matrix construction ---- */
  function makeMatrix(version) {
    var size = version * 4 + 17;
    var modules = [];
    var isFunction = [];
    for (var y = 0; y < size; y++) {
      modules.push(new Array(size).fill(false));
      isFunction.push(new Array(size).fill(false));
    }
    function setFn(x, y, dark) {
      if (x >= 0 && x < size && y >= 0 && y < size) {
        modules[y][x] = !!dark;
        isFunction[y][x] = true;
      }
    }
    // Timing patterns.
    for (var i = 0; i < size; i++) {
      setFn(6, i, i % 2 === 0);
      setFn(i, 6, i % 2 === 0);
    }
    // Finder patterns with separators.
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
        }
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    // Alignment patterns (skip the three finder corners).
    var centers = ALIGN[version];
    centers.forEach(function (cy) {
      centers.forEach(function (cx) {
        var corner = (cx === centers[0] && cy === centers[0]) ||
          (cx === centers[0] && cy === centers[centers.length - 1]) ||
          (cx === centers[centers.length - 1] && cy === centers[0]);
        if (corner && centers.length > 1) return;
        for (var dy = -2; dy <= 2; dy++) {
          for (var dx = -2; dx <= 2; dx++) {
            setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      });
    });
    // Reserve format bits (placeholder mask 0; redrawn per mask) and
    // draw version info for versions >= 7.
    drawFormatBits(setFn, size, 0);
    if (version >= 7) {
      var rem = version;
      for (var k = 0; k < 12; k++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var versionBits = (version << 12) | rem;
      for (var vi = 0; vi < 18; vi++) {
        var bit = ((versionBits >>> vi) & 1) !== 0;
        setFn(size - 11 + (vi % 3), Math.floor(vi / 3), bit);
        setFn(Math.floor(vi / 3), size - 11 + (vi % 3), bit);
      }
    }
    return { size: size, modules: modules, isFunction: isFunction, setFn: setFn };
  }

  function drawFormatBits(setFn, size, mask) {
    var data = mask; // EC level M format indicator is 00, so data = 00<<3 | mask
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    var bits = ((data << 10) | rem) ^ 0x5412;
    function bit(n) { return ((bits >>> n) & 1) !== 0; }
    for (var a = 0; a <= 5; a++) setFn(8, a, bit(a));
    setFn(8, 7, bit(6));
    setFn(8, 8, bit(7));
    setFn(7, 8, bit(8));
    for (var b = 9; b < 15; b++) setFn(14 - b, 8, bit(b));
    for (var c = 0; c < 8; c++) setFn(size - 1 - c, 8, bit(c));
    for (var d = 8; d < 15; d++) setFn(8, size - 15 + d, bit(d));
    setFn(8, size - 8, true); // dark module
  }

  function placeData(matrix, codewords, version) {
    var size = matrix.size;
    var bits = [];
    codewords.forEach(function (cw) {
      for (var i = 7; i >= 0; i--) bits.push((cw >>> i) & 1);
    });
    for (var r = 0; r < REMAINDER_BITS[version]; r++) bits.push(0);
    var idx = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? size - 1 - vert : vert;
          if (!matrix.isFunction[y][x] && idx < bits.length) {
            matrix.modules[y][x] = bits[idx++] === 1;
          }
        }
      }
    }
  }

  function maskBit(mask, x, y) {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: { var p = x * y; return (p % 2) + (p % 3) === 0; }
      case 6: { var q = x * y; return ((q % 2) + (q % 3)) % 2 === 0; }
      case 7: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return false;
    }
  }
  function applyMask(matrix, mask) {
    for (var y = 0; y < matrix.size; y++) {
      for (var x = 0; x < matrix.size; x++) {
        if (!matrix.isFunction[y][x] && maskBit(mask, x, y)) {
          matrix.modules[y][x] = !matrix.modules[y][x];
        }
      }
    }
  }

  /* Standard mask penalty score (lower is better). */
  function penalty(modules) {
    var size = modules.length;
    var score = 0;
    function runPenalty(line) {
      var s = 0, runColor = line[0], runLen = 1;
      for (var i = 1; i < line.length; i++) {
        if (line[i] === runColor) runLen++;
        else {
          if (runLen >= 5) s += 3 + (runLen - 5);
          runColor = line[i]; runLen = 1;
        }
      }
      if (runLen >= 5) s += 3 + (runLen - 5);
      return s;
    }
    var x, y;
    for (y = 0; y < size; y++) score += runPenalty(modules[y]);
    for (x = 0; x < size; x++) {
      var col = [];
      for (y = 0; y < size; y++) col.push(modules[y][x]);
      score += runPenalty(col);
    }
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var c = modules[y][x];
        if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
      }
    }
    var pattern = [true, false, true, true, true, false, true];
    function patternPenalty(line) {
      var s = 0;
      for (var i = 0; i + 7 <= line.length; i++) {
        var match = true;
        for (var j = 0; j < 7; j++) if (line[i + j] !== pattern[j]) { match = false; break; }
        if (!match) continue;
        var before = i >= 4 && !line[i - 1] && !line[i - 2] && !line[i - 3] && !line[i - 4];
        var after = i + 11 <= line.length && !line[i + 7] && !line[i + 8] && !line[i + 9] && !line[i + 10];
        if (before || after) s += 40;
      }
      return s;
    }
    for (y = 0; y < size; y++) score += patternPenalty(modules[y]);
    for (x = 0; x < size; x++) {
      var column = [];
      for (y = 0; y < size; y++) column.push(modules[y][x]);
      score += patternPenalty(column);
    }
    var dark = 0;
    modules.forEach(function (row) { row.forEach(function (m) { if (m) dark++; }); });
    var percent = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(percent - 50) / 5) * 10;
    return score;
  }

  /* encode(text) -> {version, size, mask, modules: boolean[][]} */
  function encode(text) {
    var bytes = utf8Bytes(String(text == null ? '' : text));
    var version = pickVersion(bytes.length);
    if (!version) {
      throw new Error('Text is too long for a QR code (' + bytes.length + ' bytes, max 213)');
    }
    var codewords = buildCodewords(bytes, version);
    var best = null;
    for (var mask = 0; mask < 8; mask++) {
      var matrix = makeMatrix(version);
      placeData(matrix, codewords, version);
      applyMask(matrix, mask);
      drawFormatBits(matrix.setFn, matrix.size, mask);
      var score = penalty(matrix.modules);
      if (!best || score < best.score) {
        best = { version: version, size: matrix.size, mask: mask, modules: matrix.modules, score: score };
      }
    }
    return best;
  }

  /* Draw onto a 2D canvas context with a quiet zone (in modules). */
  function drawToCanvas(ctx, text, px, opts) {
    opts = opts || {};
    var qr = encode(text);
    var quiet = opts.quiet == null ? 4 : opts.quiet;
    var total = qr.size + quiet * 2;
    var cell = px / total;
    ctx.fillStyle = opts.light || '#FFFFFF';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = opts.dark || '#2B2135';
    for (var y = 0; y < qr.size; y++) {
      for (var x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) {
          ctx.fillRect(Math.floor((x + quiet) * cell), Math.floor((y + quiet) * cell),
            Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
    return qr;
  }

  return {
    encode: encode,
    drawToCanvas: drawToCanvas,
    _internals: {
      buildCodewords: buildCodewords, rsDivisor: rsDivisor, rsRemainder: rsRemainder,
      dataCapacityCw: dataCapacityCw, pickVersion: pickVersion, penalty: penalty,
      TOTAL_CW: TOTAL_CW, EC_PER_BLOCK: EC_PER_BLOCK, NUM_BLOCKS: NUM_BLOCKS,
    },
  };
});
