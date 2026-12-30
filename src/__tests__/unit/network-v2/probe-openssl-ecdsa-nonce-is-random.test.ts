/**
 * An ECDSA signature made by `openssl` draws a fresh nonce: apps/dgst.c reaches crypto/ec/ecdsa_ossl.c
 * (tag openssl-3.0.2, "get random k"), so signing the same file twice gives two different signatures.
 * Measured on a real OpenSSL 3.0.13 as well.
 *
 * Discriminated on cfe40884d: the 3 "two different signatures" cases fall. The published RFC 6979 vector is
 * a non-regression witness (no additional data, same deterministic nonce) and passes either way.
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { PkiKeyPair } from '@/network/pki/PkiKeyPair';
import { p256Sign } from '@/crypto/ecc';

const VECTOR_KEY = 0xC9AFA9D845BA75166B5C215767B1D6934E50C3DB36E89B127B8A622B120F6721n;

async function signTwice(curve: string): Promise<string[]> {
  const pc = new LinuxPC('linux-pc', 'pc');
  await pc.executeCommand(`openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:${curve} -out k.pem`);
  await pc.executeCommand('openssl pkey -in k.pem -pubout -out k.pub; echo meule > m');
  const lines: string[] = [];
  for (const name of ['one', 'two']) {
    await pc.executeCommand(`openssl dgst -sha256 -sign k.pem -out ${name} m`);
    lines.push(await pc.executeCommand(`openssl dgst -sha256 -verify k.pub -signature ${name} m`));
    lines.push(await pc.executeCommand(`sha256sum < ${name}`));
  }
  return lines;
}

describe('openssl draws a fresh ECDSA nonce', () => {
  it.each(['P-256', 'P-384'])('two different signatures of one file on %s, both valid', async (curve) => {
    const [firstVerdict, first, secondVerdict, second] = await signTwice(curve);
    expect(firstVerdict).toContain('Verified OK');
    expect(secondVerdict).toContain('Verified OK');
    expect(first).not.toBe(second);
  });

  it('two different signatures of one certificate body, both valid', () => {
    const keys = PkiKeyPair.generate('ecdsa');
    const [first, second] = [PkiKeyPair.sign(keys.privateKey, 'body'), PkiKeyPair.sign(keys.privateKey, 'body')];
    expect(first).not.toBe(second);
    for (const signature of [first, second]) expect(PkiKeyPair.verify(keys.publicKey, 'body', signature)).toBe(true);
  });

  it('without additional data the nonce is still the one of RFC 6979 A.2.5', () => {
    expect(p256Sign(VECTOR_KEY, new TextEncoder().encode('sample')).r.toString(16).toUpperCase())
      .toBe('EFD48B2AACB6A8FD1140DD9CD45E81D69D2C877B56AAF991C34D0EA84EAF3716');
  });
});
