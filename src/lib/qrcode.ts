// Minimal, self-contained ISO/IEC 18004 QR Code encoder (Model 2, Byte mode, ECC Level M, Versions 1-10).
// Zero external dependencies so it runs reliably in browser and static builds.

interface VersionSpec {
  size: number;
  totalCodewords: number;
  ecPerBlock: number;
  blocksG1: number;
  dataG1: number;
  blocksG2: number;
  dataG2: number;
  align: number[];
}

// Version 1..10 specs for Error Correction Level M
const VERSIONS_M: Record<number, VersionSpec> = {
  1: { size: 21, totalCodewords: 26, ecPerBlock: 10, blocksG1: 1, dataG1: 16, blocksG2: 0, dataG2: 0, align: [] },
  2: { size: 25, totalCodewords: 44, ecPerBlock: 16, blocksG1: 1, dataG1: 28, blocksG2: 0, dataG2: 0, align: [6, 18] },
  3: { size: 29, totalCodewords: 70, ecPerBlock: 26, blocksG1: 1, dataG1: 44, blocksG2: 0, dataG2: 0, align: [6, 22] },
  4: { size: 33, totalCodewords: 100, ecPerBlock: 18, blocksG1: 2, dataG1: 32, blocksG2: 0, dataG2: 0, align: [6, 26] },
  5: { size: 37, totalCodewords: 134, ecPerBlock: 24, blocksG1: 2, dataG1: 43, blocksG2: 0, dataG2: 0, align: [6, 30] },
  6: { size: 41, totalCodewords: 172, ecPerBlock: 16, blocksG1: 4, dataG1: 27, blocksG2: 0, dataG2: 0, align: [6, 34] },
  7: { size: 45, totalCodewords: 196, ecPerBlock: 18, blocksG1: 4, dataG1: 31, blocksG2: 0, dataG2: 0, align: [6, 22, 38] },
  8: { size: 49, totalCodewords: 242, ecPerBlock: 22, blocksG1: 2, dataG1: 38, blocksG2: 2, dataG2: 39, align: [6, 24, 42] },
  9: { size: 53, totalCodewords: 292, ecPerBlock: 22, blocksG1: 3, dataG1: 36, blocksG2: 2, dataG2: 37, align: [6, 26, 46] },
  10: { size: 57, totalCodewords: 346, ecPerBlock: 26, blocksG1: 4, dataG1: 43, blocksG2: 1, dataG2: 44, align: [6, 28, 50] },
};

// Format info strings for EC Level M (00) + Masks 0..7 (already BCH-encoded and XORed with 0x5412)
const FORMAT_BITS_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b,
  0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

// Version info 18-bit BCH codes for versions 7..10
const VERSION_BITS: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

// GF(256) tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Array(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.shift();
    res.push(0);
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function utf8Bytes(text: string): number[] {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(text));
  }
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return out;
}

function pickVersion(byteLen: number): number {
  for (let v = 1; v <= 10; v++) {
    const spec = VERSIONS_M[v];
    const capacity = spec.blocksG1 * spec.dataG1 + spec.blocksG2 * spec.dataG2;
    const countBits = v <= 9 ? 8 : 16;
    const neededBytes = Math.ceil((4 + countBits + byteLen * 8) / 8);
    if (neededBytes <= capacity) return v;
  }
  return 10;
}

function buildCodewords(bytes: number[], version: number): number[] {
  const spec = VERSIONS_M[version];
  const totalData = spec.blocksG1 * spec.dataG1 + spec.blocksG2 * spec.dataG2;
  const countBits = version <= 9 ? 8 : 16;
  const maxBytes = totalData - Math.ceil((4 + countBits) / 8);
  const payload = bytes.slice(0, maxBytes);

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode indicator: Byte mode (0100)
  pushBits(0b0100, 4);
  pushBits(payload.length, countBits);
  for (const b of payload) pushBits(b, 8);

  // Terminator (up to 4 zero bits)
  const totalDataBits = totalData * 8;
  const termLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }

  // Pad bytes 0xEC, 0x11
  let toggle = false;
  while (dataBytes.length < totalData) {
    dataBytes.push(toggle ? 0x11 : 0xec);
    toggle = !toggle;
  }

  // Split into blocks and compute RS ECC
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < spec.blocksG1; i++) {
    const blk = dataBytes.slice(offset, offset + spec.dataG1);
    offset += spec.dataG1;
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.blocksG2; i++) {
    const blk = dataBytes.slice(offset, offset + spec.dataG2);
    offset += spec.dataG2;
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, spec.ecPerBlock));
  }

  // Interleave data codewords, then EC codewords
  const out: number[] = [];
  const maxDataLen = Math.max(spec.dataG1, spec.dataG2);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      out.push(ec[i]);
    }
  }
  return out;
}

function createMatrix(size: number): { modules: Int8Array; isFunc: Uint8Array } {
  return {
    modules: new Int8Array(size * size),
    isFunc: new Uint8Array(size * size),
  };
}

function setFunc(modules: Int8Array, isFunc: Uint8Array, size: number, r: number, c: number, dark: boolean) {
  const idx = r * size + c;
  modules[idx] = dark ? 1 : 0;
  isFunc[idx] = 1;
}

function drawFinder(modules: Int8Array, isFunc: Uint8Array, size: number, top: number, left: number) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const isCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFunc(modules, isFunc, size, r, c, inOuter && (isBorder || isCore));
    }
  }
}

