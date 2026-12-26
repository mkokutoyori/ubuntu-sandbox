/**
 * Les clés RSA-PSS (RFC 4055) : fabrication avec restrictions, affichage, DER, certificats, et l'usage que les
 * restrictions permettent ou refusent dans dgst, pkeyutl, rsautl, req, x509, verify, cms et smime. Chaque cas
 * tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les mêmes
 * fichiers. Une signature PSS est aléatoire : sa longueur de sel est comparée en la faisant vérifier par
 * l'openssl réel sous quatre longueurs. Non comparé : `cms -verify` d'un signataire RSA-PSS, que l'openssl réel
 * refuse à tort (« illegal or unsupported padding mode », rsa_cms_verify) alors que `dgst` accepte la même clé.
 *
 * MESURÉ : avant correctif (6b3892711), 82 des 83 cas tombent : le type de clé n'existait pas. Celui qui passe des
 * deux côtés est un TÉMOIN : une option RSA-PSS refusée pour une clé RSA ordinaire.
 * Trois cas ajoutés (above.sig, above2048.sig, long.sig) : une signature plus grande que le module, et une plus longue que
 * lui, dont dgst ne lit que les premiers octets ; les trois tombent sur 75031aadf.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileTextToBytes } from '@/crypto/encoding';
import { OpenSslOracle, normalized } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const PSS = 'genpkey -quiet -algorithm RSA-PSS -pkeyopt rsa_keygen_bits:1024';
const SIGNED = '-days 7300 -subj /CN=pss';

const PREPARATION: readonly string[] = [
  `${PSS} -out free.key`, `${PSS} -pkeyopt rsa_pss_keygen_md:sha256 -pkeyopt rsa_pss_keygen_mgf1_md:sha256 -pkeyopt rsa_pss_keygen_saltlen:32 -out strict.key`,
  `${PSS} -pkeyopt rsa_pss_keygen_md:sha512 -out wide.key`, `${PSS} -pkeyopt rsa_pss_keygen_saltlen:20 -out old.key`, `${PSS} -pkeyopt rsa_pss_keygen_md:sha256 -pkeyopt rsa_pss_keygen_saltlen:100 -out huge.key`,
  ...['free', 'strict', 'wide', 'old'].map((name) => `pkey -in ${name}.key -pubout -out ${name}.pub`), 'genrsa -out plain.key 1024', `req -x509 -key plain.key ${SIGNED} -out plain.crt`,
  'dgst -sha256 -sign strict.key -out s.sig msg', 'dgst -sha256 -sigopt rsa_pss_saltlen:40 -sign strict.key -out s40.sig msg', 'dgst -sha256 -sign free.key -out f.sig msg',
  `req -x509 -key strict.key ${SIGNED} -out strict.crt`, `req -x509 -key free.key ${SIGNED} -out free.crt`, 'req -new -key strict.key -subj /CN=a -out strict.csr', 'req -new -key free.key -sha384 -subj /CN=a -out free.csr',
  'x509 -req -in free.csr -CA strict.crt -CAkey strict.key -days 7000 -out leaf.crt', 'pkcs12 -export -inkey strict.key -in strict.crt -passout pass:x -out strict.p12',
  'pkeyutl -sign -inkey strict.key -in d32 -out raw.sig', 'cms -sign -in msg -signer strict.crt -inkey strict.key -outform PEM -out s.cms',
];

describe.skipIf(!hasOpenssl)('openssl : clés RSA-PSS face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('msg', 'virement\n');
    oracle.write('d32', '0123456789abcdef0123456789abcdef');
    oracle.write('above.sig', new Uint8Array(128).fill(0xff));
    oracle.write('above2048.sig', new Uint8Array(256).fill(0xff));
    oracle.write('long.sig', new Uint8Array(600).fill(1));
    oracle.prepare(PREPARATION);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const same = async (command: string): Promise<void> => { await oracle.sameAnswer(command); };

  it.each([
    ...['free', 'strict', 'wide', 'old', 'huge'].map((name) => `pkey -in ${name}.key -text`), ...['free', 'strict', 'wide', 'old'].map((name) => `pkey -pubin -in ${name}.pub -text`),
    'rsa -in strict.key', 'rsa -in strict.key -traditional', 'rsa -in strict.key -text -noout -check', 'rsa -in strict.key -pubout', 'rsa -in strict.key -RSAPublicKey_out', 'rsa -in strict.key -outform MSBLOB', 'pkey -in strict.key -traditional',
    'pkcs8 -topk8 -nocrypt -in strict.key', 'pkcs12 -in strict.p12 -passin pass:x -nodes', 'req -in strict.csr -noout -text -verify', 'req -in free.csr -noout -text', 'x509 -in strict.crt -noout -text', 'x509 -in free.crt -noout -pubkey',
    'verify -CAfile strict.crt strict.crt', 'verify -CAfile strict.crt leaf.crt', 'crl2pkcs7 -nocrl -certfile strict.crt',
  ])('lire : openssl %s', same);

  it.each([
    'dgst -sha512 -sign strict.key msg', 'dgst -sha256 -sign old.key msg', 'dgst -sha256 -sign huge.key msg', 'dgst -sha512 -verify strict.pub -signature s.sig msg', 'dgst -sha256 -verify strict.pub -signature s.sig msg',
    'dgst -sha256 -verify strict.pub -signature s40.sig msg', 'dgst -sha256 -verify free.pub -signature f.sig msg', 'dgst -sha256 -verify free.pub -signature s.sig msg',
    'dgst -sha256 -verify free.pub -signature above.sig msg', 'dgst -sha256 -verify free.pub -signature above2048.sig msg', 'dgst -sha256 -verify free.pub -signature long.sig msg',
    ...['20', 'x931', 'none', 'pkcs1'].map((value) => `dgst -sha256 -sigopt ${value === '20' ? 'rsa_pss_saltlen' : 'rsa_padding_mode'}:${value} -sign strict.key msg`),
    'dgst -sha256 -sigopt rsa_mgf1_md:sha1 -sign strict.key msg', 'dgst -sha256 -sigopt rsa_pss_saltlen:auto -verify strict.pub -signature s40.sig msg', 'dgst -sha256 -sigopt rsa_pss_saltlen:20 -verify strict.pub -signature s.sig msg',
    'dgst -sha256 -sigopt rsa_pss_saltlen:max -verify strict.pub -signature s.sig msg', 'dgst -sha256 -sigopt rsa_pss_saltlen:40 -verify strict.pub -signature s40.sig msg',
    'pkeyutl -sign -inkey strict.key -in msg', 'pkeyutl -verify -inkey strict.key -in d32 -sigfile raw.sig', 'pkeyutl -verify -inkey strict.key -in d32 -pkeyopt digest:sha256 -sigfile raw.sig', 'pkeyutl -sign -inkey strict.key -in d32 -pkeyopt digest:sha512',
    'pkeyutl -encrypt -inkey strict.key -in msg', 'pkeyutl -decrypt -inkey strict.key -in s.sig', 'pkeyutl -derive -inkey strict.key -peerkey strict.pub', 'rsautl -sign -inkey strict.key -in msg',
    'req -new -key strict.key -subj /CN=a -sha512', 'req -new -key strict.key -subj /CN=a -sigopt rsa_pss_saltlen:20', 'x509 -req -in free.csr -CA strict.crt -CAkey strict.key -sha512',
    'cms -encrypt -in msg strict.crt', 'cms -sign -nodetach -in msg -md sha512 -signer strict.crt -inkey strict.key', 'cms -sign -outform PEM -noattr -in msg -md sha512 -signer strict.crt -inkey strict.key', 'smime -sign -in msg -signer strict.crt -inkey strict.key', 'smime -encrypt -in msg strict.crt',
  ])('les restrictions décident : openssl %s', same);

  it.each([
    'cms -sign -in msg -md sha512 -signer strict.crt -inkey strict.key', 'cms -sign -noattr -in msg -md blake2b512 -signer plain.crt -inkey plain.key', 'smime -sign -in msg -md blake2b512 -signer plain.crt -inkey plain.key',
    'smime -sign -noattr -in msg -md blake2b512 -signer plain.crt -inkey plain.key',
  ])('le message détaché est déjà écrit quand la signature échoue : openssl %s', async (command) => {
    const shaped = ({ out, ...rest }: ReturnType<typeof normalized>) => ({ ...rest, out: out.replace(/-{4}[0-9A-F]{32}/g, 'BOUNDARY') });
    expect(shaped(normalized(await oracle.simulated(command)))).toEqual(shaped(normalized(oracle.real(command))));
  });

  it.each([
    `${PSS} -pkeyopt rsa_pss_keygen_md:zorg`, `${PSS} -pkeyopt rsa_pss_keygen_saltlen:zz`, `${PSS} -pkeyopt rsa_pss_keygen_md:md5`, `${PSS} -pkeyopt rsa_pss_keygen_md:sha3-256`,
    'genpkey -quiet -algorithm RSA -pkeyopt rsa_pss_keygen_md:sha256', 'genpkey -algorithm RSA-PSS -genparam',
  ])('refuser : openssl %s', same);

  it.each([
    'dgst -sha256 -sign strict.key', 'dgst -sha256 -sigopt rsa_pss_saltlen:max -sign strict.key', 'dgst -sha256 -sigopt rsa_pss_saltlen:auto -sign strict.key', 'dgst -sha256 -sigopt rsa_pss_saltlen:digest -sign strict.key',
    'dgst -sha256 -sigopt rsa_pss_saltlen:40 -sign strict.key', 'dgst -sha256 -sigopt rsa_padding_mode:pss -sign strict.key', 'dgst -sha256 -sign free.key', 'dgst -sha1 -sign free.key', 'dgst -sha512 -sign wide.key', 'dgst -sha1 -sign old.key',
  ])('une signature du simulateur a le sel que l’openssl réel aurait mis : openssl %s', async (command) => {
    const salted = (signature: string): string[] => ['auto', '20', '32', '40'].map((length) => {
      oracle.write('made.sig', fileTextToBytes(signature));
      const name = /(\w+)\.key$/.exec(command)![1];
      return oracle.real(`dgst ${command.split(' ')[1]} -sigopt rsa_pss_saltlen:${length} -verify ${name}.pub -signature made.sig msg`).err.replace(/^40[0-9A-F]+/gm, 'T');
    });
    const [made, expected] = [await oracle.simulated(`${command} msg`), oracle.real(`${command} msg`)];
    expect(made.status).toBe(0);
    expect(salted(made.out)).toEqual(salted(expected.out));
  });

  it.each([
    [`${PSS} -pkeyopt rsa_pss_keygen_md:sha256`, 'Hash Algorithm: SHA2-256'], [PSS, 'No PSS parameter restrictions'], ['req -newkey rsa-pss:1024 -nodes -keyout - -subj /CN=x -out /dev/null', 'No PSS parameter restrictions'],
    ['req -newkey rsa-pss -pkeyopt rsa_keygen_bits:1024 -pkeyopt rsa_pss_keygen_md:sha256 -pkeyopt rsa_pss_keygen_saltlen:24 -nodes -keyout - -subj /CN=x -out /dev/null', 'Minimum Salt Length: 24'],
  ])('fabriquer : openssl %s', async (command, line) => {
    const made = await oracle.simulated(command);
    oracle.write('drawn.key', made.out);
    expect(oracle.real('pkey -in drawn.key -text -noout -check').out).toContain(line);
  });

  it('un certificat RSA-PSS signé par le simulateur est accepté par l’openssl réel', async () => {
    expect((await oracle.simulated(`req -x509 -key strict.key ${SIGNED} -out own.crt`)).status).toBe(0);
    expect((await oracle.simulated('x509 -req -in free.csr -CA own.crt -CAkey strict.key -days 700 -out ownleaf.crt')).status).toBe(0);
    const [root, leaf] = [oracle.export('own.crt'), oracle.export('ownleaf.crt')];
    expect(normalized(oracle.real(`verify -CAfile ${root} ${leaf}`))).toEqual({ out: `${leaf}: OK\n`, err: '', status: 0 });
  });
});
