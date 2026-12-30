export type SealType = 6 | 7;

export interface SealedSecret {
  readonly type: SealType;
  readonly cipher: string;
}

export type SharedSecret = string | SealedSecret;

const ENCODED = /^([067])\s+(\S.*)$/;

export const isSealed = (secret: SharedSecret): secret is SealedSecret => typeof secret !== 'string';

export const secretField = (secret: SharedSecret): string => (isSealed(secret) ? `${secret.type} ${secret.cipher}` : secret);

export function parseSharedSecret(typed: string): SharedSecret {
  const encoded = ENCODED.exec(typed);
  if (encoded === null) return typed;
  return encoded[1] === '0' ? encoded[2] : { type: Number(encoded[1]) as SealType, cipher: encoded[2] };
}
