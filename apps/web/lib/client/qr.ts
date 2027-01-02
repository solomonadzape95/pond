/**
 * Minimal zero-dependency QR Code encoder (Byte mode, Versions 1–10, error
 * correction levels L/M/Q/H) plus an inline SVG renderer. Used for
 * `pond-pair://` quick-pair codes.
 *
 * The implementation follows ISO/IEC 18004: GF(256) Reed–Solomon with the
 * 0x11D primitive polynomial, standard block/interleave tables, function
 * patterns, format/version BCH bits, and mask penalty selection.
 */

export type QrErrorCorrection = "L" | "M" | "Q" | "H";

export type QrCode = {
  version: number;
  size: number;
  errorCorrection: QrErrorCorrection;
  mask: number;
  /** Row-major modules, `true` = dark. */
  modules: boolean[][];
};

export type QrEncodeOptions = {
  errorCorrection?: QrErrorCorrection;
};

export type QrSvgOptions = QrEncodeOptions & {
  margin?: number;
  size?: number;
  label?: string;
  title?: string;
  className?: string;
};

const MAX_VERSION = 10;

// Total codewords (data + error correction) for versions 1–10.
const TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];

// Error-correction codewords per block, indexed by version.
const ECC_CODEWORDS_PER_BLOCK: Record<QrErrorCorrection, number[]> = {
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  Q: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  H: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
};

// Number of error-correction blocks, indexed by version.
const NUM_BLOCKS: Record<QrErrorCorrection, number[]> = {
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  Q: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  H: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
};

const ECC_FORMAT_BITS: Record<QrErrorCorrection, number> = {
  L: 0b01,
  M: 0b00,
  Q: 0b11,
  H: 0b10,
};

const ALIGNMENT_POSITIONS: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const dataCodewords = (version: number, ecc: QrErrorCorrection): number =>
  TOTAL_CODEWORDS[version]! -
  ECC_CODEWORDS_PER_BLOCK[ecc][version]! * NUM_BLOCKS[ecc][version]!;

// ---------------------------------------------------------------------------
// GF(256) and Reed–Solomon
// ---------------------------------------------------------------------------

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255]!;
}

const gfMul = (a: number, b: number): number =>
  a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;

const generatorCache = new Map<number, Uint8Array>();

const rsGenerator = (degree: number): Uint8Array => {
  const cached = generatorCache.get(degree);
  if (cached) return cached;
  let poly = Uint8Array.of(1);
  for (let i = 0; i < degree; i += 1) {
    const root = GF_EXP[i]!;
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j]!;
      next[j + 1] ^= gfMul(poly[j]!, root);
    }
    poly = next;
  }
  generatorCache.set(degree, poly);
  return poly;
};

const rsEncode = (data: Uint8Array, eccLength: number): Uint8Array => {
  const generator = rsGenerator(eccLength);
  const remainder = new Uint8Array(eccLength);
  for (const byte of data) {
    const factor = byte ^ remainder[0]!;
    remainder.copyWithin(0, 1);
    remainder[eccLength - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < eccLength; i += 1) {
        remainder[i] = remainder[i]! ^ gfMul(generator[i + 1]!, factor);
      }
    }
  }
  return remainder;
};

// ---------------------------------------------------------------------------
// Bitstream and block interleaving
// ---------------------------------------------------------------------------

const encodeDataCodewords = (
  bytes: Uint8Array,
  version: number,
  ecc: QrErrorCorrection,
): Uint8Array => {
  const capacity = dataCodewords(version, ecc);
  const countBits = version <= 9 ? 8 : 16;
  const bits: number[] = [];
  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode indicator
  pushBits(bytes.length, countBits);
  for (const byte of bytes) pushBits(byte, 8);

  const capacityBits = capacity * 8;
  if (bits.length > capacityBits) throw new Error("QR payload exceeds version capacity");
  pushBits(0, Math.min(4, capacityBits - bits.length)); // terminator
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j]!;
    codewords.push(value);
  }
  let toggle = false;
  while (codewords.length < capacity) {
    codewords.push(toggle ? 0x11 : 0xec);
    toggle = !toggle;
  }
  return Uint8Array.from(codewords);
};

const interleaveWithEcc = (data: Uint8Array, version: number, ecc: QrErrorCorrection): Uint8Array => {
  const blocks = NUM_BLOCKS[ecc][version]!;
  const eccPerBlock = ECC_CODEWORDS_PER_BLOCK[ecc][version]!;
  const dataLength = data.length;
  const shortDataLength = Math.floor(dataLength / blocks);
  const longBlocks = dataLength % blocks;
  const shortBlocks = blocks - longBlocks;
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < blocks; i += 1) {
    const length = i < shortBlocks ? shortDataLength : shortDataLength + 1;
    const block = data.slice(offset, offset + length);
    offset += length;
    dataBlocks.push(block);
    eccBlocks.push(rsEncode(block, eccPerBlock));
  }

  const out: number[] = [];
  const maxDataLength = shortDataLength + (longBlocks > 0 ? 1 : 0);
  for (let i = 0; i < maxDataLength; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]!);
    }
  }
  for (let i = 0; i < eccPerBlock; i += 1) {
    for (const block of eccBlocks) out.push(block[i]!);
  }
  return Uint8Array.from(out);
};

