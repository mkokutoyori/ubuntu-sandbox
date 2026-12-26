/*
 * Probe - Ed448 (RFC 8032) and X448 (RFC 7748) as key types: the same command typed in the simulator and in the real openssl of the machine, on the same files,
 * output, errors and status compared. Ed448 signatures are deterministic, so `pkeyutl -sign` is compared byte for byte; the last case has the real openssl
 * verify a signature, a certificate and a shared secret made by the simulator. Texts from openssl-3.0.2 apps/ec.c, apps/pkeyutl.c, crypto/evp/m_sigver.c.
 * Measured against the commit before (569510524, in a copy): 49 of the 50 cases fall. The witness is `asn1parse -in e.pem`, which reads no key.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const PREPARATION: readonly string[] = [
  'genpkey -algorithm ED448 -out e.pem', 'pkey -in e.pem -pubout -out e.pub', 'pkey -in e.pem -outform DER -out e.der', 'genpkey -algorithm ED25519 -out s.pem',
  'pkey -in e.pem -aes256 -passout pass:secret -out locked.pem', 'pkeyutl -sign -inkey e.pem -rawin -in m.txt -out e.sig',
  'genpkey -algorithm X448 -out x1.pem', 'genpkey -algorithm X448 -out x2.pem', 'pkey -in x2.pem -pubout -out x2.pub', 'genpkey -algorithm X25519 -out y.pem', 'pkey -in y.pem -pubout -out y.pub',
  'req -x509 -key e.pem -subj /CN=ed448 -days 7300 -out ca.crt', 'req -new -key s.pem -subj /CN=leaf -out s.csr', 'x509 -req -in s.csr -CA ca.crt -CAkey e.pem -set_serial 7 -days 7300 -out leaf.crt',
  'req -new -key e.pem -subj /CN=ed448 -out e.csr',
];

describe.skipIf(!hasOpenssl)('openssl: Ed448 and X448 keys, as the real one', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('m.txt', 'Bonjour\nLe virement est valide.\n');
    oracle.write('m2.txt', 'Autre\n');
    oracle.write('empty.txt', '');
    oracle.prepare(PREPARATION);
  }, 120_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  it.each([
    'pkey -in e.pem', 'pkey -in e.der', 'pkey -in e.pem -text -noout', 'pkey -in e.pem -pubout', 'pkey -in e.pem -pubout -outform DER', 'pkey -in e.pem -traditional', 'pkey -in e.pem -check -noout',
    'pkey -in locked.pem -passin pass:secret', 'pkey -pubin -in e.pub -text', 'pkey -pubin -in e.pub -pubcheck -noout', 'pkcs8 -topk8 -nocrypt -in e.pem', 'asn1parse -in e.pem', 'ec -in e.pem', 'ec -in e.pem -text', 'ec -in e.pem -noout', 'ec -in e.pem -pubout', 'rsa -in e.pem',
    'pkeyutl -sign -inkey e.pem -rawin -in m.txt', 'pkeyutl -sign -inkey e.pem -rawin -in empty.txt', 'pkeyutl -sign -inkey e.pem -in m.txt', 'pkeyutl -verify -pubin -inkey e.pub -rawin -in m.txt -sigfile e.sig',
    'pkeyutl -verify -pubin -inkey e.pub -rawin -in m2.txt -sigfile e.sig', 'pkeyutl -verify -pubin -inkey e.pub -rawin -in m.txt -sigfile m.txt', 'pkeyutl -derive -inkey e.pem', 'pkeyutl -encrypt -inkey e.pem -in m.txt',
    'dgst -sha256 -sign e.pem m.txt', 'req -in e.csr -noout -text -verify', 'x509 -in ca.crt -noout -text', 'x509 -in leaf.crt -noout -text', 'x509 -in ca.crt -noout -pubkey', 'verify -CAfile ca.crt ca.crt',
    'verify -CAfile ca.crt leaf.crt', 'verify -CAfile ca.crt -auth_level 4 ca.crt', 'verify -CAfile ca.crt -auth_level 5 ca.crt', 'verify -CAfile ca.crt -check_ss_sig ca.crt',
    'x509 -req -in e.csr -signkey e.pem -set_serial 3 -days 7300 -noout -subject',
  ])('Ed448: openssl %s', async (command) => { await oracle.sameAnswer(command); });

  it.each([
    'pkey -in x1.pem', 'pkey -in x1.pem -text -noout', 'pkey -in x1.pem -pubout', 'pkey -in x1.pem -check -noout', 'pkey -pubin -in x2.pub -text', 'pkeyutl -derive -inkey x1.pem -peerkey x2.pub',
    'pkeyutl -derive -inkey x1.pem -peerkey y.pub', 'pkeyutl -derive -inkey y.pem -peerkey x2.pub', 'pkeyutl -sign -inkey x1.pem -rawin -in m.txt', 'req -new -key x1.pem -subj /CN=x', 'dgst -sha256 -sign x1.pem m.txt',
  ])('X448: openssl %s', async (command) => { await oracle.sameAnswer(command); });

  it('a key, a signature, a certificate and a shared secret made by the simulator are accepted by the real one', async () => {
    const made = async (command: string): Promise<void> => { expect((await oracle.simulated(command)).status).toBe(0); };
    await made('genpkey -algorithm ED448 -out se.pem');
    await made('pkey -in se.pem -pubout -out se.pub');
    await made('pkeyutl -sign -inkey se.pem -rawin -in m.txt -out se.sig');
    await made('req -x509 -key se.pem -subj /CN=sim -days 30 -out se.crt');
    await made('genpkey -algorithm X448 -out sx.pem');
    await made('pkey -in sx.pem -pubout -out sx.pub');
    const [pub, signature, certificate, exchange] = ['se.pub', 'se.sig', 'se.crt', 'sx.pub'].map((name) => oracle.export(name));
    expect(oracle.real(`pkeyutl -verify -pubin -inkey ${pub} -rawin -in m.txt -sigfile ${signature}`)).toMatchObject({ out: 'Signature Verified Successfully\n', status: 0 });
    expect(oracle.real(`verify -check_ss_sig -CAfile ${certificate} ${certificate}`)).toMatchObject({ out: `${certificate}: OK\n`, status: 0 });
    const theirs = oracle.real(`pkeyutl -derive -inkey x2.pem -peerkey ${exchange} -hexdump`);
    expect(theirs.status).toBe(0);
    expect(await oracle.simulated('pkeyutl -derive -inkey sx.pem -peerkey x2.pub -hexdump')).toEqual(theirs);
  });

  it.each(['genpkey -algorithm ED448 -pkeyopt a:b', 'genpkey -algorithm X448 -genparam'])('genpkey: openssl %s', async (command) => { await oracle.sameAnswer(command); });
});
