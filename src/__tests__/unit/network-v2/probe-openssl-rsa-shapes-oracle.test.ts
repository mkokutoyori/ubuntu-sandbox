/**
 * Les clés RSA d'exposant 3 et à plusieurs nombres premiers (`genrsa -3`, `-primes`, `rsa_keygen_pubexp`,
 * `rsa_keygen_primes`) face à l'outil réel, dans les deux sens.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 24 des 35 cas tombent. Les 11 qui passent des deux côtés sont des TÉMOINS :
 * lire et employer une clé d'exposant 3 faite par l'openssl réel, signer et déchiffrer avec une clé à trois
 * premiers (n, e et d suffisent), et le refus de `-primes 0`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const PREPARATION: readonly string[] = [
  'genrsa -3 -out e3.key 1024', 'genrsa -primes 3 -out m3.key 1024', 'genrsa -primes 4 -out m4.key 4096', 'rsa -in m3.key -pubout -out m3.pub', 'rsa -in e3.key -pubout -out e3.pub',
  'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_pubexp:17 -pkeyopt rsa_keygen_bits:1024 -out e17.key', 'dgst -sha256 -sign m3.key -out m3.sig msg', 'pkeyutl -encrypt -pubin -inkey m3.pub -in msg -out m3.enc',
];

describe.skipIf(!hasOpenssl)('openssl : clés RSA à exposant 3 et à plusieurs premiers face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('msg', 'virement\n');
    oracle.prepare(PREPARATION);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const same = async (command: string): Promise<void> => { await oracle.sameAnswer(command); };

  it.each([
    'rsa -in e3.key -text', 'rsa -in e3.key -noout -check', 'rsa -in e17.key -text -noout', 'rsa -in m3.key -text', 'rsa -in m3.key -noout -check', 'rsa -in m3.key -traditional', 'rsa -in m3.key -outform DER', 'rsa -in m3.key -pubout',
    'rsa -in m4.key -text -noout', 'pkey -in m4.key', 'pkey -in m3.key -text -noout', 'dgst -sha256 -sign m3.key msg', 'dgst -sha256 -sign e3.key msg', 'dgst -sha256 -verify m3.pub -signature m3.sig msg',
    'pkeyutl -decrypt -inkey m3.key -in m3.enc', 'pkey -pubin -in e3.pub -text -noout',
  ])('lire et employer : openssl %s', same);

  it.each([
    'genrsa -primes 3 512', 'genrsa -primes 4 2048', 'genrsa -primes 1 1024', 'genrsa -primes 0 1024', 'genrsa -primes 6 8192',
    'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_pubexp:4 -pkeyopt rsa_keygen_bits:1024', 'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_pubexp:1 -pkeyopt rsa_keygen_bits:1024',
    'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_pubexp:zz', 'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_pubexp:-3', 'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_primes:3 -pkeyopt rsa_keygen_bits:512',
    'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_primes:1', 'genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_primes:zz',
  ])('refuser : openssl %s', same);

  it.each([
    ['genrsa -3 1024', '3 (0x3)', 2], ['genrsa -primes 3 1024', '65537 (0x10001)', 3], ['genrsa -3 -F4 512', '65537 (0x10001)', 2], ['genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_pubexp:0x11 -pkeyopt rsa_keygen_bits:1024', '17 (0x11)', 2],
    ['genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_primes:3 -pkeyopt rsa_keygen_bits:1024', '65537 (0x10001)', 3], ['req -newkey rsa:1024 -pkeyopt rsa_keygen_pubexp:3 -nodes -keyout - -subj /CN=x -out /dev/null', '3 (0x3)', 2],
  ])('fabriquer : openssl %s', async (command, exponent, primes) => {
    const drawn = await oracle.simulated(command);
    expect(drawn.status).toBe(0);
    oracle.write('drawn.key', drawn.out);
    const shown = oracle.real('rsa -in drawn.key -text -check -noout').out;
    expect(shown).toContain(`publicExponent: ${exponent}`);
    expect(shown).toMatch(new RegExp(`^Private-Key: \\(\\d+ bit, ${primes} primes\\)`));
    expect(shown).toContain('RSA key ok');
  });

  it('genrsa -verbose annonce l’exposant choisi', async () => {
    const [drawn, expected] = [await oracle.simulated('genrsa -3 -verbose 512'), oracle.real('genrsa -3 -verbose 512')];
    const edges = (text: string): string[] => text.split('\n').filter((row) => !/^[.+*]*$/.test(row));
    expect(edges(drawn.err)).toEqual(edges(expected.err));
    expect(edges(drawn.err)).toContain('e is 3 (0x03)');
  });
});
