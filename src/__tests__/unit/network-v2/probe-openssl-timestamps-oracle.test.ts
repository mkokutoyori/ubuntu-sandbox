/**
 * `openssl ts` (RFC 3161 : demande, réponse, vérification) face à l'outil réel, dans les deux sens.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), les 139 cas tombent : la commande n'existait pas. Le témoin que le laboratoire est
 * sain est l'openssl réel lui-même, qui prépare les fichiers et répond à chaque cas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { normalized, OpenSslOracle, type Outcome } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const timeless = (text: string): string => text.replace(/^(Time stamp: ).*$/m, '$1T').replace(/unsuitable certificate purpose/, 'unsupported certificate purpose');

const section = (name: string, changes: Readonly<Record<string, string | null>> = {}): string => {
  const settings: Record<string, string | null> = {
    serial: `${name}.srl`, crypto_device: 'builtin', signer_cert: 'tsa.crt', certs: 'ca.crt', signer_key: 'tsa.key', signer_digest: 'sha256', default_policy: 'banque_policy',
    other_policies: 'autre_policy,1.2.3.4.9', digests: 'sha1, sha256, sha384', accuracy: 'secs:1, millisecs:500, microsecs:100', clock_precision_digits: '0', ordering: 'yes',
    tsa_name: 'yes', ess_cert_id_chain: 'no', ess_cert_id_alg: 'sha1', ...changes,
  };
  return `[ ${name} ]\n${Object.entries(settings).filter(([, value]) => value !== null).map(([key, value]) => `${key} = ${value}\n`).join('')}`;
};

const CONFIGURATION = [
  'oid_section = objets\n[ objets ]\nbanque_policy = 1.2.3.4.77\nautre_policy = 1.2.3.4.78\n[ tsa ]\ndefault_tsa = main\n', section('main'),
  section('modern', { ess_cert_id_alg: 'sha256', ess_cert_id_chain: 'yes', tsa_name: 'no', ordering: 'no', accuracy: 'secs:60' }),
  section('minimal', { crypto_device: null, certs: null, other_policies: null, accuracy: null, clock_precision_digits: null, ordering: null, tsa_name: null, ess_cert_id_chain: null, ess_cert_id_alg: null }),
  section('nodigest', { digests: null }), section('baddigest', { digests: 'sha256, zorg' }), section('badaccuracy', { accuracy: 'heures:1' }), section('badflag', { ordering: 'peut-etre' }),
  section('badprecision', { clock_precision_digits: '9' }), section('badpolicy', { other_policies: 'zorg' }), section('nosignerdigest', { signer_digest: null }),
  section('badalg', { ess_cert_id_alg: 'zorg' }), section('serialgarbage', { serial: 'garbage.srl' }), section('oddserial', { serial: 'odd.srl' }), section('longserial', { serial: 'long.srl' }),
  section('nowhere', { serial: '/nodir/serial' }), section('ec', { signer_cert: 'ectsa.crt', signer_key: 'ectsa.key' }), section('noserial', { serial: null }),
].join('\n');

const PREPARATION: readonly string[] = [
  'req -x509 -newkey rsa:1024 -nodes -keyout ca.key -out ca.crt -days 7300 -subj /C=CM/O=Banque/CN=CA',
  'req -newkey rsa:1024 -nodes -keyout tsa.key -out tsa.csr -subj /O=Banque/CN=tsa',
  'req -newkey rsa:1024 -nodes -keyout alice.key -out alice.csr -subj /O=Banque/CN=alice',
  'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ectsa.key',
  'req -new -key ectsa.key -out ectsa.csr -subj /O=Banque/CN=ectsa',
  'x509 -req -in tsa.csr -CA ca.crt -CAkey ca.key -set_serial 17 -days 7300 -extfile tsa.ext -out tsa.crt',
  'x509 -req -in ectsa.csr -CA ca.crt -CAkey ca.key -set_serial 18 -days 7300 -extfile tsa.ext -out ectsa.crt',
  'x509 -req -in alice.csr -CA ca.crt -CAkey ca.key -set_serial 19 -days 7300 -out alice.crt',
  'rsa -in tsa.key -aes128 -passout pass:secret -out locked.key',
  'ts -query -data m.txt -out plain.tsq', 'ts -query -data m.txt -cert -out cert.tsq', 'ts -query -data m.txt -config ts.cnf -tspolicy autre_policy -cert -sha384 -out policy.tsq',
  'ts -query -data m.txt -tspolicy 1.2.3.4.5 -out foreign.tsq', 'ts -query -data m.txt -md5 -out md5.tsq', 'ts -query -data m.txt -no_nonce -cert -out nonceless.tsq',
  'ts -reply -config ts.cnf -queryfile plain.tsq -out plain.tsr', 'ts -reply -config ts.cnf -queryfile cert.tsq -out cert.tsr',
  'ts -reply -config ts.cnf -section modern -queryfile policy.tsq -out policy.tsr', 'ts -reply -config ts.cnf -section ec -queryfile cert.tsq -out ec.tsr',
  'ts -reply -config ts.cnf -queryfile foreign.tsq -out refused.tsr', 'ts -reply -config ts.cnf -queryfile nonceless.tsq -out nonceless.tsr',
  'ts -reply -in cert.tsr -token_out -out cert.tst', 'smime -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -outform DER -out message.der',
];

describe.skipIf(!hasOpenssl)('openssl ts face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('m.txt', 'Bonjour\nLe virement est valide.\n');
    oracle.write('ts.cnf', CONFIGURATION);
    oracle.write('tsa.ext', 'extendedKeyUsage=critical,timeStamping\nkeyUsage=digitalSignature\nsubjectKeyIdentifier=hash\n');
    oracle.write('garbage.srl', 'zz\n');
    oracle.write('odd.srl', '123\n');
    oracle.write('long.srl', '00FFFFFFFFFFFFFFFFFF\n');
    const requestSettings = '[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = client\nmatricule = 42\n[objets]\n';
    oracle.write('named.cnf', `oid_section = objets\n${requestSettings}matricule = 1.2.3.4.9\nautre = 1.2.3.4.10\n`);
    oracle.write('taken.cnf', `oid_section = objets\n${requestSettings}CN = 1.2.3.4.9\n`);
    oracle.write('used.cnf', `oid_section = objets\n${requestSettings}matricule = 2.5.4.3\n`);
    oracle.write('wrong.cnf', `oid_section = objets\n${requestSettings}matricule = 1.x.3\n`);
    oracle.write('single.cnf', `oid_section = objets\n${requestSettings}matricule = 1\n`);
    oracle.write('large.cnf', `oid_section = objets\n${requestSettings}matricule = 7.2\n`);
    oracle.write('missing.cnf', `oid_section = absents\n${requestSettings}`);
    oracle.write('objects.txt', '1.2.3.4.9 matricule Matricule interne\n');
    oracle.write('file.cnf', `oid_file = objects.txt\n${requestSettings}`);
    oracle.write('nofile.cnf', `oid_file = nofile\noid_section = objets\n${requestSettings}matricule = 1.2.3.4.9\n`);
    oracle.prepare(PREPARATION);
    oracle.write('m2.txt', 'Autre\n');
    oracle.publish();
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const same = async (command: string): Promise<void> => {
    const shown = (outcome: Outcome): Outcome => ({ ...normalized(outcome), out: timeless(normalized(outcome).out), err: timeless(normalized(outcome).err) });
    expect({ command, ...shown(await oracle.simulated(command)) }).toEqual({ command, ...shown(oracle.real(command)) });
  };

  const REPLY = 'ts -reply -config ts.cnf -queryfile cert.tsq';

  it.each([
    'ts', 'ts -help', 'ts -zorg', 'ts -query -reply', 'ts -query extra', 'ts -query -data m.txt -digest 00', 'ts -query -digest 00', 'ts -query -digest zz', 'ts -query -digest 0',
    'ts -query -digest 00:0', 'ts -query -data nofile', 'ts -query -data m.txt -zorg', 'ts -query -data m.txt -tspolicy zorg', 'ts -query -data m.txt -config nofile',
    'ts -query -data m.txt -attime 1000', 'ts -query -in m.txt', 'ts -query -in nofile', 'ts -query -data m.txt -out /nodir/x', 'ts -query -in cert.tsr', 'ts -query -in plain.tsq -text',
    'ts -query -in policy.tsq -text -config ts.cnf', 'ts -query -in policy.tsq -text', 'ts -query -in plain.tsq', 'ts -query -data m.txt -text -no_nonce -cert -sha512 -tspolicy 1.2.3.4.1',
    'ts -query -data m.txt -text -no_nonce -blake2b512', 'ts -query -data m.txt -text -no_nonce -sha3-256', 'ts -query -digest 00112233445566778899aabbccddeeff -md5 -no_nonce -text',
    'ts -query -data m.txt -no_nonce -tspolicy banque_policy -config ts.cnf',
  ])('openssl %s', async (command) => { await same(command); });

  it.each([
    'ts -reply -in plain.tsr -text', 'ts -reply -in cert.tsr -text -token_out -config ts.cnf', 'ts -reply -in cert.tsr -token_out', 'ts -reply -in cert.tst -token_in -text', 'ts -reply -in cert.tst -token_in',
    'ts -reply -in policy.tsr -text', 'ts -reply -in ec.tsr -text', 'ts -reply -in refused.tsr -text', 'ts -reply -in refused.tsr', 'ts -reply -in m.txt', 'ts -reply -in nofile',
    'ts -reply -in ca.crt -token_in', 'ts -reply -in message.der -token_in', 'ts -reply -in cert.tst', 'ts -reply -token_in', 'ts -reply -in cert.tsr -queryfile cert.tsq',
    'ts -reply -config ts.cnf', 'ts -reply -queryfile cert.tsq', 'ts -reply -queryfile nofile -config ts.cnf', `${REPLY} -section zorg`, `${REPLY} -signer alice.crt -inkey alice.key`,
    `${REPLY} -signer nofile`, `${REPLY} -signer m.txt`, `${REPLY} -inkey nofile`, `${REPLY} -inkey m.txt`, `${REPLY} -chain nofile`, `${REPLY} -tspolicy zorg`, `${REPLY} -passin zorg`,
    `${REPLY} -section nodigest`, `${REPLY} -section baddigest`, `${REPLY} -section badaccuracy`, `${REPLY} -section badflag`, `${REPLY} -section badprecision`, `${REPLY} -section badpolicy`,
    `${REPLY} -section nosignerdigest`, `${REPLY} -section badalg`, `${REPLY} -section noserial`, `${REPLY} -section serialgarbage -text`, `${REPLY} -section oddserial -text`,
    `${REPLY} -section longserial -text`, `${REPLY} -section nowhere -text`, `${REPLY} -section minimal -text`, `${REPLY} -section modern -text`, `${REPLY} -section ec -text`,
    `${REPLY} -inkey alice.key -text`, `${REPLY} -inkey locked.key -passin pass:secret -text`, `${REPLY} -tspolicy 1.2.3.4.200 -text`, `${REPLY} -md5 -text`,
    'ts -reply -config ts.cnf -queryfile foreign.tsq -text', 'ts -reply -config ts.cnf -queryfile md5.tsq -text', 'ts -reply -config ts.cnf -queryfile m.txt -text',
    'ts -reply -config ts.cnf -queryfile policy.tsq -text', 'ts -reply -config ts.cnf -queryfile nonceless.tsq -text -token_out', `${REPLY} -section main -text`, `${REPLY} -section main -text`,
  ])('openssl %s', async (command) => { await same(command); });

  it.each([
    '-queryfile plain.tsq -in plain.tsr -CAfile ca.crt', '-queryfile plain.tsq -in plain.tsr -CAfile ca.crt -untrusted tsa.crt', '-queryfile cert.tsq -in cert.tsr -CAfile ca.crt',
    '-queryfile plain.tsq -in cert.tsr -CAfile ca.crt', '-queryfile policy.tsq -in policy.tsr -CAfile ca.crt', '-queryfile cert.tsq -in policy.tsr -CAfile ca.crt',
    '-queryfile foreign.tsq -in cert.tsr -CAfile ca.crt', '-queryfile cert.tsq -in nonceless.tsr -CAfile ca.crt', '-queryfile nonceless.tsq -in cert.tsr -CAfile ca.crt',
    '-queryfile cert.tsq -in ec.tsr -CAfile ca.crt', '-queryfile foreign.tsq -in refused.tsr -CAfile ca.crt', '-data m.txt -in cert.tsr -CAfile ca.crt', '-data m2.txt -in cert.tsr -CAfile ca.crt',
    '-digest 00 -in cert.tsr -CAfile ca.crt', '-digest zz -in cert.tsr -CAfile ca.crt', '-digest 0 -in cert.tsr -CAfile ca.crt', '-data m.txt -in cert.tst -token_in -CAfile ca.crt',
    '-data m.txt -in cert.tst -CAfile ca.crt', '-data m.txt -in cert.tsr -token_in -CAfile ca.crt', '-data m.txt -in cert.tsr', '-data m.txt -in cert.tsr -CAfile nofile',
    '-data m.txt -in cert.tsr -CAfile m.txt', '-data m.txt -in cert.tsr -CAfile alice.crt', '-data m.txt -in nofile -CAfile ca.crt', '-data m.txt -in m.txt -CAfile ca.crt', '-data m.txt',
    '-data nofile -in cert.tsr -CAfile ca.crt', '-queryfile m.txt -in cert.tsr -CAfile ca.crt', '-queryfile nofile -in cert.tsr -CAfile ca.crt', '-in cert.tsr -CAfile ca.crt',
    '-data m.txt -queryfile cert.tsq -in cert.tsr', '-data m.txt -in cert.tsr -CAfile ca.crt -untrusted nofile', '-data m.txt -in cert.tsr -CAfile ca.crt -untrusted m.txt',
    '-data m.txt -in plain.tsr -CAfile ca.crt -untrusted alice.crt,tsa.crt', '-data m.txt -in cert.tsr -CAfile ca.crt -attime 1000', '-data m.txt -in cert.tsr -CAfile ca.crt -untrusted tsa.crt -attime 1000',
    '-data m.txt -in cert.tsr -CAfile ca.crt -purpose sslserver', '-data m.txt -in cert.tsr -CAfile ca.crt -policy zorg', '-data m.txt -in cert.tsr -CApath nodir',
    '-data m.txt -in message.der -token_in -CAfile ca.crt',
  ])('openssl ts -verify %s', async (options) => { await same(`ts -verify ${options}`); });

  it.each(['main', 'modern', 'minimal', 'ec'])('un jeton émis par la section %s est accepté par openssl et relu à l’identique', async (name) => {
    expect((await oracle.simulated('ts -query -data m.txt -cert -config ts.cnf -tspolicy banque_policy -out made.tsq')).status).toBe(0);
    expect((await oracle.simulated(`ts -reply -config ts.cnf -section ${name} -queryfile made.tsq -out made.tsr`)).status).toBe(0);
    const [query, response] = [oracle.export('made.tsq'), oracle.export('made.tsr')];
    expect(oracle.real(`ts -verify -queryfile ${query} -in ${response} -CAfile ca.crt`)).toMatchObject({ out: 'Verification: OK\n', status: 0 });
    oracle.publish();
    for (const command of [`ts -reply -in ${response} -text`, `ts -query -in ${query} -text`, `ts -verify -queryfile ${query} -in ${response} -CAfile ca.crt`, `asn1parse -i -inform DER -in ${response}`]) {
      expect(normalized(await oracle.simulated(command))).toEqual(normalized(oracle.real(command)));
    }
  });

  it.each(['named', 'taken', 'used', 'wrong', 'single', 'large', 'missing', 'file', 'nofile'])('les objets déclarés par %s.cnf', async (name) => {
    await same(`req -new -key alice.key -config ${name}.cnf -subject -noout`);
    await same(`ts -query -data m.txt -no_nonce -config ${name}.cnf -tspolicy matricule -text`);
    await same(`ca -config ${name}.cnf -in alice.csr`);
  });

  it('un objet déclaré ne survit pas à la commande qui l’a lu', async () => {
    await same('ts -query -data m.txt -no_nonce -config named.cnf -tspolicy autre -text');
    await same('ts -query -data m.txt -no_nonce -tspolicy autre -text');
  });

  it('la structure du jeton est celle d’openssl', async () => {
    const shape = (name: string): readonly string[] => oracle.real(`asn1parse -i -inform DER -in ${name}`).out.split('\n').map((line) => line.replace(/^\s*\d+:/, '')
      .replace(/(hl=)\d+ l=\s*\d+/, '$1').replace(/\[HEX DUMP\]:.*/, '').replace(/(TIME\s+):.*/, '$1').replace(/(INTEGER\s+):.*/, '$1'));
    for (const name of ['main', 'modern', 'minimal', 'ec']) {
      const command = `ts -reply -config ts.cnf -section ${name} -queryfile cert.tsq -out shape-${name}`;
      expect(oracle.real(command).status).toBe(0);
      expect((await oracle.simulated(command)).status).toBe(0);
      expect(shape(oracle.export(`shape-${name}`))).toEqual(shape(`shape-${name}`));
    }
  });

  it('le numéro de série avance d’un jeton à l’autre et reste dans son fichier', async () => {
    const before = BigInt(`0x${oracle.simulatedText('main.srl').trim()}`);
    expect((await oracle.simulated(`${REPLY} -out next.tsr`)).status).toBe(0);
    expect(BigInt(`0x${oracle.simulatedText('main.srl').trim()}`)).toBe(before + 1n);
  });
});
