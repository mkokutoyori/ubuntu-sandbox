import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';
import { play } from './_opensslPlan';

/**
 * Le même `openssl pkeyutl` / `rsautl` est tapé sur le simulateur et sur un openssl réel (3.0.13) avec les mêmes fichiers.
 * Textes portés de openssl-3.0.2 : apps/pkeyutl.c, apps/rsautl.c, providers/implementations/exchange/kdf_exch.c et kdfs/.
 *
 * 83 cas, 78 rouges sur le commit précédent (`-kdf` était refusé, `-asn1parse`, `-pkeyopt_passin` et `-x931` lus sans effet).
 * Verts des deux côtés : `-kdflen 0` et `-kdflen zz` (refus de l'analyseur d'options), et trois témoins du labo,
 * `-verifyrecover -hexdump`, `rsautl -verify -hexdump` et `-kdflen 200 -sign` (place suffisante).
 *
 * `wording` : 3.0.13 contrôle la taille dans kdf_exch.c, 3.0.2 la laisse à HKDF_Extract. Non comparés : `-encrypt -kdflen 16`,
 * où l'outil réel s'arrête sur une erreur de segmentation, et `-kdf SHA256`, dont le message porte un numéro interne.
 */
const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const wording = (text: string): string => text.replace(
  /1C80006A(:Provider routines:)kdf_derive:output buffer too small(:.*\/)exchange\/kdf_exch(\.c:N:)/, '1C80008B$1HKDF_Extract:wrong output buffer size$2kdfs/hkdf$3',
);