const selectVersion = (byteLength: number, ecc: QrErrorCorrection): number => {
  for (let version = 1; version <= MAX_VERSION; version += 1) {
    const countBits = version <= 9 ? 8 : 16;
    if (byteLength >= 1 << countBits) continue;
    const totalBits = 4 + countBits + byteLength * 8;
    if (totalBits <= dataCodewords(version, ecc) * 8) return version;
  }
  throw new Error("QR payload is too long (max Version 10)");
};

// ---------------------------------------------------------------------------
// Matrix construction
// ---------------------------------------------------------------------------

type Grid = {
  size: number;
  modules: boolean[][];
  isFunction: boolean[][];
};

const emptyGrid = (size: number): Grid => ({
  size,
  modules: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
  isFunction: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
});

const cloneGrid = (grid: Grid): Grid => ({
  size: grid.size,
  modules: grid.modules.map((row) => row.slice()),
  isFunction: grid.isFunction.map((row) => row.slice()),
});

const setFunction = (grid: Grid, x: number, y: number, dark: boolean): void => {
  if (x < 0 || y < 0 || x >= grid.size || y >= grid.size) return;
  grid.modules[y]![x] = dark;
  grid.isFunction[y]![x] = true;
};

const drawFinder = (grid: Grid, cx: number, cy: number): void => {
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      setFunction(grid, cx + dx, cy + dy, distance !== 2 && distance !== 4);
    }
  }
};

const drawAlignment = (grid: Grid, cx: number, cy: number): void => {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      setFunction(grid, cx + dx, cy + dy, distance !== 1);
    }
  }
};

const drawFormatBits = (
  grid: Grid,
  ecc: QrErrorCorrection,
  mask: number,
  markFunction: boolean,
): void => {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let remainder = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((remainder >> i) & 1) remainder ^= 0x537 << (i - 10);
  }
  const bits = ((data << 10) | remainder) ^ 0x5412;
  const put = (x: number, y: number, bitIndex: number) => {
    const dark = ((bits >> bitIndex) & 1) !== 0;
    grid.modules[y]![x] = dark;
    if (markFunction) grid.isFunction[y]![x] = true;
  };
  const { size } = grid;
  for (let i = 0; i <= 5; i += 1) put(8, i, i);
  put(8, 7, 6);
  put(8, 8, 7);
  put(7, 8, 8);
  for (let i = 9; i < 15; i += 1) put(14 - i, 8, i);
  for (let i = 0; i < 8; i += 1) put(size - 1 - i, 8, i);
  for (let i = 8; i < 15; i += 1) put(8, size - 15 + i, i);
  grid.modules[size - 8]![8] = true;
  if (markFunction) grid.isFunction[size - 8]![8] = true;
};

const drawVersionBits = (grid: Grid, version: number): void => {
  if (version < 7) return;
  const data = version << 12;
  let remainder = data;
  for (let i = 17; i >= 12; i -= 1) {
    if ((remainder >> i) & 1) remainder ^= 0x1f25 << (i - 12);
  }
  const bits = data | remainder;
  const { size } = grid;
  for (let i = 0; i < 18; i += 1) {
    const dark = ((bits >> i) & 1) !== 0;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunction(grid, a, b, dark);
    setFunction(grid, b, a, dark);
  }
};

const buildFunctionGrid = (version: number, ecc: QrErrorCorrection): Grid => {
  const size = version * 4 + 17;
  const grid = emptyGrid(size);

  // Timing patterns.
  for (let i = 0; i < size; i += 1) {
    setFunction(grid, i, 6, i % 2 === 0);
    setFunction(grid, 6, i, i % 2 === 0);
  }

  // Finder patterns with separators.
  drawFinder(grid, 3, 3);
  drawFinder(grid, size - 4, 3);
  drawFinder(grid, 3, size - 4);

  // Alignment patterns, skipping those that would overlap finders.
  const positions = ALIGNMENT_POSITIONS[version]!;
  const last = size - 7;
  for (const cy of positions) {
    for (const cx of positions) {
      const overlapsFinder =
        (cx === 6 && cy === 6) || (cx === 6 && cy === last) || (cx === last && cy === 6);
      if (!overlapsFinder) drawAlignment(grid, cx, cy);
    }
  }

  // Reserve format cells and draw version information.
  drawFormatBits(grid, ecc, 0, true);
  drawVersionBits(grid, version);
  return grid;
};

const placeData = (grid: Grid, codewords: Uint8Array): void => {
  const { size, modules, isFunction } = grid;
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (!isFunction[y]![x] && bitIndex < totalBits) {
          const byte = codewords[bitIndex >> 3]!;
          modules[y]![x] = ((byte >> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex += 1;
        }
      }
    }
  }
};

