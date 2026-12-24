import { utf8ToBytes } from '../encoding';
import { STREEBOG256, streebog256 } from '../hash/streebog';
import { hmac } from '../mac';
import { systemRandom, type RandomSource } from '../random';
import { bcryptCrypt, newBcryptSetting } from './bcryptCrypt';
import { bigCrypt, desCrypt, newDesSetting } from './desCrypt';
import { decode64, encode64, ITOA64 } from './itoa64';
import { APR1_MAGIC, MD5_CRYPT_MAGIC, md5Crypt } from './md5Crypt';
import { newSha512Salt, sha256Crypt, sha512Crypt, verifySha256Crypt, verifySha512Crypt } from './sha512Crypt';
import { newYescryptSetting, YESCRYPT_MAGIC, yescryptCrypt } from './yescryptCrypt';

export type CryptMethod = 'des' | 'bigcrypt' | 'md5' | 'sha256' | 'sha512' | 'blowfish' | 'yescrypt' | 'gost_yescrypt';

const GOST_YESCRYPT_MAGIC = '$gy$';
const DEFAULT_COST = 5;
const MD5_SALT_LENGTH = 8;
const COMPUTED_LIMIT = 256;

const asYescrypt = (secret: string): string => YESCRYPT_MAGIC + secret.slice(GOST_YESCRYPT_MAGIC.length);

function gostYescryptCrypt(password: string, secret: string): string | null {
  const hashed = yescryptCrypt(password, asYescrypt(secret));
  if (hashed === null) return null;
  const parts = hashed.split('$');
  const raw = decode64(parts[4]);
  if (raw === null) return null;
  const setting = `${GOST_YESCRYPT_MAGIC}${parts[2]}$${parts[3]}`;
  const keyed = hmac(STREEBOG256, streebog256(utf8ToBytes(password)), utf8ToBytes(setting));
  return `${setting}$${encode64(hmac(STREEBOG256, keyed, raw))}`;
}

type Scheme = (password: string, secret: string) => string | null;

function schemeOf(secret: string): Scheme {
  if (secret.startsWith(YESCRYPT_MAGIC)) return yescryptCrypt;
  if (secret.startsWith(GOST_YESCRYPT_MAGIC)) return gostYescryptCrypt;
  if (secret.startsWith('$2')) return bcryptCrypt;
  for (const magic of [MD5_CRYPT_MAGIC, APR1_MAGIC]) {
    if (secret.startsWith(magic)) return (password, md5) => md5Crypt(password, md5.slice(magic.length).split('$')[0], magic);
  }
  return desCrypt;
}

const COMPUTED = new Map<string, string | null>();

export function cryptWith(password: string, secret: string): string | null {
  const key = `${secret}\0${password}`;
  const known = COMPUTED.get(key);
  if (known !== undefined) return known;
  const result = schemeOf(secret)(password, secret);
  if (COMPUTED.size >= COMPUTED_LIMIT) COMPUTED.delete(COMPUTED.keys().next().value as string);
  COMPUTED.set(key, result);
  if (result !== null) COMPUTED.set(`${result}\0${password}`, result);
  return result;
}

export function verifyCrypt(secret: string, password: string): boolean {
  if (secret.startsWith('$6$')) return verifySha512Crypt(secret, password);
  if (secret.startsWith('$5$')) return verifySha256Crypt(secret, password);
  return cryptWith(password, secret) === secret;
}

const BAD_SETTING = /[!*:;\\\s]/;
const STRONG_SETTING = /^\$(?:y|gy|7|2[aby]|6)\$/;
const KNOWN_SETTING = /^(?:\$(?:2x|5|1|3)\$|\$sha1|\$md5|_|[./0-9A-Za-z]{2})/;

export function usesLegacyMethod(secret: string): boolean {
  return !BAD_SETTING.test(secret) && !STRONG_SETTING.test(secret) && KNOWN_SETTING.test(secret);
}

export interface HashChoice {
  readonly method?: CryptMethod;
  readonly rounds?: number | null;
}

export function hashPassword(password: string, { method = 'sha512', rounds = null }: HashChoice = {}, random: RandomSource = systemRandom): string {
  const cost = rounds ?? DEFAULT_COST;
  switch (method) {
    case 'sha512': return sha512Crypt(password, newSha512Salt(random), rounds);
    case 'sha256': return sha256Crypt(password, newSha512Salt(random), rounds);
    case 'md5': return md5Crypt(password, Array.from(random(MD5_SALT_LENGTH), (byte) => ITOA64[byte & 0x3f]).join(''));
    case 'blowfish': return cryptWith(password, newBcryptSetting(cost, random)) as string;
    case 'yescrypt': return cryptWith(password, newYescryptSetting(cost, random)) as string;
    case 'gost_yescrypt': return cryptWith(password, newYescryptSetting(cost, random).replace(YESCRYPT_MAGIC, GOST_YESCRYPT_MAGIC)) as string;
    case 'bigcrypt': return bigCrypt(password, newDesSetting(random));
    case 'des': return desCrypt(password, newDesSetting(random)) as string;
  }
}
