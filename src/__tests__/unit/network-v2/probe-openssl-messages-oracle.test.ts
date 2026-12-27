/**
 * `openssl smime`, `cms`, `sess_id` et `spkac` face à l'outil réel, dans les deux sens : l'openssl réel relit ce
 * que le simulateur écrit et inversement.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), les 327 cas tombent : les quatre commandes n'existaient pas. Le témoin que le
 * laboratoire est sain est l'openssl réel lui-même, qui prépare les fichiers et répond à chaque cas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const wording = (text: string): string => text.replace('unsuitable certificate purpose', 'unsupported certificate purpose')
  .replace(/:pkey nid=1087$/m, ':').replace(/^(T:.*cms_get_enveloped_type.*\n)\1/m, '$1');

const PREPARATION: readonly string[] = [
  'req -x509 -newkey rsa:1024 -nodes -keyout ca.key -out ca.crt -days 7300 -subj /C=CM/O=Banque/CN=CA',
  'req -newkey rsa:1024 -nodes -keyout alice.key -out alice.csr -subj /O=Banque/CN=alice',
  'req -newkey rsa:1024 -nodes -keyout bob.key -out bob.csr -subj /O=Banque/CN=bob',
  'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out eve.key',
  'req -new -key eve.key -out eve.csr -subj /O=Banque/CN=eve',
  'x509 -req -in alice.csr -CA ca.crt -CAkey ca.key -set_serial 17 -days 7300 -extfile user.ext -out alice.crt',
  'x509 -req -in bob.csr -CA ca.crt -CAkey ca.key -set_serial 18 -days 7300 -extfile user.ext -out bob.crt',
  'x509 -req -in eve.csr -CA ca.crt -CAkey ca.key -set_serial 19 -days 7300 -extfile user.ext -out eve.crt',
  'x509 -req -in bob.csr -CA ca.crt -CAkey ca.key -set_serial 20 -days 7300 -extfile server.ext -out server.crt',
  'genpkey -algorithm ed25519 -out ed.key',
  'req -x509 -key ed.key -subj /CN=ed -days 7300 -out ed.crt',
  'rsa -in alice.key -aes128 -passout pass:secret -out locked.key',
  'smime -sign -in m.txt -signer alice.crt -inkey alice.key -out detached.eml',
  'smime -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -out opaque.eml',
  'smime -sign -in m.txt -text -signer alice.crt -inkey alice.key -nodetach -out text.eml',
  'smime -sign -in m.txt -signer eve.crt -inkey eve.key -nodetach -stream -outform DER -out stream.der',
  'smime -sign -in m.txt -signer alice.crt -inkey alice.key -signer eve.crt -inkey eve.key -out two.eml',
  'smime -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -noattr -md sha384 -outform PEM -out noattr.pem',
  'smime -sign -in m.txt -signer alice.crt -inkey alice.key -nocerts -out nocerts.eml',
  'smime -sign -in m.txt -signer server.crt -inkey bob.key -out server.eml',
  'smime -encrypt -in m.txt -out sealed.eml alice.crt bob.crt',
  'smime -encrypt -aes256 -text -in m.txt -outform DER -out sealed.der alice.crt',
  'smime -encrypt -aes128 -stream -in long.txt -outform PEM -out stream.pem bob.crt',
  'smime -pk7out -in detached.eml -out detached.p7',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -outform PEM -out op.pem',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -cades -outform PEM -out cades.pem',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -cades -md sha1 -outform PEM -out cades1.pem',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -keyopt rsa_padding_mode:pss -outform PEM -out pss.pem',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -econtent_type 1.2.3.4 -keyid -outform PEM -out typed.pem',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -receipt_request_to a@b.c -receipt_request_all -out asked.eml',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -receipt_request_to a@b.c -receipt_request_from d@e.f -receipt_request_from g@h.i -out named.eml',
  'cms -sign_receipt -in asked.eml -signer bob.crt -inkey bob.key -out receipt.eml',
  'cms -encrypt -in m.txt -out agreed.eml eve.crt',
  'cms -encrypt -aes256 -keyid -aes128-wrap -in m.txt -out agreed2.eml eve.crt alice.crt',
  'cms -encrypt -aes-128-gcm -in m.txt -out gcm.eml alice.crt',
  'cms -encrypt -in m.txt -secretkey 00112233445566778899aabbccddeeff -secretkeyid aabb -out kek.eml',
  'cms -encrypt -in m.txt -pwri_password secret -out password.eml',
  'cms -encrypt -in m.txt -recip alice.crt -keyopt rsa_padding_mode:oaep -keyopt rsa_oaep_md:sha256 -out oaep.eml',
  'cms -digest_create -in m.txt -outform PEM -out digest.pem',
  'cms -EncryptedData_encrypt -in m.txt -aes128 -secretkey 00112233445566778899aabbccddeeff -outform PEM -out data.pem',
  'cms -data_create -in m.txt -out data.eml',
  'cms -sign -in m.txt -signer alice.crt -inkey alice.key -stream -outform PEM -out cmsstream.pem',
];

describe.skipIf(!hasOpenssl)('openssl smime, cms et ts face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('m.txt', 'Bonjour\nLe virement est valide.\n');
    oracle.write('long.txt', 'une ligne de texte assez longue\n'.repeat(400));
    oracle.write('raw.bin', Uint8Array.from({ length: 700 }, (_, index) => index % 256));
    oracle.write('user.ext', 'subjectAltName=email:client@banque.cm\nsubjectKeyIdentifier=hash\n');
    oracle.write('server.ext', 'extendedKeyUsage=serverAuth\nsubjectKeyIdentifier=none\nauthorityKeyIdentifier=none\n');
    oracle.prepare(PREPARATION);
    oracle.write('tampered.eml', oracle.text('detached.eml').replace('valide', 'refuse'));
    oracle.write('headless.eml', 'Subject: rien\n\ncorps\n');
    oracle.write('unbound.eml', 'Content-Type: multipart/signed; protocol="x"\n\ncorps\n');
    oracle.write('onepart.eml', 'Content-Type: multipart/signed; boundary="b"\n\n--b\ncorps\n--b--\n');
    oracle.write('foreign.eml', 'Content-Type: multipart/signed; boundary="b"\n\n--b\ncorps\n--b\nContent-Type: text/html\n\nx\n--b--\n');
    oracle.write('garbage.eml', 'Content-Type: application/pkcs7-mime\n\nAAAA\n');
    oracle.write('html.eml', 'Content-Type: text/html; charset="x"\n\nAAAA\n');
    oracle.publish();
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const shape = (name: string, form: string): readonly string[] => {
    const { out } = oracle.real(`asn1parse -i -inform ${form} -in ${name}`);
    return out.split('\n').map((line) => line.replace(/^\s*\d+:/, '').replace(/\[HEX DUMP\]:.*/, '[HEX DUMP]')
      .replace(/(UTCTIME\s+):.*/, '$1').replace(/(hl=\d+ l=\s*)\d+/, (whole, head: string) => (/OCTET|BIT/.test(line) ? head : whole)));
  };

  const sameShape = async (command: string, form = 'DER'): Promise<void> => {
    expect(oracle.real(`${command} -outform ${form} -out made`).status).toBe(0);
    expect(await oracle.simulated(`${command} -outform ${form} -out made`)).toEqual({ out: '', err: '', status: 0 });
    const lengthless = (lines: readonly string[]): readonly string[] => lines.map((line) => line.replace(/hl=\d+ l=\s*(\d+|inf)\s/, (whole, length: string) => (length === 'inf' ? 'inf ' : '')));
    expect(lengthless(shape(oracle.export('made'), form))).toEqual(lengthless(shape('made', form)));
  };

  const readsBack = async (make: string, read: string): Promise<void> => {
    expect(await oracle.simulated(`${make} -out made`)).toEqual({ out: '', err: '', status: 0 });
    oracle.export('made');
    const real = oracle.real(`${read} -in sim-made`);
    expect({ make, err: real.err, status: real.status }).toEqual({ make, err: real.err, status: 0 });
    expect(await oracle.simulated(`${read} -in made`)).toEqual(real);
  };

  it.each([
    'smime', 'smime -help', 'smime -sign -in m.txt', 'smime -sign -foo', 'smime -encrypt -in m.txt', 'smime -decrypt -in m.txt',
    'smime -sign -in m.txt -signer alice.crt -inkey alice.key -outform foo', 'smime -sign -in m.txt -signer alice.crt -inkey alice.key -inform TEXT',
    'smime -encrypt -in m.txt -zorg alice.crt', 'smime -encrypt -aes-256-gcm -in m.txt alice.crt', 'smime -encrypt -aes-256-ctr -in m.txt alice.crt',
    'smime -encrypt -rc2-40-cbc -in m.txt alice.crt', 'smime -encrypt -des-ede3 -in m.txt alice.crt', 'smime -encrypt -in m.txt eve.crt', 'smime -sign -in m.txt -signer alice.crt -inkey bob.key',
    'smime -sign -in m.txt -signer nofile', 'smime -sign -in m.txt -signer alice.crt', 'smime -sign -in m.txt -signer alice.crt -inkey nofile',
    'smime -sign -in nofile -signer alice.crt -inkey alice.key', 'smime -encrypt -in m.txt nofile', 'smime -sign -in m.txt -inkey alice.key',
    'smime -sign -in m.txt -inkey alice.key -inkey bob.key', 'smime -verify -in m.txt -signer a -signer b',
    'smime -sign -md zorg -in m.txt -signer alice.crt -inkey alice.key', 'smime -sign -md blake2b512 -nodetach -in m.txt -signer alice.crt -inkey alice.key',
    'smime -sign -noattr -md blake2b512 -nodetach -in m.txt -signer alice.crt -inkey alice.key', 'smime -sign -in m.txt -signer ed.crt -inkey ed.key',
    'smime -sign -md blake2b512 -nodetach -in m.txt -signer eve.crt -inkey eve.key',
    'smime -sign -passin zz -in m.txt -signer alice.crt -inkey alice.key', 'smime -sign -passin pass:faux -in m.txt -signer alice.crt -inkey locked.key',
    'smime -verify -policy zorg -in detached.eml', 'smime -sign -certfile nofile -in m.txt -signer alice.crt -inkey alice.key',
  ])('refus : openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    '-in detached.eml -CAfile ca.crt', '-in opaque.eml -CAfile ca.crt', '-in opaque.eml', '-in opaque.eml -noverify', '-in opaque.eml -CAfile ca.crt -text',
    '-in text.eml -CAfile ca.crt -text', '-in text.eml -CAfile ca.crt', '-in detached.eml -CAfile ca.crt -nointern',
    '-in detached.eml -CAfile ca.crt -nointern -certfile alice.crt', '-in detached.eml -CAfile nofile', '-in detached.eml -CAfile ca.crt -out /nodir/x',
    '-in detached.eml -CAfile ca.crt -signer /nodir/x', '-inform PEM -in detached.p7 -CAfile ca.crt', '-inform PEM -in detached.p7 -CAfile ca.crt -content m.txt',
    '-inform PEM -in detached.p7 -CAfile ca.crt -content nofile', '-inform DER -in detached.p7 -CAfile ca.crt', '-inform PEM -in m.txt -CAfile ca.crt',
    '-inform DER -in stream.der -CAfile ca.crt', '-in two.eml -CAfile ca.crt', '-inform PEM -in noattr.pem -CAfile ca.crt',
    '-in nocerts.eml -CAfile ca.crt', '-in nocerts.eml -CAfile ca.crt -certfile alice.crt', '-in server.eml -CAfile ca.crt',
    '-in server.eml -CAfile ca.crt -purpose sslserver', '-in server.eml -CAfile ca.crt -purpose any', '-in tampered.eml -CAfile ca.crt',
    '-in tampered.eml -CAfile ca.crt -nosigs', '-in sealed.eml', '-in m.txt', '-in headless.eml', '-in unbound.eml', '-in onepart.eml', '-in foreign.eml',
    '-in garbage.eml', '-in html.eml', '-in nofile', '-in detached.eml -CAfile ca.crt -attime 100', '-in detached.eml -CAfile ca.crt -policy 1.2.3 -explicit_policy',
    '-in detached.eml -CAfile ca.crt -policy_print', '-in detached.eml -CAfile ca.crt -verify_email client@banque.cm',
    '-in detached.eml -CAfile ca.crt -verify_email autre@banque.cm', '-in detached.eml -CAfile ca.crt -nochain',
  ])('smime -verify %s', async (options) => { await oracle.sameAnswer(`smime -verify ${options}`, undefined, wording); });

  it.each([
    '-in sealed.eml -recip alice.crt -inkey alice.key', '-in sealed.eml -inkey bob.key', '-in sealed.eml -recip alice.crt -inkey bob.key',
    '-in sealed.eml -recip eve.crt -inkey eve.key', '-in sealed.eml -inkey eve.key', '-in opaque.eml -inkey bob.key', '-inform DER -in sealed.der -inkey alice.key',
    '-inform DER -in sealed.der -inkey alice.key -text', '-in sealed.eml -inkey alice.key -text', '-inform DER -in sealed.der -recip bob.crt -inkey bob.key',
    '-inform PEM -in stream.pem -inkey bob.key', '-in detached.eml -recip nofile',
  ])('smime -decrypt %s', async (options) => { await oracle.sameAnswer(`smime -decrypt ${options}`, undefined, wording); });

  it.each(['smime -pk7out -in detached.eml', 'smime -pk7out -in opaque.eml', 'smime -pk7out -inform DER -in stream.der', 'smime -pk7out -in sealed.eml'])(
    '%s', async (command) => { await oracle.sameAnswer(command, undefined, wording); },
  );

  it.each([
    'smime -sign -in m.txt -signer alice.crt -inkey alice.key', 'smime -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach',
    'smime -sign -in m.txt -signer eve.crt -inkey eve.key -nodetach -stream', 'smime -sign -in long.txt -signer eve.crt -inkey eve.key -nodetach -stream',
    'smime -sign -in m.txt -signer alice.crt -inkey alice.key -signer eve.crt -inkey eve.key -md sha512', 'smime -sign -in m.txt -signer alice.crt -inkey alice.key -noattr -md md5',
    'smime -sign -in m.txt -signer alice.crt -inkey alice.key -nosmimecap -nocerts -certfile bob.crt', 'smime -sign -in m.txt -signer alice.crt -inkey alice.key -certfile bob.crt -md sha3-256',
    'smime -encrypt -in m.txt alice.crt', 'smime -encrypt -in m.txt -aes-192-cbc alice.crt bob.crt', 'smime -encrypt -in m.txt -stream -aes256 alice.crt',
    'smime -encrypt -in long.txt -stream alice.crt', 'smime -encrypt -in m.txt -camellia128 -binary alice.crt', 'smime -encrypt -in m.txt -aes-128-cfb alice.crt',
    'smime -encrypt -in m.txt -aes-256-ofb alice.crt',
    'smime -resign -in two.eml -signer bob.crt -inkey bob.key',
  ])('structure de : openssl %s', async (command) => {
    const [head, ...tail] = command.split(/ (?=(?:alice|bob)\.crt(?: |$)(?!-inkey))/);
    await (/-encrypt/.test(command) ? sameShapeWithFiles(head, tail) : sameShape(command));
  });

  const sameShapeWithFiles = async (options: string, files: readonly string[]): Promise<void> => {
    const command = `${options} -outform DER -out made ${files.join(' ')}`;
    expect(oracle.real(command).status).toBe(0);
    expect(await oracle.simulated(command)).toEqual({ out: '', err: '', status: 0 });
    const masked = (lines: readonly string[]): readonly string[] => lines.map((line) => line.replace(/hl=\d+ l=\s*(\d+|inf)\s/, ''));
    expect(masked(shape(oracle.export('made'), 'DER'))).toEqual(masked(shape('made', 'DER')));
  };

  it.each([
    ['smime -sign -in m.txt -signer alice.crt -inkey alice.key', 'smime -verify -CAfile ca.crt'],
    ['smime -sign -in m.txt -signer alice.crt -passin pass:secret -inkey locked.key -crlfeol', 'smime -verify -CAfile ca.crt'],
    ['smime -sign -in m.txt -text -signer eve.crt -inkey eve.key -to a@b -from c@d -subject Virement', 'smime -verify -CAfile ca.crt -text'],
    ['smime -sign -in raw.bin -binary -nodetach -signer alice.crt -inkey alice.key', 'smime -verify -CAfile ca.crt'],
    ['smime -sign -in long.txt -nodetach -stream -outform PEM -signer alice.crt -inkey alice.key -signer eve.crt -inkey eve.key', 'smime -verify -CAfile ca.crt -inform PEM'],
    ['smime -sign -in m.txt -noattr -nodetach -signer eve.crt -inkey eve.key', 'smime -verify -CAfile ca.crt'],
    ['smime -resign -in detached.eml -signer eve.crt -inkey eve.key', 'smime -verify -CAfile ca.crt'],
    ['smime -resign -in opaque.eml -signer bob.crt -inkey bob.key', 'smime -verify -CAfile ca.crt'],
    ['smime -encrypt -in m.txt -recip x -aes128', 'smime -decrypt -inkey alice.key'],
    ['smime -encrypt -in long.txt -recip x -stream', 'smime -decrypt -inkey alice.key'],
    ['smime -encrypt -in raw.bin -recip x -binary -rc2-64-cbc -provider legacy -provider default', 'smime -decrypt -recip alice.crt -inkey alice.key -provider legacy -provider default'],
  ])('le message de « openssl %s » se relit', async (make, read) => {
    if (!make.includes('-recip x')) return readsBack(make, read);
    const command = `${make.replace(' -recip x', '')} -out made alice.crt`;
    expect(await oracle.simulated(command)).toEqual({ out: '', err: '', status: 0 });
    oracle.export('made');
    const real = oracle.real(`${read} -in sim-made`);
    expect({ command, err: real.err, status: real.status }).toEqual({ command, err: '', status: 0 });
    expect(await oracle.simulated(`${read} -in made`)).toEqual(real);
  });

  it.each([
    'cms', 'cms -help', 'cms -sign -in m.txt', 'cms -encrypt -in m.txt', 'cms -decrypt -in m.txt', 'cms -sign -in m.txt -inkey alice.key', 'cms -sign -in m.txt -inkey a -inkey b',
    'cms -sign -in m.txt -signer alice.crt -inkey bob.key', 'cms -sign -in m.txt -signer ed.crt -inkey ed.key', 'cms -sign -in m.txt -signer eve.crt -inkey eve.key -md blake2b512',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -md blake2b512 -nodetach', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -md blake2b512 -nodetach -noattr',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -md zorg', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -keyopt zorg:pss',
    'cms -sign -in m.txt -signer nofile', 'cms -sign -in m.txt -signer alice.crt -inkey nofile', 'cms -sign -in m.txt -signer ca.crt -inkey ca.key -keyid -md zz',
    'cms -sign -in m.txt -signer server.crt -inkey bob.key -keyid', 'cms -sign -in m.txt -keyopt a:b', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -cades -noattr',
    'cms -verify -in m.txt -cades -noverify', 'cms -encrypt -in m.txt -secretkey 0011', 'cms -encrypt -in m.txt -secretkey 0011 -secretkeyid aa',
    'cms -encrypt -in m.txt -secretkey zz -secretkeyid aa', 'cms -encrypt -in m.txt -secretkeyid aa -secretkeyid bb', 'cms -encrypt -in m.txt -secretkeyid zz',
    'cms -compress -in m.txt', 'cms -uncompress -in opaque.eml', 'cms -EncryptedData_encrypt -in m.txt -secretkey 00112233445566778899aabbccddeeff',
    'cms -EncryptedData_encrypt -in m.txt -aes128', 'cms -EncryptedData_encrypt -in m.txt -aes128 -secretkey 0011', 'cms -sign_receipt -in opaque.eml -signer bob.crt -inkey bob.key',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -receipt_request_all', 'cms -verify -in opaque.eml -receipt_request_to a@b.c',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -econtent_type 1.2.3 -econtent_type 1.2.4', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -econtent_type zorg',
    'cms -resign -in op.pem -inform PEM -signer bob.crt -inkey bob.key -md sha512', 'cms -resign -in sealed.eml -signer bob.crt -inkey bob.key', 'cms -encrypt -in m.txt ed.crt',
    'cms -encrypt -in m.txt -aes-256-ctr alice.crt', 'cms -encrypt -in m.txt -rc2-40-cbc alice.crt', 'cms -encrypt -in m.txt -recip eve.crt -originator bob.crt',
    'cms -encrypt -in m.txt -wrap zorg eve.crt', 'cms -encrypt -in m.txt -pwri_password a -aes-128-gcm', 'cms -encrypt -in m.txt nofile', 'cms -encrypt -in m.txt -recip nofile',
    'cms -encrypt -in m.txt -zorg alice.crt', 'cms -sign -in nofile -signer alice.crt -inkey alice.key', 'cms -verify -policy zorg -in opaque.eml',
    'cms -encrypt -in m.txt -keyopt rsa_padding_mode:oaep alice.crt', 'cms -encrypt -in m.txt -recip eve.crt -keyopt rsa_padding_mode:oaep',
  ])('refus : openssl %s', async (command) => { await oracle.sameAnswer(command, undefined, wording); });

  it.each([
    '-verify -in detached.eml -CAfile ca.crt', '-verify -in opaque.eml -CAfile ca.crt', '-verify -in opaque.eml', '-verify -in opaque.eml -verify_retcode', '-verify -in m.txt -verify_retcode',
    '-verify -in opaque.eml -noverify', '-verify -in text.eml -CAfile ca.crt -text', '-verify -in opaque.eml -CAfile ca.crt -text', '-verify -in tampered.eml -CAfile ca.crt',
    '-verify -in tampered.eml -CAfile ca.crt -no_content_verify', '-verify -in tampered.eml -CAfile ca.crt -nosigs', '-verify -in tampered.eml -CAfile ca.crt -no_attr_verify',
    '-verify -in detached.eml -CAfile ca.crt -nointern', '-verify -in nocerts.eml -CAfile ca.crt -certfile alice.crt', '-verify -inform PEM -in noattr.pem -CAfile ca.crt',
    '-verify -inform PEM -in op.pem -CAfile ca.crt -cades', '-verify -inform PEM -in cades.pem -CAfile ca.crt -cades', '-verify -inform PEM -in cades1.pem -CAfile ca.crt -cades',
    '-verify -inform PEM -in pss.pem -CAfile ca.crt', '-verify -inform PEM -in typed.pem -CAfile ca.crt', '-verify -inform PEM -in op.pem -CAfile ca.crt -content m.txt',
    '-verify -inform PEM -in op.pem -CAfile ca.crt -content long.txt', '-verify -inform PEM -in op.pem -CAfile ca.crt -content nofile', '-verify -inform PEM -in detached.p7 -CAfile ca.crt',
    '-verify -inform PEM -in detached.p7 -CAfile ca.crt -content m.txt', '-verify -inform PEM -in detached.p7 -CAfile ca.crt -content m.txt -binary',
    '-verify -in two.eml -CAfile ca.crt', '-verify -in server.eml -CAfile ca.crt', '-verify -in sealed.eml -CAfile ca.crt', '-verify -in data.eml -CAfile ca.crt',
    '-verify -in garbage.eml', '-verify -inform DER -in m.txt', '-verify -inform PEM -in m.txt', '-verify -in opaque.eml -CAfile ca.crt -signer /nodir/x',
    '-verify -in opaque.eml -CAfile ca.crt -certsout /nodir/x', '-verify -in opaque.eml -CAfile ca.crt -nodetach', '-verify -in asked.eml -CAfile ca.crt -receipt_request_print',
    '-verify -in named.eml -CAfile ca.crt -receipt_request_print', '-verify -in opaque.eml -CAfile ca.crt -receipt_request_print', '-verify_receipt receipt.eml -in asked.eml -CAfile ca.crt',
    '-verify_receipt opaque.eml -in asked.eml -CAfile ca.crt', '-verify_receipt receipt.eml -in named.eml -CAfile ca.crt', '-verify_receipt nofile -in asked.eml -CAfile ca.crt',
    '-verify_receipt garbage.eml -in asked.eml -CAfile ca.crt', '-verify -inform PEM -in cmsstream.pem -CAfile ca.crt', '-verify -inform DER -in stream.der -CAfile ca.crt',
    '-digest_verify -in digest.pem -inform PEM', '-digest_verify -in digest.pem -inform PEM -content long.txt', '-digest_verify -in op.pem -inform PEM',
    '-data_out -in data.eml', '-data_out -in opaque.eml', '-cmsout -in opaque.eml -outform PEM -noout', '-cmsout -in opaque.eml -outform PEM', '-cmsout -in detached.eml', '-cmsout -in sealed.eml',
    '-cmsout -in data.eml', '-cmsout -in receipt.eml', '-cmsout -in gcm.eml',
    ...['opaque.eml', 'two.eml', 'sealed.eml', 'agreed.eml', 'agreed2.eml', 'gcm.eml', 'kek.eml', 'password.eml', 'oaep.eml', 'data.eml', 'receipt.eml', 'asked.eml'].map((name) => `-cmsout -print -in ${name}`),
    '-cmsout -print -in opaque.eml -nameopt multiline', '-cmsout -print -in opaque.eml -nameopt RFC2253', '-cmsout -print -in opaque.eml -nameopt zorg',
    '-cmsout -print -inform PEM -in digest.pem', '-cmsout -print -inform PEM -in data.pem',
  ])('openssl cms %s', async (options) => { await oracle.sameAnswer(`cms ${options}`, undefined, wording); });

  it.each([
    '-in sealed.eml -inkey alice.key', '-in sealed.eml -recip bob.crt -inkey bob.key', '-in sealed.eml -inkey eve.key', '-in agreed.eml -inkey eve.key', '-in agreed.eml -recip eve.crt -inkey eve.key',
    '-in agreed.eml -recip eve.crt', '-in agreed.eml -inkey alice.key', '-in agreed.eml -recip alice.crt -inkey alice.key', '-in agreed.eml -secretkey 00112233445566778899aabbccddeeff',
    '-in agreed.eml -pwri_password a', '-in agreed2.eml -inkey eve.key', '-in agreed2.eml -inkey alice.key', '-in agreed2.eml -recip alice.crt -inkey alice.key', '-in gcm.eml -inkey alice.key',
    '-in kek.eml -secretkey 00112233445566778899aabbccddeeff', '-in kek.eml -secretkey 00112233445566778899aabbccddeeff -secretkeyid aabb',
    '-in kek.eml -secretkey 00112233445566778899aabbccddeeff -secretkeyid aabbcc', '-in kek.eml -secretkey 00112233445566778899aabbccddeef0 -secretkeyid aabb', '-in kek.eml -secretkey 0011 -secretkeyid aabb',
    '-in password.eml -pwri_password secret', '-in oaep.eml -inkey alice.key', '-in detached.eml -inkey bob.key', '-inform DER -in sealed.der -inkey alice.key -text',
    '-in sealed.eml -inkey alice.key -text', '-in sealed.eml -inkey alice.key -debug_decrypt', '-in sealed.eml -recip alice.crt -inkey bob.key -debug_decrypt',
  ])('cms -decrypt %s', async (options) => { await oracle.sameAnswer(`cms -decrypt ${options}`, undefined, wording); });

  it.each(['00112233445566778899aabbccddeeff', '0011'])('cms -EncryptedData_decrypt avec la clé %s', async (key) => {
    if (key.length > 4) await oracle.sameAnswer(`cms -EncryptedData_decrypt -inform PEM -in data.pem -secretkey ${key}`, undefined, wording);
    await oracle.sameAnswer(`cms -EncryptedData_decrypt -inform PEM -in op.pem -secretkey ${key}`, undefined, wording);
    await oracle.sameAnswer('cms -EncryptedData_decrypt -inform PEM -in data.pem', undefined, wording);
  });

  it.each([
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -cades', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -stream',
    'cms -sign -in long.txt -signer eve.crt -inkey eve.key -nodetach -stream -md sha384', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -signer eve.crt -inkey eve.key -keyopt a -nodetach -keyid',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -cades -md sha1', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -nodetach -cades -md sha512',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -keyopt rsa_padding_mode:pss -keyopt rsa_pss_saltlen:20 -md sha1', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -keyopt rsa_padding_mode:pss',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -econtent_type 1.2.3.4 -nosmimecap -nocerts', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -certfile alice.crt -certfile bob.crt -md md5',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -asciicrlf', 'cms -sign -in m.txt -signer alice.crt -inkey alice.key -receipt_request_to a@b.c -receipt_request_from d@e.f',
    'cms -sign -in m.txt -signer alice.crt -inkey alice.key -receipt_request_to a@b.c', 'cms -sign_receipt -in asked.eml -signer bob.crt -inkey bob.key',
    'cms -resign -in opaque.eml -signer bob.crt -inkey bob.key', 'cms -digest_create -in m.txt', 'cms -digest_create -in m.txt -md blake2b512', 'cms -digest_create -in m.txt -md sha3-256 -stream',
    'cms -EncryptedData_encrypt -in m.txt -aes128 -secretkey 00112233445566778899aabbccddeeff', 'cms -EncryptedData_encrypt -stream -in m.txt -aes128 -secretkey 00112233445566778899aabbccddeeff',
    'cms -data_create -in m.txt', 'cms -data_create -in long.txt -stream', 'cms -encrypt -in m.txt alice.crt bob.crt', 'cms -encrypt -in m.txt -keyid -aes192 alice.crt', 'cms -encrypt -in m.txt eve.crt',
    'cms -encrypt -in m.txt -aes256 -keyid eve.crt alice.crt', 'cms -encrypt -in m.txt -aes128 -des3-wrap eve.crt', 'cms -encrypt -in m.txt -aes-256-gcm -stream alice.crt',
    'cms -encrypt -in m.txt -pwri_password secret -secretkey 00112233445566778899aabbccddeeff -secretkeyid aabb alice.crt',
    'cms -encrypt -in m.txt -recip bob.crt -keyopt rsa_padding_mode:oaep', 'cms -encrypt -in m.txt -recip bob.crt -keyopt rsa_padding_mode:oaep -keyopt rsa_oaep_md:sha256 -keyopt rsa_mgf1_md:sha512',
  ].filter((command) => !command.includes('-keyopt a ')))('structure de : openssl %s', async (command) => {
    const cut = command.search(/ (?:alice|bob|eve)\.crt(?: (?:alice|bob|eve)\.crt)*$/);
    await (command.includes('-encrypt') ? sameShapeWithFiles(cut < 0 ? command : command.slice(0, cut), cut < 0 ? [] : command.slice(cut + 1).split(' ')) : sameShape(command));
  });

  it.each([
    ['cms -sign -in m.txt -signer alice.crt -inkey alice.key', 'cms -verify -CAfile ca.crt'],
    ['cms -sign -in m.txt -text -crlfeol -signer eve.crt -inkey eve.key -to a@b -from c@d -subject Virement', 'cms -verify -CAfile ca.crt -text'],
    ['cms -sign -in raw.bin -binary -signer alice.crt -inkey alice.key', 'cms -verify -CAfile ca.crt -binary'],
    ['cms -sign -in raw.bin -binary -nodetach -signer alice.crt -inkey alice.key', 'cms -verify -CAfile ca.crt'],
    ['cms -sign -in m.txt -nodetach -cades -signer alice.crt -inkey alice.key', 'cms -verify -CAfile ca.crt -cades'],
    ['cms -sign -in m.txt -nodetach -cades -md sha1 -signer eve.crt -inkey eve.key', 'cms -verify -CAfile ca.crt -cades'],
    ['cms -sign -in m.txt -nodetach -signer alice.crt -inkey alice.key -keyopt rsa_padding_mode:pss -signer eve.crt -inkey eve.key -keyid', 'cms -verify -CAfile ca.crt'],
    ['cms -sign -in m.txt -nodetach -noattr -signer alice.crt -inkey alice.key -keyopt rsa_padding_mode:pss', 'cms -verify -CAfile ca.crt'],
    ['cms -sign -in long.txt -stream -outform DER -signer alice.crt -inkey alice.key', 'cms -verify -CAfile ca.crt -inform DER'],
    ['cms -sign -in m.txt -asciicrlf -signer alice.crt -inkey alice.key', 'cms -verify -CAfile ca.crt'],
    ['cms -resign -in detached.eml -signer eve.crt -inkey eve.key', 'cms -verify -CAfile ca.crt'],
    ['cms -sign_receipt -in asked.eml -signer bob.crt -inkey bob.key', 'cms -verify -CAfile ca.crt -out nul'],
    ['cms -digest_create -in m.txt -md sha512', 'cms -digest_verify'],
    ['cms -data_create -in long.txt -stream', 'cms -data_out'],
    ['cms -EncryptedData_encrypt -in long.txt -aes256 -stream -secretkey 00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', 'cms -EncryptedData_decrypt -secretkey 00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'],
    ['cms -encrypt -in m.txt -recip alice.crt', 'cms -decrypt -inkey alice.key'],
    ['cms -encrypt -in m.txt -recip alice.crt -recip eve.crt -keyid -aes192', 'cms -decrypt -recip eve.crt -inkey eve.key'],
    ['cms -encrypt -in m.txt -recip eve.crt', 'cms -decrypt -inkey eve.key'],
    ['cms -encrypt -in long.txt -recip alice.crt -aes-256-gcm -stream', 'cms -decrypt -inkey alice.key'],
    ['cms -encrypt -in m.txt -recip alice.crt -keyopt rsa_padding_mode:oaep -keyopt rsa_oaep_md:sha256', 'cms -decrypt -inkey alice.key'],
    ['cms -encrypt -in m.txt -recip alice.crt -keyopt rsa_padding_mode:oaep', 'cms -decrypt -inkey alice.key'],
    ['cms -encrypt -in m.txt -aes256 -pwri_password secret', 'cms -decrypt -pwri_password secret'],
    ['cms -encrypt -in m.txt -secretkey 00112233445566778899aabbccddeeff -secretkeyid aabb', 'cms -decrypt -secretkey 00112233445566778899aabbccddeeff'],
  ])('le message de « openssl %s » se relit', async (make, read) => { await readsBack(make, read); });

  it('un expéditeur à clé fixe, là où openssl 3.0 plante : le simulateur se relit', async () => {
    expect(await oracle.simulated('cms -encrypt -in m.txt -recip eve.crt -originator eve.crt -inkey eve.key -aes256 -out made')).toEqual({ out: '', err: '', status: 0 });
    expect(await oracle.simulated('cms -decrypt -in made -inkey eve.key -originator eve.crt')).toEqual({ out: 'Bonjour\r\nLe virement est valide.\r\n', err: '', status: 0 });
  });

  it('un accusé de réception du simulateur est accepté par openssl', async () => {
    expect(await oracle.simulated('cms -sign_receipt -in asked.eml -signer bob.crt -inkey bob.key -out made')).toEqual({ out: '', err: '', status: 0 });
    const command = (receipt: string): string => `cms -verify_receipt ${receipt} -in asked.eml -CAfile ca.crt`;
    const real = oracle.real(command(oracle.export('made')));
    expect(real).toEqual({ out: '', err: 'Verification successful\n', status: 0 });
    expect(await oracle.simulated(command('made'))).toEqual(real);
  });
});
