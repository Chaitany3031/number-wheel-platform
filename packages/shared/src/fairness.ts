/**
 * Portable SHA-256 / HMAC-SHA256 commit-reveal verification utilities
 * Works in both Node.js (WebCrypto / crypto.subtle) and modern browsers.
 */

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return toHex(digest);
}

export async function computeCommitHash(seedHex: string, roundId: string): Promise<string> {
  return sha256Hex(`${seedHex}:${roundId}`);
}

export async function deriveUnbiasedIndexFromSeed(
  seedHex: string,
  roundId: string,
  poolSize: number
): Promise<number> {
  if (poolSize <= 0) {
    throw new Error('Pool size must be positive');
  }
  const keyBytes = new TextEncoder().encode(seedHex);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  // Rejection sampling on 32-bit unsigned integer blocks to eliminate modulo bias
  const maxUnbiased = Math.floor(0x100000000 / poolSize) * poolSize;
  for (let counter = 0; counter < 64; counter++) {
    const msg = new TextEncoder().encode(`${roundId}:result:${counter}`);
    const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, msg);
    const view = new DataView(sig);
    const value = view.getUint32(0, false);
    if (value < maxUnbiased) {
      return value % poolSize;
    }
  }
  throw new Error('Rejection sampling exceeded iteration limit');
}

export async function verifyCommitRevealRound(params: {
  roundId: string;
  commitHash: string;
  revealSeed: string;
  winningNumber: number;
  availableNumbers: number[];
  isManualDemo: boolean;
}): Promise<{
  commitmentMatches: boolean;
  derivedNumber: number | null;
  resultMatches: boolean;
}> {
  if (params.isManualDemo) {
    return {
      commitmentMatches: false,
      derivedNumber: null,
      resultMatches: false,
    };
  }
  const expectedCommit = await computeCommitHash(params.revealSeed, params.roundId);
  const commitmentMatches = expectedCommit === params.commitHash;
  const sortedPool = [...params.availableNumbers].sort((a, b) => a - b);
  const idx = await deriveUnbiasedIndexFromSeed(params.revealSeed, params.roundId, sortedPool.length);
  const derivedNumber = sortedPool[idx] ?? null;
  return {
    commitmentMatches,
    derivedNumber,
    resultMatches: commitmentMatches && derivedNumber === params.winningNumber,
  };
}