const maskCondition = (mask: number, x: number, y: number): boolean => {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0;
  }
};

const applyMask = (grid: Grid, mask: number): void => {
  const { size, modules, isFunction } = grid;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!isFunction[y]![x] && maskCondition(mask, x, y)) {
        modules[y]![x] = !modules[y]![x];
      }
    }
  }
};

const PENALTY_PATTERN_A = [
  true,
  false,
  true,
  true,
  true,
  false,
  true,
  false,
  false,
  false,
  false,
];
const PENALTY_PATTERN_B = [
  false,
  false,
  false,
  false,
  true,
  false,
  true,
  true,
  true,
  false,
  true,
];

const penaltyScore = (modules: boolean[][]): number => {
  const size = modules.length;
  let penalty = 0;

  const scoreLine = (get: (index: number) => boolean) => {
    let runColor = get(0);
    let runLength = 1;
    for (let i = 1; i < size; i += 1) {
      const color = get(i);
      if (color === runColor) {
        runLength += 1;
        continue;
      }
      if (runLength >= 5) penalty += 3 + (runLength - 5);
      runColor = color;
      runLength = 1;
    }
    if (runLength >= 5) penalty += 3 + (runLength - 5);

    for (let start = 0; start + 11 <= size; start += 1) {
      let matchesA = true;
      let matchesB = true;
      for (let offset = 0; offset < 11; offset += 1) {
        const value = get(start + offset);
        if (value !== PENALTY_PATTERN_A[offset]) matchesA = false;
        if (value !== PENALTY_PATTERN_B[offset]) matchesB = false;
        if (!matchesA && !matchesB) break;
      }
      if (matchesA) penalty += 40;
      if (matchesB) penalty += 40;
    }
  };

  for (let y = 0; y < size; y += 1) scoreLine((x) => modules[y]![x]!);
  for (let x = 0; x < size; x += 1) scoreLine((y) => modules[y]![x]!);

  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const color = modules[y]![x];
      if (
        modules[y]![x + 1] === color &&
        modules[y + 1]![x] === color &&
        modules[y + 1]![x + 1] === color
      ) {
        penalty += 3;
      }
    }
  }

  let dark = 0;
  for (const row of modules) {
    for (const cell of row) if (cell) dark += 1;
  }
  const total = size * size;
  penalty += Math.floor((Math.abs(dark * 20 - total * 10) / total)) * 10;
  return penalty;
};

/** Encodes `text` as a QR Code matrix (Byte mode, Versions 1–10). */
export const encodeQr = (text: string, options: QrEncodeOptions = {}): QrCode => {
  if (typeof text !== "string") throw new Error("QR text must be a string");
  const ecc = options.errorCorrection ?? "M";
  if (!(ecc in ECC_FORMAT_BITS)) throw new Error(`Unsupported QR error correction level: ${ecc}`);
  const bytes = new TextEncoder().encode(text);
  const version = selectVersion(bytes.length, ecc);
  const data = encodeDataCodewords(bytes, version, ecc);
  const codewords = interleaveWithEcc(data, version, ecc);
  const template = buildFunctionGrid(version, ecc);

  let best: { mask: number; modules: boolean[][]; penalty: number } | null = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const grid = cloneGrid(template);
    placeData(grid, codewords);
    applyMask(grid, mask);
    drawFormatBits(grid, ecc, mask, false);
    const penalty = penaltyScore(grid.modules);
    if (!best || penalty < best.penalty) {
      best = { mask, modules: grid.modules, penalty };
    }
  }

  if (!best) throw new Error("Could not build QR code");
  return {
    version,
    size: best.modules.length,
    errorCorrection: ecc,
    mask: best.mask,
    modules: best.modules,
  };
};

const escapeXml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** Renders text as an inline SVG QR code with a quiet zone. */
export const qrSvg = (text: string, options: QrSvgOptions = {}): string => {
  const qr = encodeQr(text, { errorCorrection: options.errorCorrection ?? "M" });
  const margin = Math.max(0, Math.floor(options.margin ?? 4));
  const dimension = qr.size + margin * 2;
  const path: string[] = [];
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      if (qr.modules[y]![x]) {
        path.push(`M${x + margin} ${y + margin}h1v1h-1z`);
      }
    }
  }
  const sizeAttr = options.size ? ` width="${options.size}" height="${options.size}"` : "";
  const className = options.className ? ` class="${escapeXml(options.className)}"` : "";
  const label = options.label ?? options.title;
  const labelAttr = label ? ` aria-label="${escapeXml(label)}"` : "";
  const title = options.title ? `<title>${escapeXml(options.title)}</title>` : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dimension} ${dimension}"${sizeAttr}` +
    ` role="img"${labelAttr}${className} shape-rendering="crispEdges">` +
    `${title}<rect width="${dimension}" height="${dimension}" fill="#ffffff"/>` +
    `<path d="${path.join("")}" fill="#000000"/></svg>`
  );
};
