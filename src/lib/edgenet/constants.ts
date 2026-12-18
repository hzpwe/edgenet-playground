import { base58Decode } from "./base58";

/** Edgenet cluster. The browser reaches it through `/api/rpc`. */
export const EDGENET_RPC = "https://edgenet.solana.com";

/** SIMD-0759 version byte. 130 = 0x82. */
export const TX_VERSION_V2 = 0x82;

/** Packet cap on Edgenet (SIMD-0742 / SIMD-0759). */
export const MAX_PACKET_BYTES = 8192;

export const ML_DSA44_PUBLIC_KEY_LEN = 1312;
export const ML_DSA44_SECRET_KEY_LEN = 2560;
export const ML_DSA44_SIGNATURE_LEN = 2420;
/** scheme (1) + bump (1) + public key (1312) + signature (2420). */
export const ML_DSA44_TYPED_SIGNATURE_LEN = 3734;
export const SCHEME_ED25519 = 0x00;
export const SCHEME_ML_DSA_44 = 0x01;

/**
 * Bits 2 and 3: compute-unit limit and loaded-accounts data size limit.
 * Both values are present as little-endian u32s.
 */
export const CONFIG_MASK_CU_AND_DATA = 0x0c;

/**
 * Proven on the 8,192-byte Memo v1 transaction that landed in slot 59,024.
 * Consumption for a full 4,340-byte memo is about 2,723 CU; the limit is the
 * protocol maximum so the packet cannot fail the compute budget.
 */
export const COMPUTE_UNIT_LIMIT = 1_400_000;

/**
 * Required on Edgenet. An unset bit 3 requests 0 bytes and the runtime rejects
 * the transaction with MaxLoadedAccountsDataSizeExceeded. 256 KiB covers the
 * accounts a typed-signer memo or transfer actually loads.
 */
export const LOADED_ACCOUNTS_DATA_SIZE_LIMIT = 262_144;

export const KEY_DERIVE_PREFIX = "solana-ml-dsa-44-key-derive-v1";
export const TYPED_SIGNER_SEED = "typed-signer";
export const PDA_MARKER = "ProgramDerivedAddress";
export const TXID_PREFIX = "solana-tx-message-v1";

export const SYSTEM_PROGRAM_B58 = "11111111111111111111111111111111";
export const MEMO_V1_B58 = "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo";
export const MEMO_V2_B58 = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export const SYSTEM_PROGRAM = base58Decode(SYSTEM_PROGRAM_B58);
export const MEMO_V1_PROGRAM = base58Decode(MEMO_V1_B58);
export const MEMO_V2_PROGRAM = base58Decode(MEMO_V2_B58);

/** Edgenet allows 1,000 SOL per requestAirdrop. */
export const AIRDROP_LAMPORTS = 1_000_000_000_000;
export const LAMPORTS_PER_SOL = 1_000_000_000n;

export const SEED_STORAGE_KEY = "edgenet-pq-seed";
export const LAST_TX_STORAGE_KEY = "edgenet-pq-last-tx";

/** Dean Little's confirmed Edgenet memo, slot 22,673. */
export const SAMPLE_TX_ID = "55b8fb9b65bcbac7001e48ad7b83c6f3f6afebe9be271ebda9892bdecd2d27c7";

/** Confirmed 8,192-byte Memo v1 packet, slot 59,024. */
export const SAMPLE_MAX_TX_ID = "d8c7755470464061578a7b73ed9120e008f5d7e5da53efbd23ccfda6aba9411d";

/**
 * Memo v1 message overhead with two addresses, no instruction accounts, and
 * two config words. 8,192 − 3,852 = 4,340 bytes of UTF-8.
 */
export const MEMO_V1_MAX_PAYLOAD = 4340;
