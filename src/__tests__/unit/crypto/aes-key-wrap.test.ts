/**
 * RFC 3394 section 4 test vectors (AES key wrap with the default IV).
 */
import { describe, it, expect } from 'vitest';
import { aesKeyWrap, aesKeyUnwrap } from '@/crypto/cipher';
import { hexToBytes, bytesToHex } from '@/crypto/encoding';

const hex = (text: string): Uint8Array => hexToBytes(text.replace(/\s+/g, ''));

describe('AES key wrap (RFC 3394)', () => {
  it.each([
    ['4.1 128-bit key data with a 128-bit KEK', '000102030405060708090A0B0C0D0E0F', '00112233445566778899AABBCCDDEEFF', '1FA68B0A8112B447AEF34BD8FB5A7B829D3E862371D2CFE5'],
    ['4.6 256-bit key data with a 256-bit KEK', '000102030405060708090A0B0C0D0E0F101112131415161718191A1B1C1D1E1F',
      '00112233445566778899AABBCCDDEEFF000102030405060708090A0B0C0D0E0F',
      '28C9F404C4B810F4CBCCB35CFB87F8263F5786E2D80ED326CBC7F0E71A99F43BFB988B9B7A02DD21'],
  ])('%s', (_name, kek, data, wrapped) => {
    expect(bytesToHex(aesKeyWrap(hex(kek), hex(data))).toUpperCase()).toBe(wrapped);
    expect(bytesToHex(aesKeyUnwrap(hex(kek), hex(wrapped))!).toUpperCase()).toBe(data);
  });

  it('refuses a wrapped key whose integrity check fails', () => {
    const wrapped = aesKeyWrap(hex('000102030405060708090A0B0C0D0E0F'), hex('00112233445566778899AABBCCDDEEFF'));
    wrapped[3] ^= 1;
    expect(aesKeyUnwrap(hex('000102030405060708090A0B0C0D0E0F'), wrapped)).toBeNull();
  });
});
