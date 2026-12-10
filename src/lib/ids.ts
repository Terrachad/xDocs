const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
// 248 is the largest multiple of 62 below 256. Bytes from it up are skipped, so every character is equally likely.
const FAIR_LIMIT = 248;

/** A random id from letters and digits: short enough for a link, too many to guess. */
export function randomId(length = 14): string {
  let id = '';
  while (id.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte < FAIR_LIMIT && id.length < length) id += ALPHABET[byte % ALPHABET.length];
    }
  }
  return id;
}
