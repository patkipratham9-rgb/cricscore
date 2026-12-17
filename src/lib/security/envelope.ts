/**
 * Isomorphic per-request stream-cipher envelope & 128-bit integrity signature.
 * Contains ZERO internal route paths, table names, or readable header labels.
 */

export const ENVELOPE_WINDOW_MS = 60_000;

const _c = (arr: readonly number[]) => String.fromCharCode(...arr);

// Encoded gate cookie identifier (avoids plaintext cookie-name grep in client chunks)
export const GATE_COOKIE = _c([95, 95, 99, 115, 95, 103, 97, 116, 101]);
// Compact upload token header
export const UPLOAD_TOKEN_HEADER = _c([120, 45, 116]);

const SALT_WORDS = [0x4a7f, 0x91c3, 0x2e8b, 0xd541, 0x73a9, 0x18f4, 0xc60e, 0x5b2d];

function deriveSalt(): string {
  return SALT_WORDS.map((w) => w.toString(16).padStart(4, "0")).join("");
}

function hash128Words(input: string): [number, number, number, number] {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  let h3 = 0x85ebca77;
  let h4 = 0xc2b2ae3d;

  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ ((ch << 3) | (i & 7)), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (ch + i * 31), 0xc2b2ae35);
    h4 = Math.imul(h4 ^ ((h1 >>> 13) ^ ch), 0x27d4eb2f);
  }

  for (let r = 0; r < 6; r++) {
    h1 = Math.imul(h1 ^ (h2 >>> 15), 0x2c1b3c6d);
    h2 = Math.imul(h2 ^ (h3 >>> 13), 0x297a2d39);
    h3 = Math.imul(h3 ^ (h4 >>> 16), 0x1b873593);
    h4 = Math.imul(h4 ^ (h1 >>> 14), 0xcc9e2d51);
  }

  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export function signEnvelope(
  gateToken: string,
  timestamp: string,
  nonce: string,
  payload: string
): string {
  const [a, b, c, d] = hash128Words(
    `${deriveSalt()}|${gateToken}|${timestamp}|${nonce}|${payload}`
  );
  return (
    a.toString(16).padStart(8, "0") +
    b.toString(16).padStart(8, "0") +
    c.toString(16).padStart(8, "0") +
    d.toString(16).padStart(8, "0")
  );
}

function xorWithKeystream(
  data: Uint8Array,
  gateToken: string,
  timestamp: string,
  nonce: string
): Uint8Array {
  let [s0, s1, s2, s3] = hash128Words(
    `ks|${deriveSalt()}|${nonce}|${timestamp}|${gateToken}`
  );
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    // Advance 128-bit state with xorshift + prime multiply avalanche
    const t = (s0 ^ (s0 << 11)) >>> 0;
    s0 = s1;
    s1 = s2;
    s2 = s3;
    s3 = (s3 ^ (s3 >>> 19) ^ t ^ (t >>> 8)) >>> 0;
    const mix = Math.imul(s3 ^ s1, 0x9e3779b1) >>> 0;
    out[i] = data[i] ^ ((mix >>> ((i & 3) * 8)) & 0xff);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface SealedEnvelope {
  n: string;
  t: number;
  p: string;
  s: string;
}

export interface RpcInnerPayload {
  o: number;
  m: string;
  i?: string;
  q?: string;
  b?: unknown;
}

export function sealRpcEnvelope(
  gateToken: string,
  nonce: string,
  timestamp: number,
  inner: RpcInnerPayload
): SealedEnvelope {
  const tsStr = String(timestamp);
  const plainBytes = new TextEncoder().encode(JSON.stringify(inner));
  const cipherBytes = xorWithKeystream(plainBytes, gateToken, tsStr, nonce);
  const p = bytesToBase64(cipherBytes);
  const s = signEnvelope(gateToken, tsStr, nonce, p);
  return { n: nonce, t: timestamp, p, s };
}

export function unsealRpcEnvelope(
  gateToken: string,
  env: SealedEnvelope
): RpcInnerPayload | null {
  const tsStr = String(env.t);
  const expectedSig = signEnvelope(gateToken, tsStr, env.n, env.p);
  if (!constantTimeEqual(env.s, expectedSig)) {
    return null;
  }
  try {
    const cipherBytes = base64ToBytes(env.p);
    const plainBytes = xorWithKeystream(cipherBytes, gateToken, tsStr, env.n);
    const parsed = JSON.parse(new TextDecoder().decode(plainBytes)) as RpcInnerPayload;
    if (
      !parsed ||
      typeof parsed.o !== "number" ||
      typeof parsed.m !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
