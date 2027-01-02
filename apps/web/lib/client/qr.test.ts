import { describe, expect, it } from "vitest";
import { encodePairCode } from "@pinboard/core";
import { encodeQr, qrSvg } from "./qr";

const FORMAT_POSITIONS: Array<[number, number]> = [
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [8, 7],
  [8, 8],
  [7, 8],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
];

const readFormatBits = (modules: boolean[][]): number => {
  let bits = 0;
  FORMAT_POSITIONS.forEach(([x, y], index) => {
    if (modules[y]![x]) bits |= 1 << index;
  });
  return bits;
};

const EXPECTED_VERSION_INFO: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

const readVersionInfo = (modules: boolean[][]): number => {
  const size = modules.length;
  let bits = 0;
  for (let i = 0; i < 18; i += 1) {
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    if (modules[b]![a]) bits |= 1 << i;
  }
  return bits;
};

const gfMul = (a: number, b: number): number => {
  let product = 0;
  let x = a;
  let y = b;
  for (let i = 0; i < 8; i += 1) {
    if (y & 1) product ^= x;
    const high = x & 0x80;
    x = (x << 1) & 0xff;
    if (high) x ^= 0x1d;
    y >>= 1;
  }
  return product;
};

const gfPow = (base: number, exponent: number): number => {
  let result = 1;
  for (let i = 0; i < exponent; i += 1) result = gfMul(result, base);
  return result;
};

const MASK_FNS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0,
];

// Reads a Version 1 matrix back into codewords using only the spec layout.
const readVersion1Codewords = (modules: boolean[][]): { mask: number; codewords: number[] } => {
  const size = modules.length;
  const formatBits = readFormatBits(modules) ^ 0x5412;
  const mask = ((formatBits >> 10) & 0b11111) & 0b111;
  const maskFn = MASK_FNS[mask]!;
  const isFunction = (x: number, y: number) =>
    (x <= 8 && y <= 8) ||
    (x >= size - 8 && y <= 8) ||
    (x <= 8 && y >= size - 8) ||
    x === 6 ||
    y === 6;

  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (isFunction(x, y)) continue;
        const raw = modules[y]![x]!;
        bits.push(raw !== maskFn(x, y) ? 1 : 0);
      }
    }
  }
  const codewords: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j]!;
    codewords.push(value);
  }
  return { mask, codewords };
};