describe.skipIf(!hasOpenssl)('openssl pkeyutl et rsautl : dérivation, sortie ASN.1 et options secrètes face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('m', 'abc');
    oracle.write('d32', new Uint8Array(32));
    oracle.write('pw', 'secret\n');
    oracle.prepare(['genrsa -out r.key 1024', 'rsa -in r.key -pubout -out r.pub', 'pkeyutl -sign -inkey r.key -in d32 -pkeyopt digest:sha256 -out s']);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  it.each([
    'pkeyutl -kdf TLS1-PRF -kdflen 48 -pkeyopt md:SHA256 -pkeyopt hexsecret:0102 -pkeyopt hexseed:0304 -hexdump', 'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt secret:abc -pkeyopt seed:def',
    'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt hexsalt:000102 -pkeyopt hexkey:0b0b0b -pkeyopt hexinfo:f0f1 -hexdump',
    'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt hexkey:0b0b0b -pkeyopt mode:EXTRACT_ONLY -hexdump',
    'pkeyutl -kdf HKDF -kdflen 32 -pkeyopt md:SHA256 -pkeyopt hexkey:0b0b0b -pkeyopt mode:EXTRACT_ONLY -hexdump',
    'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt hexkey:0b0b0b -pkeyopt hexsalt:00 -pkeyopt mode:EXPAND_ONLY -hexdump',
    'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt hexpass: -pkeyopt hexsalt: -pkeyopt N:16 -pkeyopt r:1 -pkeyopt p:1 -hexdump',
    'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:1024 -pkeyopt r:8 -pkeyopt p:16 -hexdump', 'pkeyutl -kdf zorg -kdflen 16', 'pkeyutl -kdf HKDF',
    'pkeyutl -kdf HKDF -kdflen 16', 'pkeyutl -kdf HKDF -kdflen 0', 'pkeyutl -kdf HKDF -kdflen zz', 'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt foo:bar', 'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt md:zorg',
    'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt hexkey:zz', 'pkeyutl -kdf HKDF -kdflen 16 -inkey r.key -pkeyopt md:SHA256 -pkeyopt key:abc -hexdump',
    'pkeyutl -kdf HKDF -sign -kdflen 16 -pkeyopt md:SHA256 -pkeyopt key:abc', 'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt key:abc -in m -hexdump',
    'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt_passin secret:pass:abc -pkeyopt md:SHA256 -pkeyopt seed:def -hexdump',
    'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt_passin secret:file:pw -pkeyopt md:SHA256 -pkeyopt seed:def -hexdump',
    'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt_passin secret -pkeyopt md:SHA256 -pkeyopt seed:def -hexdump',
    'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt_passin secret:zz -pkeyopt md:SHA256 -pkeyopt seed:def -hexdump',
    'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt_passin zorg:pass:abc -pkeyopt md:SHA256 -pkeyopt seed:def -hexdump', 'pkeyutl -kdf PBKDF2 -kdflen 16',
    'pkeyutl -kdf hkdf -kdflen 16 -pkeyopt md:SHA256 -pkeyopt key:abc -pkeyopt mode:zorg -hexdump', 'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt key:abc -pkeyopt md:SHA256 -pkeyopt mode:EXTRACT_AND_EXPAND -hexdump',
    'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt md:SHA256', 'pkeyutl -kdf SCRYPT -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:1000 -pkeyopt r:8 -pkeyopt p:16 -hexdump',
    'pkeyutl -kdf SCRYPT -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:zz -hexdump', 'pkeyutl -kdf SCRYPT -kdflen 16 -pkeyopt pass:secret -hexdump', 'pkeyutl -kdf SCRYPT -kdflen 16 -hexdump',
    'pkeyutl -kdf SCRYPT -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -hexdump', 'pkeyutl -kdf SCRYPT -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:16 -pkeyopt maxmem_bytes:10 -hexdump',
    'pkeyutl -kdf TLS1-PRF -kdflen 16', 'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt md:SHA256', 'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt secret:abc',
    'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt md:MD5-SHA1 -pkeyopt secret:abc -pkeyopt seed:a -pkeyopt seed:b -hexdump', 'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt md',
    'pkeyutl -kdf TLS1-PRF -verify -kdflen 16 -pkeyopt md:SHA256', 'pkeyutl -kdf TLS1-PRF -kdflen 16 -sigfile s',
    'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt secret:abc -pkeyopt seed:a -out k16', 'pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt secret:abc -pkeyopt seed:a -asn1parse',
    'pkeyutl -kdf HKDF -kdflen 16 -pkeyopt digest:SHA256', 'pkeyutl -kdf HKDF -kdflen 9000 -pkeyopt md:SHA256 -pkeyopt key:abc', 'pkeyutl -kdf HKDF -kdflen 16 -inkey absent -pkeyopt md:SHA256 -pkeyopt key:abc',
    'pkeyutl -kdf HKDF -kdflen 16 -peerkey r.key -pkeyopt md:SHA256 -pkeyopt key:abc', 'pkeyutl -kdf HKDF -encrypt -kdflen 16', 'pkeyutl -kdf HKDF -decrypt -kdflen 16',
    'pkeyutl -kdf HKDF -verifyrecover -kdflen 16', 'pkeyutl -kdf HKDF -derive -kdflen 16 -pkeyopt md:SHA256 -pkeyopt key:abc -hexdump',
    'pkeyutl -derive -kdf HKDF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt key:abc -hexdump', 'pkeyutl -sign -kdf HKDF -kdflen 16 -pkeyopt md:SHA256 -pkeyopt key:abc -hexdump',
    'pkeyutl -kdf HKDF -kdflen 16 -peerkey r.pub -pkeyopt md:SHA256 -pkeyopt key:abc', 'pkeyutl -kdf zorg', 'pkeyutl -kdf HKDF -rawin -kdflen 16', 'pkeyutl -kdf RSA -kdflen 16',
    'pkeyutl -kdf id-scrypt -kdflen 16 -hexdump', 'pkeyutl -kdf scrypt -kdflen 16 -hexdump', 'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt pass:secret -hexdump',
    'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:16 -hexdump', 'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:16 -pkeyopt r:1 -hexdump',
    'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:1000 -hexdump', 'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:zz -hexdump',
    'pkeyutl -kdf scrypt -kdflen 16 -pkeyopt pass:secret -pkeyopt salt:NaCl -pkeyopt N:16 -pkeyopt maxmem_bytes:10 -hexdump',
    'pkeyutl -kdf tls1-prf -kdflen 16 -pkeyopt md:SHA256 -pkeyopt secret:abc -pkeyopt seed:a -hexdump',
  ])('dériver : openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    'pkeyutl -verifyrecover -inkey r.key -in s -asn1parse', 'pkeyutl -verifyrecover -inkey r.key -in s -hexdump', 'pkeyutl -verifyrecover -inkey r.key -in s -asn1parse -hexdump',
    'pkeyutl -sign -inkey r.key -in m -asn1parse', 'pkeyutl -sign -inkey r.key -in m -pkeyopt digest:sha1 -asn1parse', 'pkeyutl -kdflen 16 -sign -inkey r.key -in d32 -out x',
    'rsautl -verify -inkey r.key -in s -asn1parse', 'rsautl -verify -inkey r.key -in s -hexdump', 'rsautl -sign -x931 -inkey r.key -in d32', 'rsautl -verify -x931 -inkey r.key -in s',
    'rsautl -sign -inkey r.key -in m -asn1parse', 'rsautl -encrypt -x931 -inkey r.key -in m', 'rsautl -decrypt -x931 -inkey r.key -in s',
    'pkeyutl -sign -inkey r.key -in d32 -pkeyopt_passin digest:pass:sha256 -hexdump', 'pkeyutl -sign -inkey r.key -in d32 -pkeyopt_passin zz:pass:sha256 -hexdump',
    'pkeyutl -kdflen 200 -sign -inkey r.key -in d32 -hexdump',
  ])('openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it('au terminal, une option secrète sans valeur se demande au clavier', async () => {
    const line = 'openssl pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt_passin secret -pkeyopt md:SHA256 -pkeyopt seed:def -hexdump';
    const played = await play(oracle.server, line, ['abc']);
    expect(played?.prompts).toEqual(['Enter secret: ']);
    expect(played?.output.join('\n')).toContain(oracle.real('pkeyutl -kdf TLS1-PRF -kdflen 16 -pkeyopt secret:abc -pkeyopt md:SHA256 -pkeyopt seed:def -hexdump').out.trim());
  });
});
