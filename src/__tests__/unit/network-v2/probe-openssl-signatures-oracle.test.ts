/**
 * Les condensats de signature, les courbes et les clés de `req`, `dgst`, `pkey`, `ec`, `ecparam` face à l'outil réel.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 85 des 99 cas tombent. Les 14 qui passent des deux côtés sont des TÉMOINS :
 * `req` en SHA-256 et ses refus, la clé P-256 affichée et exportée, `ecparam` de secp521r1 et d'une courbe
 * inconnue, la signature X9.31 refusée et la demande Ed25519 relue par l'openssl réel.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { OpenSslOracle } from './_opensslOracle';

/**
 * Oracle: digests, curves, -sigopt/-vfyopt, PSS and X9.31 compared with a transcript captured from a real OpenSSL.
 *
 * Discriminated on d47860df0: 85 of 99 cases fall. The 14 that pass either way are witnesses: the SHA-256 and
 * Ed25519 requests that already existed (`req -new` alone, -sha256, on k512 and ed), the P-256 key printing
 * (`pkey -text`, `-pubout`, `ec -in`), `ecparam -name secp521r1`, and four refusals already worded like the
 * real one (`-foo`, `ecparam -name zz`, `ec_paramgen_curve:zz`, a private key given to `dgst -verify`).
 */
const oracle = new OpenSslOracle();

beforeAll(() => {
  oracle.write('msg', 'virement 42\n');
  oracle.write('ca.cnf', [
    '[ca]', 'default_ca=d', '[d]', 'new_certs_dir=.', 'database=idx', 'serial=ser', 'crlnumber=crln', 'certificate=c.pem', 'private_key=k.pem',
    'default_md=sha384', 'default_crl_days=7', 'default_days=9', 'policy=p', '[p]', 'commonName=supplied', '',
  ].join('\n'));
  oracle.write('idx', '');
  oracle.write('ser', '01\n');
  oracle.write('crln', '05\n');
  oracle.prepare([
    'genrsa -out k.pem 2048', 'genrsa -out k512.pem 512', 'genpkey -algorithm ED25519 -out ed.pem',
    ...[['p256', 'prime256v1'], ['p384', 'secp384r1'], ['p521', 'secp521r1'], ['k1', 'secp256k1'], ['p224', 'secp224r1'], ['bp', 'brainpoolP384r1']]
      .map(([file, curve]) => `ecparam -name ${curve} -genkey -noout -out ${file}.pem`),
    'req -x509 -key k.pem -subj /CN=racine -days 30 -out c.pem', 'req -new -key p384.pem -subj /CN=poste -out r.csr',
    'req -x509 -key p384.pem -sha384 -subj /CN=ec.lan -days 30 -out ec.pem',
    'req -x509 -key k.pem -sha384 -sigopt rsa_padding_mode:pss -subj /CN=pss.lan -days 30 -out pss.pem',
    'req -x509 -key k.pem -sigopt rsa_padding_mode:pss -sigopt rsa_pss_saltlen:20 -sha1 -subj /CN=pss1.lan -days 30 -out pss1.pem',
    'req -x509 -key k.pem -sigopt rsa_padding_mode:pss -sigopt rsa_mgf1_md:sha1 -subj /CN=mgf.lan -days 30 -out mgf.pem',
    'dgst -sha256 -sign k.pem -sigopt rsa_padding_mode:x931 -out x931.sig msg',
    'dgst -sha512 -sign k.pem -sigopt rsa_padding_mode:pss -sigopt rsa_mgf1_md:sha256 -out pss.sig msg',
  ]);
}, 60_000);