function drawAlignment(modules: Int8Array, isFunc: Uint8Array, size: number, centerR: number, centerC: number) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFunc(modules, isFunc, size, centerR + dr, centerC + dc, dark);
    }
  }
}

function drawFormat(modules: Int8Array, isFunc: Uint8Array, size: number, mask: number) {
  const bits = FORMAT_BITS_M[mask];
  // Top-left around finder
  for (let i = 0; i <= 5; i++) setFunc(modules, isFunc, size, 8, i, ((bits >> (14 - i)) & 1) === 1);
  setFunc(modules, isFunc, size, 8, 7, ((bits >> 8) & 1) === 1);
  setFunc(modules, isFunc, size, 8, 8, ((bits >> 7) & 1) === 1);
  setFunc(modules, isFunc, size, 7, 8, ((bits >> 6) & 1) === 1);
  for (let i = 0; i <= 5; i++) setFunc(modules, isFunc, size, 5 - i, 8, ((bits >> (5 - i)) & 1) === 1);

  // Bottom-left and top-right
  for (let i = 0; i <= 6; i++) setFunc(modules, isFunc, size, size - 1 - i, 8, ((bits >> (14 - i)) & 1) === 1);
  for (let i = 0; i <= 7; i++) setFunc(modules, isFunc, size, 8, size - 8 + i, ((bits >> (7 - i)) & 1) === 1);
}

function drawVersionInfo(modules: Int8Array, isFunc: Uint8Array, size: number, version: number) {
  const bits = VERSION_BITS[version];
  if (!bits) return;
  for (let i = 0; i < 18; i++) {
    const dark = ((bits >> i) & 1) === 1;
    const a = Math.floor(i / 3);
    const b = size - 11 + (i % 3);
    setFunc(modules, isFunc, size, a, b, dark);
    setFunc(modules, isFunc, size, b, a, dark);
  }
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function scorePenalty(modules: Int8Array, size: number): number {
  let penalty = 0;
  // Rule 1: consecutive runs >= 5
  for (let r = 0; r < size; r++) {
    let runColor = modules[r * size];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const v = modules[r * size + c];
      if (v === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const v = modules[r * size + c];
      if (v === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3;
      }
    }
  }
  // Rule 4: dark/light balance
  let darkCount = 0;
  for (let i = 0; i < modules.length; i++) darkCount += modules[i];
  const pct = (darkCount * 100) / (size * size);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return penalty;
}

export interface QrMatrix {
  size: number;
  modules: Int8Array;
}

export function encodeQr(text: string): QrMatrix {
  const bytes = utf8Bytes(text);
  const version = pickVersion(bytes.length);
  const spec = VERSIONS_M[version];
  const size = spec.size;
  const codewords = buildCodewords(bytes, version);

  const { modules, isFunc } = createMatrix(size);

  // 1. Finder patterns + separators
  drawFinder(modules, isFunc, size, 0, 0);
  drawFinder(modules, isFunc, size, 0, size - 7);
  drawFinder(modules, isFunc, size, size - 7, 0);

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(modules, isFunc, size, 6, i, i % 2 === 0);
    setFunc(modules, isFunc, size, i, 6, i % 2 === 0);
  }

  // 3. Alignment patterns
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (isFunc[r * size + c]) continue;
      drawAlignment(modules, isFunc, size, r, c);
    }
  }

  // 4. Dark module & reserve format/version areas
  setFunc(modules, isFunc, size, size - 8, 8, true);
  drawFormat(modules, isFunc, size, 0);
  if (version >= 7) drawVersionInfo(modules, isFunc, size, version);

  // 5. Place data bits in zig-zag order
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r * size + c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          const byte = codewords[bitIdx >> 3];
          dark = ((byte >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        modules[r * size + c] = dark ? 1 : 0;
      }
    }
    upward = !upward;
  }

  // 6. Pick best mask (0..7)
  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = new Int8Array(modules);

  for (let mask = 0; mask < 8; mask++) {
    const candidate = new Int8Array(modules);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (!isFunc[idx] && maskCondition(mask, r, c)) {
          candidate[idx] ^= 1;
        }
      }
    }
    drawFormat(candidate, isFunc, size, mask);
    const s = scorePenalty(candidate, size);
    if (s < bestScore) {
      bestScore = s;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Re-apply best format bits cleanly
  drawFormat(bestModules, isFunc, size, bestMask);
  return { size, modules: bestModules };
}

export function drawQrToCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  pixelSize: number,
  darkColor = '#1c1b18',
  lightColor = '#ffffff'
) {
  const { size, modules } = encodeQr(text);
  const quiet = 2;
  const totalModules = size + quiet * 2;
  const cell = pixelSize / totalModules;

  ctx.save();
  ctx.fillStyle = lightColor;
  ctx.fillRect(x, y, pixelSize, pixelSize);

  ctx.fillStyle = darkColor;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c] === 1) {
        const px = Math.floor(x + (c + quiet) * cell);
        const py = Math.floor(y + (r + quiet) * cell);
        const pw = Math.ceil(x + (c + quiet + 1) * cell) - px;
        const ph = Math.ceil(y + (r + quiet + 1) * cell) - py;
        ctx.fillRect(px, py, pw, ph);
      }
    }
  }
  ctx.restore();
}
