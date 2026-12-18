const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let encoded = "";
  while (value > 0n) {
    const remainder = value % 58n;
    value /= 58n;
    encoded = ALPHABET[Number(remainder)] + encoded;
  }
  return "1".repeat(zeros) + encoded;
}

export function base58Decode(text: string): Uint8Array {
  if (text.length === 0) return new Uint8Array();
  let zeros = 0;
  while (zeros < text.length && text[zeros] === "1") zeros += 1;
  let value = 0n;
  for (const char of text) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) throw new Error(`Invalid base58 character "${char}"`);
    value = value * 58n + BigInt(digit);
  }
  if (value === 0n) return new Uint8Array(zeros);
  let hex = value.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const body = new Uint8Array(hex.length / 2);
  for (let i = 0; i < body.length; i += 1) {
    body[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  const out = new Uint8Array(zeros + body.length);
  out.set(body, zeros);
  return out;
}
