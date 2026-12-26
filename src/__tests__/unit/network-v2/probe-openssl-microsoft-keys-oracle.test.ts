/**
 * Les clés au format Microsoft (MSBLOB, PVK) et RSAPublicKey dans `rsa`, `dsa` et `pkey`, le format annoncé par
 * `-inform`, et l'invite quand la phrase de passe manque, face à l'outil réel, dans les deux sens. La clé RSA est
 * fixe : sur une clé tirée au hasard, `-inform DER` d'un PVK ajoute une fois sur douze une erreur de décodeur
 * qui dépend des octets de la clé.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 90 des 103 cas tombent. Les 13 qui passent des deux côtés sont des TÉMOINS :
 * sept lectures ou refus où `-inform` ne changeait rien, deux lectures d'un blob public comme clé privée, deux
 * formats inconnus, `pkcs8 -topk8` sans terminal et l'invite de `pkey -aes128`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;
const LEGACY = '-provider legacy -provider default';

const RSA_KEY = `-----BEGIN PRIVATE KEY-----
MIICdgIBADANBgkqhkiG9w0BAQEFAASCAmAwggJcAgEAAoGBAMBqiEEafpXmoCBV
zU6qgDJXU8nbrST3kIvGFlRCLMQ6uhko/WlHyBPC/tGt1J+TOaqJwpWvVewEE4Vj
/G17ttyZy11Bt1bWIW8ZSJipst2I6nd7yV+G325zcqt/XMy+/h0jwCVrboIJsDdZ
uPi6Nu1OQfoGfq/t1qM75a6y1ImDAgMBAAECgYB1IORsbQpdiZQz2sctedCr1Ejm
+dh+Rk0xKJXzGI1TrkQWiMMp0U5T6UFgtiZWNTLHQzC2GZN+JkUTz/ebVdHLjVpD
BaqPlNimArh1NtXfwH3IWz7k4VFY4p8l7j7WI8xWy6ryE2MiDf7XWO4Eh7zHna0t
oVTvN3AqM+JVi1RHQQJBAOX2znkxZ6xsoTX4f+ott2mT0xfBvl8tlStva/tvYC4T
176leRlTi6jcEEmgPhlKB8CmDiaVwMFRppyT9Ugqn7MCQQDWM3M0FnMz+NTzYMgD
jx3/Azc0iTNsQ+/eji+AnIDQZuKwQwZf9VLnejdP7Jiol3pImHKkLUJPa0ug0T8m
MgbxAkB7KcBTsF4yPsvot/rqVSnSZdW894saNrOZ28cdlv0QMJhwBvfg1JoMCjC+
/g/EQ537U/RoPfRKlYyCd8v6prl5AkEArRP3o3/8aGNI1rs+Aroy16rmgZnXJkUi
3ibvtTFAWKS5yQjvbrwQ2B+F8BvSIm/7jAs6nvQ/H2MoQfKx3xAPUQJAeKFocTOw
DjP/fRx/0f0OYUJX64yYEwYhBKUDhwL48MCryIMvDVXoMuRAe/KYg4OZ6uslhlup
7m8ThXx4mm36uA==
-----END PRIVATE KEY-----
`;

const PREPARATION: readonly string[] = [
  'req -x509 -key r.key -subj /CN=a -out c.pem', 'ecparam -name prime256v1 -genkey -noout -out e.key', 'rsa -in r.key -outform DER -out r.der',
  'genpkey -quiet -genparam -algorithm DSA -pkeyopt dsa_paramgen_bits:1024 -pkeyopt dsa_paramgen_q_bits:160 -pkeyopt type:fips186_2 -pkeyopt dsa_paramgen_md:sha1 -out d.par', 'gendsa -out d.key d.par',
  'genpkey -quiet -genparam -algorithm DSA -pkeyopt dsa_paramgen_bits:1024 -out wide.par', 'gendsa -out wide.key wide.par',
  'rsa -in r.key -pubout -out rp.pem', 'rsa -in r.key -pubout -outform DER -out rp.der', 'rsa -in r.key -RSAPublicKey_out -out r.pk1', 'rsa -in r.key -RSAPublicKey_out -outform DER -out r.pk1d',
  ...['r', 'd'].flatMap((name) => {
    const tool = name === 'r' ? 'rsa' : 'dsa';
    return [
      `${tool} -in ${name}.key -outform MSBLOB -out ${name}.blob`, `${tool} -in ${name}.key -pubout -outform MSBLOB -out ${name}p.blob`, `${tool} -in ${name}.key -outform PVK -pvk-none -out ${name}0.pvk`,
      `${tool} -in ${name}.key -outform PVK -passout pass:x ${LEGACY} -out ${name}s.pvk`, `${tool} -in ${name}.key -outform PVK -pvk-weak -passout pass:x ${LEGACY} -out ${name}w.pvk`,
    ];
  }),
];

describe.skipIf(!hasOpenssl)('openssl : clés au format Microsoft et RSAPublicKey face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('r.key', RSA_KEY);
    oracle.prepare(PREPARATION);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const same = async (command: string): Promise<void> => { await oracle.sameAnswer(command); };

  it.each([
    'rsa -in r.key -outform MSBLOB', 'rsa -in r.key -outform msb', 'rsa -in r.key -outform zz', 'rsa -in r.key -pubout -outform MSBLOB', 'rsa -in r.key -RSAPublicKey_out -outform MSBLOB',
    'rsa -in r.key -outform MSBLOB -noout', 'rsa -in r.key -outform MSBLOB -aes128 -passout pass:x', 'rsa -in r.key -outform PVK -pvk-none', 'rsa -in r.key -outform PVK -pvk-none -noout', 'rsa -in r.key -outform PVK',
    'rsa -in r.key -outform PVK -passout pass:x', 'rsa -in r.key -pubout -outform PVK -pvk-none', 'rsa -in rp.blob -pubin -outform PVK -pvk-none', 'rsa -in rp.blob -pubin -outform MSBLOB', 'rsa -in e.key -outform PVK',
    'dsa -in d.key -outform MSBLOB', 'dsa -in d.key -pubout -outform MSBLOB', 'dsa -in d.key -outform PVK -pvk-none', 'dsa -in d.key -outform PVK -passout pass:x', 'dsa -in d.key -pubout -outform PVK -pvk-none',
    'dsa -in dp.blob -pubin -outform PVK -pvk-none', 'dsa -in wide.key -outform MSBLOB', 'dsa -in wide.key -pubout -outform MSBLOB', 'dsa -in wide.key -outform PVK -pvk-none',
  ])('écrire : openssl %s', same);

  it.each([
    'rsa -in r.blob -noout -check', 'rsa -in r.blob -text', 'rsa -in r.blob -inform MSBLOB -noout -modulus', 'rsa -in rp.blob -pubin', 'rsa -in rp.blob', 'rsa -in rp.blob -inform MSBLOB', 'rsa -in r.blob -pubin',
    'rsa -in r0.pvk -noout -check', 'rsa -in rs.pvk -noout -check', 'rsa -in rs.pvk -noout -check -passin pass:x', `rsa -in rs.pvk -check -passin pass:x ${LEGACY}`, `rsa -in rw.pvk -check -passin pass:x ${LEGACY}`,
    `rsa -in rs.pvk -noout -check -passin pass:faux ${LEGACY}`, `rsa -in rs.pvk -inform PVK -noout -check ${LEGACY}`, 'rsa -pubin -in r0.pvk -noout', 'rsa -in d.blob',
    'pkey -in r.blob', 'pkey -in r0.pvk -noout', 'pkey -in r.blob -inform MSBLOB -noout', 'pkey -pubin -in rp.blob', 'pkey -in d.blob', 'pkey -pubin -in dp.blob', 'pkey -in r.key -outform MSBLOB',
    'dsa -in d.blob -text -noout', 'dsa -in dp.blob -pubin', 'dsa -in d0.pvk -noout -text', `dsa -in ds.pvk -noout -passin pass:x ${LEGACY}`, `dsa -in dw.pvk -noout -passin pass:x ${LEGACY}`, 'dsa -in ds.pvk -noout -passin pass:x', 'dsa -in r.blob',
    'req -new -key r.blob -subj /CN=a -noout -verify', 'x509 -in r.blob -noout',
  ])('lire : openssl %s', same);

  it.each([
    'rsa -in r.key -inform DER -noout', 'rsa -in r.der -inform PEM -noout', 'rsa -in r.der -inform DER -noout', 'rsa -in r.key -inform PVK -noout', 'rsa -in r.key -inform MSBLOB -noout', 'rsa -in r.blob -inform DER -noout', 'rsa -in r.blob -inform PEM -noout',
    'rsa -in r0.pvk -inform DER -noout', 'rsa -in r0.pvk -inform MSBLOB -noout', 'rsa -in r.key -inform zz -noout', 'rsa -in r.key -inform P12 -noout', 'rsa -pubin -in rp.pem -inform DER -noout', 'rsa -pubin -in rp.der -inform PEM -noout',
    'rsa -pubin -in c.pem -noout -inform PEM', 'pkey -in r.key -inform DER -noout',
  ])('le format annoncé décide : openssl %s', same);

  it.each([
    'rsa -RSAPublicKey_in -in r.pk1 -text -noout', 'rsa -RSAPublicKey_in -in r.pk1', 'rsa -RSAPublicKey_in -in r.pk1 -RSAPublicKey_out', 'rsa -RSAPublicKey_in -in r.pk1d', 'rsa -RSAPublicKey_in -in r.pk1d -inform DER -noout -modulus',
    'rsa -RSAPublicKey_in -in r.key', 'rsa -RSAPublicKey_in -in absent', 'rsa -RSAPublicKey_in -in r.pk1 -check', 'rsa -pubin -in r.pk1', 'pkey -pubin -in r.pk1', 'rsa -pubin -RSAPublicKey_in -in r.pk1 -noout -modulus',
    'rsa -RSAPublicKey_in -in rp.der -noout -inform DER', 'rsa -RSAPublicKey_in -in rp.pem -noout -inform PEM',
  ])('RSAPublicKey : openssl %s', same);

  it.each([
    'rsa -in r.key -aes128', 'rsa -in r.key -aes128 -traditional', 'ec -in e.key -aes128', 'ec -in e.key -aes128 -no_public', 'dsa -in d.key -aes128', 'pkey -in r.key -aes128', 'pkey -in r.key -aes128 -traditional',
    'gendsa -aes128 d.par', 'genrsa -aes128 1024', 'genpkey -algorithm ED25519 -aes128', 'pkcs8 -topk8 -in r.key',
  ])('sans terminal, la phrase de passe manque : openssl %s', same);

  it.each([
    ['rsa -in r.key -aes128 -out z.key', 'Enter pass phrase:', ['writing RSA key']], ['ec -in e.key -aes128 -out z.key', 'Enter pass phrase for PEM:', ['read EC key', 'writing EC key']],
    ['pkey -in r.key -aes128 -out z.key', 'Enter PEM pass phrase:', []], [`rsa -in r.key -outform PVK ${LEGACY} -out z.key`, 'Enter pass phrase for PVK:', ['writing RSA key']],
  ] as const)('au terminal : openssl %s', async (command, prompt, preface) => {
    const { play } = await import('./_opensslPlan');
    const line = `openssl ${command.replace(/([\w.]+\.key)/g, '/root/oracle/$1')}`;
    const played = await play(oracle.server, line, ['secret', 'secret']);
    expect(played?.prompts).toEqual([prompt, `Verifying - ${prompt}`]);
    expect(played?.output).toEqual(preface);
    const reopened = await play(oracle.server, `openssl pkey -in /root/oracle/z.key ${LEGACY} -noout`, ['secret']);
    expect(reopened?.prompts).toEqual([command.includes('PVK') ? prompt : 'Enter pass phrase for /root/oracle/z.key:']);
    expect(reopened?.output).toEqual([]);
  });

  it.each([['rsa', 'r', 'strong'], ['rsa', 'r', 'weak'], ['dsa', 'd', 'strong'], ['dsa', 'd', 'weak']])('un coffre %s %s au niveau %s écrit par le simulateur s’ouvre dans l’openssl réel', async (tool, name, level) => {
    const written = await oracle.simulated(`${tool} -in ${name}.key -outform PVK -pvk-${level} -passout pass:secret ${LEGACY} -out made.pvk`);
    expect(written.status).toBe(0);
    const made = oracle.export('made.pvk');
    expect(oracle.real(`pkey -in ${made} -passin pass:secret ${LEGACY}`)).toEqual(oracle.real(`pkey -in ${name}.key`));
    expect(oracle.real(`pkey -in ${made} -passin pass:faux ${LEGACY}`).status).toBe(1);
  });
});
