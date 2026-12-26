import { aesCbcDecrypt, aesCbcEncrypt } from '@/crypto/cipher/aesCbc';
import { pkcs7Pad, pkcs7Unpad } from '@/crypto/cipher/blockModes';
import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from '@/crypto/encoding';
import { SHA256 } from '@/crypto/hash';
import { pbkdf2 } from '@/crypto/kdf/pbkdf2';
import { systemRandom } from '@/crypto/random';

const PASSWORD_HEADER = 'ORACLE-WALLET-P12';
const AUTO_LOGIN_HEADER = 'ORACLE-WALLET-SSO';
const BLOCK_BYTES = 16;
const KEY_BYTES = 32;
const ITERATIONS = 1024;
const AUTO_LOGIN_SECRET = 'cwallet.sso';

function deriveKey(secret: string, salt: Uint8Array): Uint8Array {
  return pbkdf2(SHA256, utf8ToBytes(secret), salt, ITERATIONS, KEY_BYTES);
}

function padded(text: string, bytes: number): string {
  if (text.length >= bytes) return text;
  return text + bytesToBase64(systemRandom(bytes)).slice(0, bytes - text.length);
}

export function sealWalletText(clear: string, password: string | null, bytes: number): string {
  const salt = systemRandom(BLOCK_BYTES);
  const iv = systemRandom(BLOCK_BYTES);
  const body = aesCbcEncrypt(deriveKey(password ?? AUTO_LOGIN_SECRET, salt), iv, pkcs7Pad(utf8ToBytes(clear), BLOCK_BYTES));
  return padded([password === null ? AUTO_LOGIN_HEADER : PASSWORD_HEADER, bytesToBase64(salt), bytesToBase64(iv), bytesToBase64(body), ''].join('.'), bytes);
}

export function isSealedWallet(text: string): boolean {
  return text.startsWith(`${PASSWORD_HEADER}.`) || text.startsWith(`${AUTO_LOGIN_HEADER}.`);
}

export function openWalletText(text: string, password: string | null): string | null {
  const [header, salt, iv, body] = text.split('.');
  const secret = header === AUTO_LOGIN_HEADER ? AUTO_LOGIN_SECRET : password;
  if (secret === null || salt === undefined || iv === undefined || body === undefined) return null;
  try {
    return bytesToUtf8(pkcs7Unpad(aesCbcDecrypt(deriveKey(secret, base64ToBytes(salt)), base64ToBytes(iv), base64ToBytes(body)), BLOCK_BYTES));
  } catch {
    return null;
  }
}
