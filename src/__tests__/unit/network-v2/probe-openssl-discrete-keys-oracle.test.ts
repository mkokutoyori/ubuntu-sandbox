/**
 * Les clés DSA, Diffie-Hellman et X25519 (`dsaparam`, `gendsa`, `dsa`, `dhparam`, `genpkey -genparam`,
 * `-paramfile`, `pkeyparam`, `pkeyutl -derive`) face à l'outil réel, dans les deux sens.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 147 des 148 cas tombent. Celui qui passe des deux côtés est un TÉMOIN :
 * `dhparam -in group.pem -text`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { normalized, OpenSslOracle, type Outcome } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const PREPARATION: readonly string[] = [
  'genpkey -quiet -genparam -algorithm DSA -pkeyopt dsa_paramgen_bits:1024 -out p.pem', 'dsaparam -in p.pem -outform DER -out p.der',
  'dsaparam -in p.pem -genkey -noout -out k.pem', 'dsaparam -in p.pem -genkey -outform DER -out k.der', 'dsa -in k.pem -pubout -out pub.pem',
  'dsa -in k.pem -aes256 -passout pass:secret -out locked.pem', 'gendsa -aes128 -passout pass:secret -out locked8.pem p.pem',
  'dgst -sha256 -sign k.pem -out k.sig m.txt', 'dgst -sha1 -sign k.pem -out k1.sig m.txt', 'pkeyutl -sign -inkey k.pem -rawin -digest sha384 -in m.txt -out k384.sig',
  'req -new -key k.pem -subj /CN=dsa -out k.csr', 'req -x509 -key k.pem -subj /CN=dsa -days 7300 -out k.crt', 'x509 -req -in k.csr -CA k.crt -CAkey k.pem -set_serial 1 -days 7300 -out leaf.crt',
  'smime -sign -in m.txt -signer k.crt -inkey k.pem -out k.eml', 'cms -sign -in m.txt -signer k.crt -inkey k.pem -out kc.eml',
  'dhparam -dsaparam -in p.pem -out x942.pem', 'genpkey -genparam -algorithm DH -pkeyopt group:ffdhe2048 -out group.pem', 'genpkey -genparam -algorithm DH -pkeyopt dh_rfc5114:2 -out rfc.pem',
  'genpkey -algorithm DH -pkeyopt group:ffdhe2048 -out d1.pem', 'genpkey -algorithm DH -pkeyopt group:ffdhe2048 -out d2.pem', 'pkey -in d2.pem -pubout -out d2.pub',
  'genpkey -algorithm DHX -pkeyopt dh_rfc5114:1 -out d3.pem', 'pkey -in d3.pem -pubout -out d3.pub',
  'genpkey -algorithm X25519 -out x1.pem', 'genpkey -algorithm X25519 -out x2.pem', 'pkey -in x2.pem -pubout -out x2.pub',
  'req -x509 -newkey rsa:1024 -nodes -keyout rsa.key -out rsa.crt -subj /CN=rsa -days 7300', 'ecparam -name prime256v1 -out curve.pem', 'ecparam -in curve.pem -genkey -noout -out ec.key',
];

describe.skipIf(!hasOpenssl)('openssl : clés DSA, Diffie-Hellman et X25519 face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('m.txt', 'Bonjour\nLe virement est valide.\n');
    oracle.write('m2.txt', 'Autre\n');
    oracle.prepare(PREPARATION);
  }, 120_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const same = async (command: string): Promise<void> => { await oracle.sameAnswer(command); };

  it.each([
    'dsaparam', 'dsaparam -help', 'dsaparam -h2', 'dsaparam 256', 'dsaparam 512 -noout', 'dsaparam abc', 'dsaparam -in nofile', 'dsaparam -in k.pem', 'dsaparam -in curve.pem', 'dsaparam -in p.der',
    'dsaparam -in p.pem', 'dsaparam -in p.pem -text', 'dsaparam -in p.pem -outform DER', 'dsaparam -in p.pem -noout -text', 'dsaparam -in p.pem -out /nodir/x',
    'gendsa', 'gendsa -help', 'gendsa nofile', 'gendsa k.pem', 'gendsa -zorg p.pem', 'dsa -help', 'dsa extra', 'dsa -zorg -in k.pem', 'dsa -in nofile', 'dsa -in rsa.key', 'dsa -pubin -in k.pem',
    'dsa -in pub.pem', 'dsa -in k.pem', 'dsa -in k.der', 'dsa -in k.pem -text -noout', 'dsa -in k.pem -pubout', 'dsa -in k.pem -modulus -noout', 'dsa -in k.pem -outform DER',
    'dsa -in locked.pem -passin pass:secret', 'dsa -in locked8.pem -passin pass:secret -noout', 'dsa -pubin -in pub.pem -text', 'dsa -pubin -in pub.pem -outform PVK',
    'dsa -in k.pem -outform PVK -passout pass:x', 'dsa -in k.pem -outform MSBLOB', 'pkey -in k.pem', 'pkey -in k.pem -text -noout', 'pkey -in k.pem -traditional', 'pkey -in k.pem -pubout',
    'pkey -in k.pem -check', 'pkey -in locked.pem -passin pass:secret', 'pkey -pubin -in pub.pem -text_pub -noout', 'pkey -pubin -in pub.pem -pubcheck', 'pkeyparam -in p.pem -text', 'pkeyparam -in p.pem -check',
    'pkcs8 -topk8 -nocrypt -in k.pem', 'asn1parse -in k.pem', 'rsa -in k.pem',
  ])('DSA : openssl %s', same);

  it.each([
    'dgst -sha256 -verify pub.pem -signature k.sig m.txt', 'dgst -sha256 -verify pub.pem -signature k.sig m2.txt', 'dgst -sha1 -verify pub.pem -signature k1.sig m.txt',
    'dgst -sha256 -verify pub.pem -signature m.txt m.txt', 'dgst -sha256 -prverify ec.key -signature m.txt m.txt', 'pkeyutl -verify -pubin -inkey pub.pem -rawin -digest sha384 -in m.txt -sigfile k384.sig',
    'pkeyutl -verify -pubin -inkey pub.pem -in m.txt -sigfile k.sig', 'pkeyutl -encrypt -inkey k.pem -in m.txt', 'pkeyutl -derive -inkey k.pem', 'req -in k.csr -noout -text -verify',
    'x509 -in k.crt -noout -text', 'x509 -in k.crt -noout -pubkey', 'x509 -in k.crt -noout -modulus', 'verify -CAfile k.crt k.crt', 'verify -CAfile k.crt leaf.crt', 'verify -CAfile k.crt -check_ss_sig k.crt',
    'verify -CAfile k.crt -auth_level 2 leaf.crt', 'req -x509 -key k.pem -subj /CN=dsa -md5', 'smime -verify -in k.eml -CAfile k.crt', 'cms -verify -in kc.eml -CAfile k.crt',
  ])('signature DSA : openssl %s', same);

  it.each([
    'pkey -in d1.pem', 'pkey -in d1.pem -text -noout', 'pkey -in d1.pem -check -noout', 'pkey -in d1.pem -traditional', 'pkey -pubin -in d2.pub -text', 'pkey -in d3.pem -text', 'pkey -pubin -in d3.pub -text',
    'pkeyutl -derive -inkey d1.pem -peerkey d2.pub', 'pkeyutl -sign -inkey d1.pem -in m.txt', 'req -new -key d1.pem -subj /CN=x', 'dgst -sha256 -sign d1.pem m.txt',
    'dhparam -in x942.pem', 'dhparam -in x942.pem -text -noout', 'dhparam -dsaparam -in p.pem', 'dhparam -dsaparam -in p.pem -text -noout', 'dhparam -dsaparam -in x942.pem', 'dhparam -in p.pem',
    'dhparam -dsaparam 256', 'dhparam -in rfc.pem -text', 'dhparam -in group.pem -text', 'pkeyparam -in x942.pem -text', 'pkeyparam -in rfc.pem -text', 'pkeyparam -in group.pem -text -noout',
    'pkey -in x1.pem', 'pkey -in x1.pem -text -noout', 'pkey -in x1.pem -pubout', 'pkey -in x1.pem -traditional', 'pkey -in x1.pem -check -noout', 'pkey -pubin -in x2.pub -text',
    'pkeyutl -derive -inkey x1.pem -peerkey x2.pub', 'pkeyutl -derive -inkey x1.pem -peerkey d2.pub', 'pkeyutl -sign -inkey x1.pem -in m.txt', 'pkeyutl -verify -inkey x1.pem -in m.txt -sigfile k.sig',
    'req -new -key x1.pem -subj /CN=x', 'dgst -sha256 -sign x1.pem m.txt', 'rsa -in x1.pem', 'x509 -req -in k.csr -signkey x1.pem',
  ])('DH et X25519 : openssl %s', same);

  it.each([
    'genpkey -algorithm X25519 -genparam', 'genpkey -algorithm RSA -genparam', 'genpkey -algorithm EC -genparam -pkeyopt ec_paramgen_curve:P-256 -text', 'genpkey -algorithm EC -genparam',
    'genpkey -paramfile nofile', 'genpkey -paramfile x1.pem', 'genpkey -paramfile p.pem -algorithm DSA', 'genpkey -algorithm DSA -pkeyopt dsa_paramgen_bits:1024',
    'genpkey -algorithm DSA -genparam -pkeyopt dsa_paramgen_bits:128', 'genpkey -algorithm DSA -genparam -pkeyopt dsa_paramgen_bits:zz',
    'genpkey -algorithm DSA -genparam -pkeyopt dsa_paramgen_bits:1024 -pkeyopt dsa_paramgen_q_bits:100', 'genpkey -quiet -algorithm DSA -genparam -pkeyopt type:zorg', 'genpkey -quiet -algorithm DSA -genparam -pkeyopt zorg:1',
    'genpkey -algorithm DSA', 'genpkey -algorithm DH', 'genpkey -algorithm DH -pkeyopt group:zorg', 'genpkey -algorithm DH -genparam -pkeyopt dh_param:modp_2048 -text',
    'genpkey -algorithm DH -genparam -pkeyopt dh_rfc5114:3 -text', 'genpkey -algorithm DHX -genparam -pkeyopt dh_rfc5114:2 -text', 'genpkey -algorithm DH -genparam -pkeyopt dh_paramgen_prime_len:128',
    'genpkey -algorithm DH -genparam -pkeyopt dh_rfc5114:9', 'genpkey -algorithm X25519 -pkeyopt a:b',
  ])('genpkey : openssl %s', same);

  const labels = (outcome: Outcome): string => normalized(outcome).out.split('\n').filter((line) => line !== '' && !/^\s*([0-9a-f]{2}:)*[0-9a-f]{2}:?$/.test(line)
    && !/^[A-Za-z0-9+/=]+$/.test(line)).join('\n').replace(/pcounter: \d+/, 'pcounter: N');

  it.each([
    'dsaparam 512 -text'.replace('512 -text', '-text 512'), 'dsaparam -in p.pem -genkey', 'gendsa p.pem', 'genpkey -paramfile p.pem -text', 'genpkey -paramfile x942.pem -text', 'genpkey -paramfile group.pem -text',
    'genpkey -paramfile curve.pem -text', 'genpkey -algorithm X25519 -text', 'genpkey -algorithm DHX -pkeyopt dh_rfc5114:1 -text', 'genpkey -algorithm DH -pkeyopt dh_param:ffdhe3072 -text',
    'genpkey -quiet -algorithm DSA -genparam -pkeyopt dsa_paramgen_bits:1024 -pkeyopt dsa_paramgen_q_bits:160 -pkeyopt dsa_paramgen_md:sha1 -text',
    'genpkey -quiet -algorithm DH -genparam -pkeyopt dh_paramgen_prime_len:512 -pkeyopt dh_paramgen_generator:5 -text', 'genpkey -quiet -algorithm DHX -genparam -pkeyopt dh_paramgen_prime_len:1024 -text',
    'req -x509 -newkey dsa:p.pem -nodes -keyout n.pem -subj /CN=dsa -out n.crt',
  ])('la présentation de ce qui est tiré au hasard : openssl %s', async (command) => {
    const [real, simulated] = [oracle.real(command), await oracle.simulated(command)];
    expect({ out: labels(simulated), err: simulated.err, status: simulated.status }).toEqual({ out: labels(real), err: real.err, status: real.status });
  });

  it('une clé, un paramètre et une signature DSA du simulateur sont acceptés par openssl', async () => {
    const made = async (command: string): Promise<void> => { expect((await oracle.simulated(command)).status).toBe(0); };
    await made('dsaparam -out sp.pem 1024');
    await made('gendsa -out sk.pem sp.pem');
    await made('dsa -in sk.pem -pubout -out spub.pem');
    await made('dgst -sha256 -sign sk.pem -out ssig m.txt');
    await made('req -x509 -key sk.pem -subj /CN=sim -days 30 -out scrt.pem');
    await made('smime -sign -in m.txt -signer scrt.pem -inkey sk.pem -out seml');
    const [parameters, key, pub, signature, certificate, message] = ['sp.pem', 'sk.pem', 'spub.pem', 'ssig', 'scrt.pem', 'seml'].map((name) => oracle.export(name));
    expect(oracle.real(`pkeyparam -in ${parameters} -check -noout`)).toMatchObject({ out: 'Parameters are valid\n', status: 0 });
    expect(oracle.real(`pkey -in ${key} -check -noout`)).toMatchObject({ out: 'Key is valid\n', status: 0 });
    expect(oracle.real(`dgst -sha256 -verify ${pub} -signature ${signature} m.txt`)).toMatchObject({ out: 'Verified OK\n', status: 0 });
    expect(oracle.real(`verify -check_ss_sig -CAfile ${certificate} ${certificate}`)).toMatchObject({ out: `${certificate}: OK\n`, status: 0 });
    expect(oracle.real(`smime -verify -in ${message} -CAfile ${certificate}`).err).toBe('Verification successful\n');
  });

  it.each([['DH -pkeyopt group:ffdhe2048', 'd1.pem'], ['X25519', 'x1.pem']])('un secret partagé avec openssl : %s', async (algorithm, known) => {
    expect((await oracle.simulated(`genpkey -algorithm ${algorithm} -out own.pem`)).status).toBe(0);
    expect((await oracle.simulated('pkey -in own.pem -pubout -out own.pub')).status).toBe(0);
    oracle.real(`pkey -in ${known} -pubout -out known.pub`);
    oracle.publish();
    const theirs = oracle.real(`pkeyutl -derive -inkey ${known} -peerkey ${oracle.export('own.pub')} -hexdump`);
    expect(theirs.status).toBe(0);
    expect(await oracle.simulated('pkeyutl -derive -inkey own.pem -peerkey known.pub -hexdump')).toEqual(theirs);
  });
});