const REQUEST = 'req -new -key k.pem -subj /CN=a';
const SAME: Readonly<Record<string, readonly string[]>> = {
  'req : condensats': [
    ...['', '-md5', '-sha1', '-sha224', '-sha256', '-sha384', '-sha512', '-sha512-224', '-sha512-256', '-sha3-224', '-sha3-256', '-sha3-384', '-sha3-512',
      '-md5-sha1', '-sm3', '-shake128', '-blake2b512', '-foo'].map((digest) => `${REQUEST} ${digest}`),
    'req -new -key ed.pem -subj /CN=a -sha256', 'req -new -key ed.pem -subj /CN=a -sigopt digest:sha1', 'req -new -key p384.pem -subj /CN=a -md5',
    'req -new -key p384.pem -subj /CN=a -sm3', 'req -new -key k512.pem -subj /CN=a -sha512', 'req -new -key k512.pem -subj /CN=a -sha256',
  ],
  'req : -sigopt, -vfyopt, -newhdr': [
    ...['foo:bar', 'foo', 'digest:sha512', 'rsa_padding_mode:none', 'rsa_padding_mode:zz', 'rsa_padding_mode:oaep', 'rsa_padding_mode:x931', 'rsa_pss_saltlen:3']
      .map((parameter) => `${REQUEST} -sigopt ${parameter}`),
    ...['rsa_pss_saltlen:900', 'rsa_pss_saltlen:-9', 'rsa_mgf1_md:zz'].map((parameter) => `${REQUEST} -sigopt rsa_padding_mode:pss -sigopt ${parameter}`),
    'req -new -key k512.pem -subj /CN=a -sha512 -sigopt rsa_padding_mode:pss', 'req -new -key p384.pem -subj /CN=a -sigopt rsa_padding_mode:pss',
    `${REQUEST} -newhdr`, 'req -in r.csr -verify -noout', 'req -in r.csr -verify -noout -vfyopt foo:bar', 'req -in r.csr -verify -noout -vfyopt foo',
    'x509 -req -in r.csr -key k.pem -noout -vfyopt foo:bar', 'x509 -req -in r.csr -CA c.pem -CAkey k.pem -noout -sigopt foo:bar', 'x509 -req -in r.csr -CA c.pem -CAkey k.pem -noout -sm3',
  ],
  'lecture de signatures reelles': [
    ...['ec', 'pss', 'pss1', 'mgf'].flatMap((name) => [`x509 -in ${name}.pem -noout -text`, `verify -CAfile ${name}.pem ${name}.pem`]), 'req -in r.csr -noout -text',
    'dgst -sha256 -verify k.pem -signature x931.sig msg', 'dgst -sha256 -prverify k.pem -sigopt rsa_padding_mode:x931 -signature x931.sig msg',
    'dgst -sha512 -prverify k.pem -sigopt rsa_padding_mode:pss -sigopt rsa_mgf1_md:sha256 -signature pss.sig msg',
    'dgst -sha512 -prverify k.pem -sigopt rsa_padding_mode:pss -signature pss.sig msg',
    'dgst -sha256 -sign k.pem -sigopt rsa_padding_mode:x931 msg', 'dgst -md5 -sign k.pem -sigopt rsa_padding_mode:x931 msg', 'dgst -sha256 -sign k.pem -sigopt rsa_padding_mode:zz msg',
    'dgst -sha256 -sign k.pem -sigopt rsa_padding_mode:none msg',
  ],
  'cles de toutes les courbes': [
    ...['p224', 'p256', 'p384', 'p521', 'k1', 'bp'].flatMap((name) => [`pkey -in ${name}.pem -noout -text`, `pkey -in ${name}.pem -pubout`, `ec -in ${name}.pem`]),
    'ecparam -list_curves', 'ecparam -name secp521r1', 'ecparam -name secp521r1 -noout -text', 'ecparam -name zz', 'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:zz',
  ],
};

describe('openssl : signatures et courbes comme un openssl reel', () => {
  for (const [title, commands] of Object.entries(SAME)) {
    describe(title, () => {
      for (const command of commands) it(command, async () => { await oracle.sameAnswer(command); });
    });
  }
});

const algorithmLine = (text: string): string => /Signature Algorithm: (\S+)/.exec(text)?.[1] ?? '';

async function made(command: string, file: string): Promise<string> {
  const { status, err } = await oracle.simulated(command);
  expect({ command, status, err: status === 0 ? '' : err }).toEqual({ command, status: 0, err: '' });
  return oracle.export(file);
}

