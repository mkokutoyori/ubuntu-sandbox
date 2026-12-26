/**
 * Les encodages des clés elliptiques (`-conv_form`, `-param_enc explicit`, `-no_public`, `-no_seed`) dans `ec`,
 * `pkey`, `ecparam`, `genpkey`, les certificats et `verify`, face à l'outil réel, dans les deux sens.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 70 des 77 cas tombent. Les 7 qui passent des deux côtés sont des TÉMOINS :
 * la clé remise en forme ordinaire (`ec -in full.key -param_enc named_curve`, `ec -in short.key`), l'affichage et
 * l'empreinte de `short.pem`, `ecparam -no_seed` et la signature d'une clé explicite.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const CURVES = ['prime192v1', 'secp224r1', 'prime256v1', 'secp384r1', 'secp521r1', 'secp256k1', 'brainpoolP256r1', 'brainpoolP384r1', 'brainpoolP512r1'];
const FORMS = ['uncompressed', 'compressed', 'hybrid'];
const EXPLICIT_REQUEST = 'req -x509 -days 7300 -subj';

const PREPARATION: readonly string[] = [
  ...CURVES.map((curve) => `ecparam -name ${curve} -genkey -noout -out ${curve}.key`),
  'genrsa -out rsa.key 1024',
  'ec -in prime256v1.key -no_public -out alone.key', 'pkey -in alone.key -out alone8.key', 'ec -in prime256v1.key -conv_form compressed -out short.key',
  'ec -in prime256v1.key -conv_form hybrid -param_enc explicit -out full.key', 'pkey -in full.key -out full8.key', 'ec -in secp224r1.key -conv_form compressed -pubout -out short224.pub',
  'ec -in prime256v1.key -param_enc explicit -pubout -out full.pub', 'pkey -in secp521r1.key -ec_conv_form hybrid -pubout -out mixed521.pub',
  'ecparam -name prime256v1 -param_enc explicit -conv_form compressed -out full.par', 'ecparam -name secp384r1 -param_enc explicit -no_seed -out bare.par', 'ecparam -name prime256v1 -out named.par',
  `${EXPLICIT_REQUEST} /CN=racine -key full.key -addext basicConstraints=critical,CA:true -out explicit-root.pem`, `${EXPLICIT_REQUEST} /CN=courte -key short.key -out short.pem`,
  'req -new -subj /CN=feuille -key prime256v1.key -out leaf.csr', 'x509 -req -in leaf.csr -CA explicit-root.pem -CAkey full.key -days 7000 -out leaf.pem',
];

describe.skipIf(!hasOpenssl)('openssl : encodages des clés elliptiques face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.prepare(PREPARATION);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const same = async (command: string): Promise<void> => { await oracle.sameAnswer(command); };

  it.each(CURVES)('la courbe %s dans les trois formes et en paramètres explicites', async (curve) => {
    for (const form of FORMS) {
      await same(`ec -in ${curve}.key -conv_form ${form} -text`);
      await same(`ec -in ${curve}.key -conv_form ${form} -param_enc explicit -text -pubout`);
      await same(`ecparam -name ${curve} -conv_form ${form} -param_enc explicit -text`);
    }
  });

  it.each([
    'ec -in prime256v1.key -param_enc explicit', 'ec -in prime256v1.key -no_public', 'ec -in prime256v1.key -no_public -text -noout', 'ec -in prime256v1.key -conv_form zorg', 'ec -in prime256v1.key -param_enc zorg',
    'ec -in prime256v1.key -param_out -param_enc explicit', 'ec -in full.key', 'ec -in full.key -param_enc named_curve', 'ec -in full.key -text -noout', 'ec -in full.key -param_out', 'ec -in alone.key', 'ec -in alone.key -check -noout',
    'ec -in short.key', 'ec -in short.key -conv_form uncompressed', 'ec -pubin -in short224.pub -text', 'ec -pubin -in full.pub -conv_form hybrid', 'ec -pubin -in mixed521.pub -conv_form uncompressed',
    'pkey -in prime256v1.key', 'pkey -in prime256v1.key -ec_conv_form compressed -text', 'pkey -in prime256v1.key -ec_param_enc explicit', 'pkey -in alone.key', 'pkey -in alone8.key', 'pkey -in alone8.key -traditional',
    'pkey -in full8.key -text', 'pkey -in full8.key -pubout', 'pkey -in short.key -pubout', 'pkey -in short.key -outform DER', 'pkey -in prime256v1.key -ec_conv_form zorg', 'pkey -in rsa.key -ec_conv_form compressed',
    'pkey -pubin -in short224.pub -text', 'pkey -pubin -in full.pub -text -noout', 'pkey -pubin -in mixed521.pub', 'pkcs8 -topk8 -nocrypt -in full.key', 'pkcs8 -topk8 -nocrypt -in prime256v1.key',
  ])('openssl %s', same);

  it.each([
    'ecparam -in full.par', 'ecparam -in full.par -text -noout', 'ecparam -in full.par -param_enc named_curve', 'ecparam -in full.par -conv_form hybrid', 'ecparam -in full.par -no_seed', 'ecparam -in full.par -check',
    'ecparam -in full.par -check_named -noout', 'ecparam -in bare.par -text', 'ecparam -in named.par -param_enc explicit', 'ecparam -name prime256v1 -no_seed', 'ecparam -name prime256v1 -no_seed -param_enc explicit -outform DER',
    'ecparam -name prime256v1 -conv_form zorg', 'ecparam -name prime256v1 -param_enc zorg', 'pkeyparam -in full.par -text', 'pkeyparam -in full.par -check -noout',
    'genpkey -genparam -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -pkeyopt ec_param_enc:explicit', 'genpkey -genparam -algorithm EC -pkeyopt ec_paramgen_curve:P-384 -pkeyopt ec_param_enc:named_curve',
    'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -pkeyopt ec_param_enc:zorg',
  ])('paramètres : openssl %s', same);

  it.each([
    'x509 -in short.pem -noout -text', 'x509 -in short.pem -noout -pubkey', 'x509 -in explicit-root.pem -noout -text', 'x509 -in explicit-root.pem -noout -pubkey', 'verify -CAfile short.pem short.pem',
    'verify -CAfile explicit-root.pem leaf.pem', 'verify -CAfile explicit-root.pem -x509_strict leaf.pem', 'verify -CAfile explicit-root.pem explicit-root.pem', 'x509 -in short.pem -noout -fingerprint -sha256',
  ])('certificats : openssl %s', same);

  it.each([
    ['ecparam -name secp384r1 -genkey -noout -conv_form compressed'], ['ecparam -name prime256v1 -genkey -noout -conv_form hybrid -param_enc explicit'], ['ecparam -in full.par -genkey -noout'],
    ['genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-224 -pkeyopt ec_param_enc:explicit'], ['genpkey -paramfile full.par'], ['req -newkey ec:full.par -nodes -keyout - -subj /CN=x -out /dev/null'],
  ])('une clé tirée au hasard garde la même structure : openssl %s', async (command) => {
    const shape = (pem: string): string => {
      oracle.write('drawn.pem', pem.slice(pem.indexOf('-----BEGIN')));
      return oracle.real('asn1parse -in drawn.pem').out.replace(/(OCTET STRING +\[HEX DUMP\]:)\w*/g, '$1');
    };
    const [drawn, expected] = [await oracle.simulated(command), oracle.real(command)];
    expect(drawn.status).toBe(expected.status);
    expect(shape(drawn.out)).toBe(shape(expected.out));
    oracle.write('drawn.pem', drawn.out.slice(drawn.out.indexOf('-----BEGIN')));
    expect(oracle.real('pkey -in drawn.pem -check -noout')).toEqual({ out: 'Key is valid\n', err: '', status: 0 });
  });

  it('une clé explicite signe, et chacun vérifie la signature de l’autre', async () => {
    oracle.write('m.txt', 'Le virement est valide.\n');
    oracle.prepare(['dgst -sha256 -sign full.key -out real.sig m.txt']);
    await oracle.sameAnswer('dgst -sha256 -verify full.pub -signature real.sig m.txt');
    await oracle.sameAnswer('dgst -sha256 -verify full.pub -signature real.sig full.key');
  });
});
