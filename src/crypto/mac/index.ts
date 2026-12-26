/** Message authentication codes. */
export { hmac, hmacHex, PrecomputedHmac } from './hmac';
export { aesCmac, blockCipherCmac } from './aesCmac';
export { kmac, type KmacOptions } from './kmac';
export { hotp, totp, verifyTotp, base32Decode, base32Encode, type TotpAlgorithm } from './totp';
export { sipHash, sipHash24, type SipHashShape } from './sipHash';