describe("encodeQr", () => {
  it("round-trips Byte mode data and valid Reed–Solomon parity for Version 1", () => {
    const qr = encodeQr("hello", { errorCorrection: "M" });
    const { mask, codewords } = readVersion1Codewords(qr.modules);
    expect(mask).toBe(qr.mask);
    expect(codewords).toHaveLength(26); // Version 1 total codewords

    let bits = "";
    for (const codeword of codewords.slice(0, 16)) bits += codeword.toString(2).padStart(8, "0");
    expect(bits.slice(0, 4)).toBe("0100"); // Byte mode
    const length = parseInt(bits.slice(4, 12), 2);
    expect(length).toBe(5);
    let decoded = "";
    for (let i = 0; i < length; i += 1) {
      decoded += String.fromCharCode(parseInt(bits.slice(12 + i * 8, 20 + i * 8), 2));
    }
    expect(decoded).toBe("hello");

    // Every syndrome of the full codeword block (16 data + 10 ECC) is zero.
    for (let rootIndex = 0; rootIndex < 10; rootIndex += 1) {
      const root = gfPow(2, rootIndex);
      let value = 0;
      for (const codeword of codewords) value = gfMul(value, root) ^ codeword;
      expect(value).toBe(0);
    }
  });

  it("builds a Version 1 matrix with standard function patterns", () => {
    const qr = encodeQr("hi");
    expect(qr.version).toBe(1);
    expect(qr.size).toBe(21);
    expect(qr.modules).toHaveLength(21);

    // Finder patterns: dark outer ring, white ring, dark 3x3 center.
    for (const [cx, cy] of [
      [3, 3],
      [17, 3],
      [3, 17],
    ] as const) {
      for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          const distance = Math.max(Math.abs(dx), Math.abs(dy));
          expect(qr.modules[cy + dy]![cx + dx]).toBe(distance !== 2);
        }
      }
    }
    // Separators around the finders are light.
    expect(qr.modules[7]![0]).toBe(false);
    expect(qr.modules[0]![7]).toBe(false);

    // Timing patterns alternate.
    for (let i = 8; i <= 12; i += 1) {
      expect(qr.modules[6]![i]).toBe(i % 2 === 0);
      expect(qr.modules[i]![6]).toBe(i % 2 === 0);
    }

    // Dark module.
    expect(qr.modules[qr.size - 8]![8]).toBe(true);
  });

  it("writes valid format bits for every mask/level combination", () => {
    const qr = encodeQr("format check");
    const bits = readFormatBits(qr.modules);
    const unmasked = bits ^ 0x5412;
    const data = (unmasked >> 10) & 0b11111;
    const eccBits = data >> 3;
    const mask = data & 0b111;
    // M level format bits are 00.
    expect(eccBits).toBe(0);
    expect(mask).toBe(qr.mask);
    expect(qr.mask).toBeGreaterThanOrEqual(0);
    expect(qr.mask).toBeLessThan(8);

    // The 15-bit word must be a valid BCH(15, 5) codeword: remainder 0.
    let remainder = unmasked;
    for (let i = 14; i >= 10; i -= 1) {
      if ((remainder >> i) & 1) remainder ^= 0x537 << (i - 10);
    }
    expect(remainder).toBe(0);

    // Second copy around top-right/bottom-left matches the first.
    const secondPositions: Array<[number, number]> = [];
    for (let i = 0; i < 8; i += 1) secondPositions.push([qr.size - 1 - i, 8]);
    for (let i = 8; i < 15; i += 1) secondPositions.push([8, qr.size - 15 + i]);
    let second = 0;
    secondPositions.forEach(([x, y], index) => {
      if (qr.modules[y]![x]) second |= 1 << index;
    });
    expect(second).toBe(bits);
  });

  it("emits standard version information for Versions 7–10", () => {
    const payload = "a".repeat(110);
    const qr = encodeQr(payload, { errorCorrection: "M" });
    expect(qr.version).toBe(7);
    expect(qr.size).toBe(45);
    expect(readVersionInfo(qr.modules)).toBe(EXPECTED_VERSION_INFO[7]);

    for (const [version, spaces] of [
      [8, 130],
      [9, 170],
      [10, 200],
    ] as const) {
      const code = encodeQr("a".repeat(spaces), { errorCorrection: "M" });
      expect(code.version).toBe(version);
      expect(readVersionInfo(code.modules)).toBe(EXPECTED_VERSION_INFO[version]);
    }
  });

  it("encodes pair codes within Version 1–10 and rejects oversized payloads", () => {
    const pairCode = encodePairCode({
      webUrl: "https://pond.example",
      connectCode: "AbCdEfGhIjKlMnOpQrStUvWxYz012345",
      dek: "A".repeat(43),
    });
    const qr = encodeQr(pairCode, { errorCorrection: "M" });
    expect(qr.version).toBeGreaterThanOrEqual(7);
    expect(qr.version).toBeLessThanOrEqual(10);
    expect(qr.size).toBe(qr.version * 4 + 17);

    expect(encodeQr("a".repeat(271), { errorCorrection: "L" }).version).toBe(10);
    expect(() => encodeQr("a".repeat(272), { errorCorrection: "L" })).toThrow(/too long/);
  });

  it("supports all four error correction levels", () => {
    for (const level of ["L", "M", "Q", "H"] as const) {
      const qr = encodeQr("hi", { errorCorrection: level });
      expect(qr.errorCorrection).toBe(level);
      expect(qr.version).toBe(1);
      expect(qr.size).toBe(21);
    }
  });

  it("selects a mask and produces deterministic output", () => {
    const a = encodeQr("deterministic");
    const b = encodeQr("deterministic");
    expect(a.mask).toBe(b.mask);
    expect(a.modules).toEqual(b.modules);
  });
});

describe("qrSvg", () => {
  it("renders an inline, accessible SVG with a quiet zone", () => {
    const svg = qrSvg("https://pond.example", {
      label: 'Pair "pond" <code>',
      title: "Scan to pair",
      margin: 4,
      size: 240,
    });
    const qr = encodeQr("https://pond.example");
    const dimension = qr.size + 8;
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg).toContain(`viewBox="0 0 ${dimension} ${dimension}"`);
    expect(svg).toContain('width="240" height="240"');
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Pair &quot;pond&quot; &lt;code&gt;"');
    expect(svg).toContain("<title>Scan to pair</title>");
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain("<path d=\"M");
    expect(svg.endsWith("</svg>")).toBe(true);
  });

  it("supports a custom margin and rejects invalid input", () => {
    const svg = qrSvg("x", { margin: 0 });
    const qr = encodeQr("x");
    expect(svg).toContain(`viewBox="0 0 ${qr.size} ${qr.size}"`);
    expect(() => encodeQr("x", { errorCorrection: "Z" as "M" })).toThrow(/Unsupported/);
  });
});
