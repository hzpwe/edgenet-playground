import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import {
  KEY_DERIVE_PREFIX,
  ML_DSA44_PUBLIC_KEY_LEN,
  ML_DSA44_SECRET_KEY_LEN,
  PDA_MARKER,
  SCHEME_ML_DSA_44,
  SYSTEM_PROGRAM,
  TYPED_SIGNER_SEED,
} from "./constants";

export interface MlDsaWallet {
  seed: Uint8Array;
  xi: Uint8Array;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  address: Uint8Array;
  bump: number;
}

/** Solana off-curve check: Edwards decompression with the RFC 8032 range, not ZIP-215. */
export function isOnCurve(bytes: Uint8Array): boolean {
  try {
    ed25519.Point.fromBytes(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Solana `create_program_address`: sha256(seeds || program || "ProgramDerivedAddress"), off-curve. */
export function createProgramAddress(seeds: Uint8Array[], programId: Uint8Array): Uint8Array {
  for (const seed of seeds) {
    if (seed.length > 32) throw new Error("PDA seed exceeds 32 bytes");
  }
  const hash = sha256(concatBytes(...seeds, programId, utf8ToBytes(PDA_MARKER)));
  if (isOnCurve(hash)) throw new Error("Derived address is on the Ed25519 curve");
  return hash;
}

/**
 * System Program PDA for a typed signer.
 * Seeds: "typed-signer" || scheme (0x01) || sha256(publicKey) || bump.
 */
export function findTypedSignerAddress(publicKey: Uint8Array): { address: Uint8Array; bump: number } {
  if (publicKey.length !== ML_DSA44_PUBLIC_KEY_LEN) {
    throw new Error(`ML-DSA-44 public key must be ${ML_DSA44_PUBLIC_KEY_LEN} bytes`);
  }
  const head = [utf8ToBytes(TYPED_SIGNER_SEED), Uint8Array.of(SCHEME_ML_DSA_44), sha256(publicKey)];
  for (let bump = 255; bump >= 0; bump -= 1) {
    try {
      const address = createProgramAddress([...head, Uint8Array.of(bump)], SYSTEM_PROGRAM);
      return { address, bump };
    } catch {
      continue;
    }
  }
  throw new Error("No off-curve typed-signer bump");
}

/** Address for one explicit bump. Throws if that bump lands on-curve. */
export function typedSignerAddressAtBump(publicKey: Uint8Array, bump: number): Uint8Array {
  return createProgramAddress(
    [utf8ToBytes(TYPED_SIGNER_SEED), Uint8Array.of(SCHEME_ML_DSA_44), sha256(publicKey), Uint8Array.of(bump)],
    SYSTEM_PROGRAM,
  );
}

/**
 * SIMD-0759 key derivation.
 * xi = sha256("solana-ml-dsa-44-key-derive-v1" || seed)
 * (publicKey, secretKey) = ML-DSA.KeyGen_internal(xi)
 */
export function deriveMlDsa44(seed: Uint8Array): MlDsaWallet {
  if (seed.length !== 32) throw new Error("Seed must be 32 bytes");
  const xi = sha256(concatBytes(utf8ToBytes(KEY_DERIVE_PREFIX), seed));
  const { publicKey, secretKey } = ml_dsa44.keygen(xi);
  if (publicKey.length !== ML_DSA44_PUBLIC_KEY_LEN || secretKey.length !== ML_DSA44_SECRET_KEY_LEN) {
    throw new Error("Unexpected ML-DSA-44 key length");
  }
  const { address, bump } = findTypedSignerAddress(publicKey);
  return { seed, xi, publicKey, secretKey, address, bump };
}

export function randomSeed(): Uint8Array {
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  return seed;
}
