/**
 * `openssl srp` (apps/srp.c, crypto/srp) : la base de vérificateurs SRP face à l'outil réel, dans les deux sens.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers ; le sel et le vérificateur sont tirés au hasard et comparés par leur forme, puis l'openssl
 * réel valide la phrase de passe des vérificateurs que le simulateur a écrits, pour six groupes.
 *
 * Non comparé : une phrase de passe de moins de 4 caractères. Le vrai outil lit alors un tampon non
 * initialisé et répond au hasard ; le simulateur la refuse avec l'erreur de longueur que le vrai annonce.
 *
 * MESURÉ : avant correctif (11224e76c), les 32 cas tombent : la commande répondait « not implemented ». Le
 * témoin que le laboratoire est sain est l'openssl réel lui-même, qui prépare la base et répond à chaque cas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle, normalized } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;
const GROUP = 'Ewl2hcjiutMd3Fu2lgFnUXWSc67TVyy2vwYCKoS9MLsrdJVT9RgWTCuEqWJrfB6uE3LsE9GkOlaZabS7M29sj5TnzUqOLJMjiwEzArfiLr9WbMRANlF68N5AVLcPWvNx6Zjl3m5Scp0BzJBz9TkgfhzKJZ.WtP3Mv/67I/0wmRZ';

describe.skipIf(!hasOpenssl)('openssl srp face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('base', '');
    oracle.write('bad', 'I\tabc\n');
    oracle.write('group', `V\tabcd\tefgh\tzoe\t8192\t\nI\t${GROUP}\t02\tmine\t\t\n`);
    oracle.write('s.cnf', '[srp]\ndefault_srp = here\n[here]\nsrpvfile = base\n');
    oracle.write('bad.cnf', '[srp]\ndefault_srp = nowhere\n');
    oracle.prepare(['srp -srpvfile base -add -passout pass:secret alice', 'srp -srpvfile base -add -gn 1024 -userinfo Compta -passout pass:secret bob', 'srp -srpvfile base -add -gn 3072 -passout pass:secret carol']);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  it.each([
    'srp', 'srp -help', 'srp -add', 'srp -list -add', 'srp -list', 'srp -verbose -list', 'srp -srpvfile base', 'srp -srpvfile base -config s.cnf -list', 'srp -srpvfile absent -list', 'srp -srpvfile bad -list',
    'srp -srpvfile base -list', 'srp -srpvfile base -list alice', 'srp -srpvfile base -verbose -verbose -list nobody', 'srp -config s.cnf -list', 'srp -config s.cnf -verbose -name other -list', 'srp -config bad.cnf -list', 'srp -config absent.cnf -list',
    'srp -srpvfile base -add -passout pass:longue one two', 'srp -srpvfile base -add -gn 999 -passout pass:longue dave', 'srp -srpvfile base -add eve', 'srp -srpvfile base -add -passout zz eve', 'srp -srpvfile base -modify -passin pass:wrong -passout pass:longue alice',
    'srp -srpvfile base -verbose -modify -passin pass:wrong -passout pass:longue bob', 'srp -srpvfile base -modify -passin pass:longue -passout pass:longue nobody', 'srp -srpvfile base -modify -passout pass:longue alice', 'srp -srpvfile base -delete nobody',
    'srp -srpvfile group -list', 'srp -srpvfile group -verbose -verbose -list', 'srp -srpvfile group -add -gn other -passout pass:longue yan', 'srp -srpvfile group -list -gn mine -verbose',
  ])('openssl %s', async (command) => { await oracle.sameAnswer(command); });

  it('les mêmes gestes laissent la même base, sel et vérificateur mis à part', async () => {
    const drawn = (text: string): string => text.replace(/[0-9A-Za-z./]{100,}/g, 'VERIFIER').replace(/(?<=[\t"])[0-9A-Za-z./]{26,27}(?=[\t"])/g, 'SALT');
    for (const command of [
      'srp -srpvfile base -verbose -verbose -add -passout pass:sesame dora', 'srp -srpvfile base -verbose -modify -passin pass:secret -passout pass:nouveau alice', 'srp -srpvfile base -add -passout pass:longue carol',
      'srp -srpvfile base -verbose -delete bob nobody', 'srp -srpvfile base -modify -passout pass:retour -userinfo Audit bob', 'srp -srpvfile group -add -gn mine -verbose -passout pass:sesame yan',
    ]) {
      const [made, expected] = [normalized(await oracle.simulated(command)), normalized(oracle.real(command))];
      expect({ command, ...made, err: drawn(made.err) }).toEqual({ command, ...expected, err: drawn(expected.err) });
      for (const name of ['base', 'base.old', 'base.attr']) expect(drawn(oracle.simulatedText(name))).toBe(drawn(oracle.text(name)));
    }
  });

  it('l’openssl réel accepte la phrase de passe d’un vérificateur écrit par le simulateur', async () => {
    oracle.write('empty', '');
    oracle.publish();
    for (const [user, group] of [['ana', '1024'], ['ben', '1536'], ['cyd', '2048'], ['dan', '4096'], ['eli', '6144'], ['fay', '8192']]) {
      expect((await oracle.simulated(`srp -srpvfile empty -add -gn ${group} -passout pass:motdepasse ${user}`)).status).toBe(0);
    }
    const made = oracle.export('empty');
    for (const user of ['ana', 'ben', 'cyd', 'dan', 'eli', 'fay']) {
      expect(oracle.real(`srp -srpvfile ${made} -modify -passin pass:mauvais -passout pass:longue ${user}`).status).toBe(1);
      expect(oracle.real(`srp -srpvfile ${made} -modify -passin pass:motdepasse -passout pass:autre ${user}`)).toEqual({ out: '', err: '', status: 0 });
    }
  });
});