describe('openssl : ce que le simulateur signe, un openssl reel le verifie', () => {
  const requests: readonly (readonly [string, string])[] = [
    ['-key k.pem -sha3-512', 'RSA-SHA3-512'], ['-key k.pem -sigopt rsa_padding_mode:pss', 'rsassaPss'], ['-key k.pem -sha512 -sigopt rsa_padding_mode:pss -sigopt rsa_pss_saltlen:0', 'rsassaPss'],
    ['-key k.pem -sigopt rsa_padding_mode:pss -sigopt rsa_mgf1_md:sha512', 'rsassaPss'], ['-key p384.pem -sha384', 'ecdsa-with-SHA384'], ['-key p521.pem -sha512', 'ecdsa-with-SHA512'],
    ['-key k1.pem', 'ecdsa-with-SHA256'], ['-key bp.pem -sha1', 'ecdsa-with-SHA1'], ['-key p224.pem -sha224', 'ecdsa-with-SHA224'], ['-key ed.pem', 'ED25519'],
  ];
  for (const [options, algorithm] of requests) {
    it(`req -new ${options}`, async () => {
      const file = await made(`req -new ${options} -subj /CN=a -out s.csr`, 's.csr');
      expect(oracle.real(`req -in ${file} -verify -noout`)).toMatchObject({ err: 'Certificate request self-signature verify OK\n', status: 0 });
      expect(algorithmLine(oracle.real(`req -in ${file} -noout -text`).out)).toBe(algorithm);
    });
  }

  it('ecdsa avec SHA-3 : signe, mais aucun des deux ne sait le verifier', async () => {
    const file = await made('req -new -key p384.pem -sha3-384 -subj /CN=a -out s3.csr', 's3.csr');
    expect(algorithmLine(oracle.real(`req -in ${file} -noout -text`).out)).toBe('ecdsa_with_SHA3-384');
    oracle.publish();
    await oracle.sameAnswer(`req -in ${file} -verify -noout`);
  });

  it('req -x509 PSS sur P-521 et RSA : verify reel OK', async () => {
    const file = await made('req -x509 -key p521.pem -sha512 -subj /CN=a -out s.pem', 's.pem');
    expect(oracle.real(`verify -CAfile ${file} ${file}`).out).toBe(`${file}: OK\n`);
  });

  it('x509 -req -CA -sha512 : la chaine est verifiee par le vrai', async () => {
    const file = await made('x509 -req -in r.csr -CA c.pem -CAkey k.pem -sha512 -out feuille.pem', 'feuille.pem');
    expect(oracle.real(`verify -CAfile c.pem ${file}`).out).toBe(`${file}: OK\n`);
    expect(algorithmLine(oracle.real(`x509 -in ${file} -noout -text`).out)).toBe('sha512WithRSAEncryption');
  });

  it('ca : default_md et -md decident du condensat, pour un certificat comme pour une CRL', async () => {
    const crl = await made('ca -config ca.cnf -gencrl -out s.crl', 's.crl');
    expect(algorithmLine(oracle.real(`crl -in ${crl} -noout -text`).out)).toBe('sha384WithRSAEncryption');
    expect(oracle.real(`crl -in ${crl} -noout -CAfile c.pem`).err).toBe('verify OK\n');
    const cert = await made('ca -batch -notext -config ca.cnf -md sha512 -sigopt rsa_padding_mode:pss -in r.csr -out ca.pem', 'ca.pem');
    expect(algorithmLine(oracle.real(`x509 -in ${cert} -noout -text`).out)).toBe('rsassaPss');
    expect(oracle.real(`verify -CAfile c.pem ${cert}`).out).toBe(`${cert}: OK\n`);
  });

  it('pkeyutl -derive sur P-384 donne le meme secret que le vrai', async () => {
    oracle.real('ecparam -name secp384r1 -genkey -noout -out autre.pem');
    oracle.real('pkey -in autre.pem -pubout -out autre.pub');
    oracle.publish();
    await oracle.sameAnswer('pkeyutl -derive -inkey p384.pem -peerkey autre.pub -hexdump');
  });
});
