/**
 * Les fournisseurs (`-provider`, openssl.cnf, OPENSSL_CONF), les algorithmes qui n'existent que dans `legacy`,
 * et `openssl pkcs8` face à l'outil réel.
 * Chaque cas tape la même commande dans le simulateur et dans l'openssl réel de la machine (3.0.13), sur les
 * mêmes fichiers, et compare sortie, erreurs et code de retour. Le simulateur annonce 3.0.2 : là où un texte
 * a changé entre les deux versions, celui du source openssl-3.0.2 est gardé et `wording` ou la sonde le dit.
 *
 * MESURÉ : avant correctif (d47860df0), 72 des 84 cas tombent. Les 12 qui passent des deux côtés sont des TÉMOINS :
 * trois refus que l'ancien moteur formulait déjà (`dgst -md4`, `dgst -mdc2`, mot de passe faux), l'aide de `pkcs8`, ses deux
 * refus de `-iter`, et des lectures ou refus de fichier ordinaires.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { OpenSslOracle } from './_opensslOracle';

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

const wording = (text: string): string => text.replace(/version: 3\.0\.13/g, 'version: 3.0.2');

const configuration = (providers: string, ...sections: readonly string[]): string =>
  ['openssl_conf = openssl_init', '[openssl_init]', 'providers = provider_sect', '[provider_sect]', providers, ...sections, ''].join('\n');

const LEGACY = '-provider legacy -provider default';
const SHROUD = 'pkcs8 -topk8 -in rsa.key -passout pass:x';

const PREPARATION: readonly string[] = [
  'genrsa -out rsa.key 1024', 'req -x509 -key rsa.key -subj /CN=lab -days 7300 -out rsa.crt', 'pkey -in rsa.key -pubout -out rsa.pub',
  `${SHROUD} -v1 PBE-SHA1-3DES -out v1-3des.pem`, `${SHROUD} -v1 PBE-MD5-DES ${LEGACY} -out v1-md5.pem`, `${SHROUD} -v1 PBE-SHA1-RC2-40 ${LEGACY} -out v1-rc2.pem`,
  `${SHROUD} -v2prf hmacWithSHA512 -out prf.pem`, `${SHROUD} -v2prf hmacWithSHA512-256 -v2 des3 -out prf256.pem`, `${SHROUD} -scrypt -scrypt_N 1024 -out scrypt.pem`,
  `${SHROUD} -noiter -outform DER -out once.der`, `dgst -md4 -sign rsa.key ${LEGACY} -out md4.sig m.txt`,
];

describe.skipIf(!hasOpenssl)('openssl : fournisseurs chargés et pkcs8 face à un openssl réel', () => {
  let oracle: OpenSslOracle;

  beforeAll(() => {
    oracle = new OpenSslOracle();
    oracle.write('m.txt', 'Bonjour\nLe virement est valide.\n');
    oracle.write('on.cnf', configuration('default = d\nlegacy = l', '[d]\nactivate = 1', '[l]\nactivate = 1'));
    oracle.write('zero.cnf', configuration('default = d\nlegacy = l', '[d]\nactivate = 1', '[l]\nactivate = 0'));
    oracle.write('idle.cnf', configuration('default = d\nlegacy = l', '[d]\nactivate = 1', '[l]\nmodule = legacy.so'));
    oracle.write('only.cnf', configuration('legacy = l', '[l]\nactivate = 1'));
    oracle.write('absent.cnf', configuration('default = d\nlegacy = nulle_part', '[d]\nactivate = 1'));
    oracle.write('identity.cnf', configuration('default = d\nancien = l', '[d]\nactivate = 1', '[l]\nidentity = legacy\nactivate = 1'));
    oracle.prepare(PREPARATION);
  }, 60_000);

  afterAll(() => { if (oracle) rmSync(oracle.work, { recursive: true, force: true }); });

  const same = async (command: string): Promise<void> => { await oracle.sameAnswer(command, undefined, wording); };

  it.each(['on', 'zero', 'idle', 'only', 'absent', 'identity'])('les fournisseurs activés par %s.cnf', async (name) => {
    for (const command of ['list -providers', 'dgst -md4 m.txt', 'dgst -sha256 m.txt', 'enc -rc4 -K 00112233445566778899aabbccddeeff -in m.txt -a']) {
      if (name === 'only' && command.startsWith('enc')) continue;
      await oracle.sameAnswer(command, undefined, wording, { OPENSSL_CONF: `${name}.cnf` });
    }
  });

  it('activer legacy dans le fichier du système suffit à toutes les commandes', async () => {
    const [before] = [await oracle.simulated('dgst -md4 m.txt')];
    expect(before.status).toBe(1);
    await oracle.server.executeCommand("sed -i 's/^default = default_sect$/default = default_sect\\nlegacy = legacy_sect/; s/^# activate = 1$/activate = 1\\n[legacy_sect]\\nactivate = 1/' /usr/lib/ssl/openssl.cnf");
    expect(await oracle.simulated('dgst -md4 m.txt')).toEqual(oracle.real(`dgst -md4 ${LEGACY} m.txt`));
    expect((await oracle.simulated('pkcs8 -in v1-rc2.pem -passin pass:x')).status).toBe(0);
    await oracle.server.executeCommand("sed -i '/^legacy = legacy_sect$/d; s/^activate = 1$/# activate = 1/' /usr/lib/ssl/openssl.cnf");
    expect((await oracle.simulated('dgst -md4 m.txt')).status).toBe(1);
  });

  it.each([
    `dgst -md4 ${LEGACY} m.txt`, 'dgst -md4 -provider legacy m.txt', 'dgst -md4 m.txt', 'dgst -md4 -provider base m.txt', 'dgst -sha256 -provider legacy m.txt', 'dgst -md5 -provider base m.txt',
    `dgst -ripemd160 ${LEGACY} m.txt`, `dgst -whirlpool ${LEGACY} m.txt`, 'dgst -mdc2 m.txt', `dgst -whirlpool -sign rsa.key ${LEGACY} m.txt`, `dgst -md4 -verify rsa.pub -signature md4.sig ${LEGACY} m.txt`,
    'enc -aes-128-cbc -k x -provider legacy -in m.txt', `enc -rc4 -K 00 ${LEGACY} -in m.txt -a`, 'mac -digest MD4 -macopt hexkey:00 -in m.txt HMAC', `mac -digest MD4 -macopt hexkey:00 -in m.txt ${LEGACY} HMAC`,
    `x509 -in rsa.crt -noout -fingerprint -md4 ${LEGACY}`, 'x509 -in rsa.crt -noout -fingerprint -md4',
  ])('fournisseur : openssl %s', same);

  it.each([
    'pkcs8 -help', `${SHROUD} -v1 PBE-MD5-DES`, `${SHROUD} -v1 PBE-SHA1-RC2-40`, `${SHROUD} -v1 PBE-SHA1-RC4-128`, `${SHROUD} -v1 PBE-SHA1-DES`, `${SHROUD} -v1 zorg`, `${SHROUD} -v1 sha1`,
    `${SHROUD} -v1 PBE-SHA1-3DES -v2 aes128`, `${SHROUD} -v2prf sha1`, `${SHROUD} -v2prf zorg`, `${SHROUD} -iter 0`, `${SHROUD} -iter zz`, `${SHROUD} -scrypt_N zz`, `${SHROUD} -scrypt -scrypt_p 0`,
    `${SHROUD} -scrypt -scrypt_N 1000`, `${SHROUD} -scrypt -scrypt_N 1`, `${SHROUD} -scrypt -scrypt_N 1048576`, `${SHROUD} -scrypt -scrypt_N 2 -scrypt_r 40000 -scrypt_p 40000`, `${SHROUD} -v2 zorg`,
    `${SHROUD} -v2 aes-128-gcm`, `${SHROUD} -v2 aes-256-xts`, `${SHROUD} -v2 rc4`, `${SHROUD} -v2 bf`, `${SHROUD} -v2 aes-128-ctr`, 'pkcs8 -topk8 -scrypt -in rsa.key',
    'pkcs8 -in v1-3des.pem -passin pass:x', 'pkcs8 -in v1-3des.pem -passin pass:faux', 'pkcs8 -in v1-md5.pem -passin pass:x', `pkcs8 -in v1-md5.pem -passin pass:x ${LEGACY}`, `pkcs8 -in v1-md5.pem -passin pass:faux ${LEGACY}`,
    'pkcs8 -in v1-rc2.pem -passin pass:x', `pkcs8 -in v1-rc2.pem -passin pass:x -traditional ${LEGACY}`, 'pkcs8 -in prf.pem -passin pass:x', 'pkcs8 -in prf256.pem -passin pass:x', 'pkcs8 -in scrypt.pem -passin pass:x',
    'pkcs8 -inform DER -in once.der -passin pass:x', 'pkcs8 -in rsa.key -passin pass:x', 'pkcs8 -in nofile -passin pass:x', 'pkcs8 -topk8 -nocrypt -in rsa.key -out /nodir/x', 'pkey -in scrypt.pem -passin pass:x', 'pkey -in v1-3des.pem -passin pass:x',
    'pkey -in v1-md5.pem -passin pass:x', `pkey -in v1-md5.pem -passin pass:x ${LEGACY}`,
  ])('openssl %s', same);

  const structure = (name: string): readonly string[] => oracle.real(`asn1parse -in ${name}`).out.split('\n')
    .map((line) => line.replace(/\[HEX DUMP\]:.*/, ''));

  it.each([
    '-v1 PBE-SHA1-3DES', '-v1 PBE-SHA1-2DES -iter 10', `-v1 PBE-MD5-DES ${LEGACY}`, `-v1 PBE-SHA1-RC4-128 ${LEGACY}`, '-v2prf hmacWithSHA512', '-v2prf hmacWithSHA1 -v2 des3', '-v2prf HMAC-SHA1', '-v2prf hmacWithMD5',
    '-v2prf hmacWithSHA512-224', '-iter 5000', '-noiter', '-scrypt', '-scrypt_N 1024', '-scrypt -scrypt_r 4 -scrypt_p 2 -v2 aes128', '-v1 PBE-SHA1-3DES -scrypt', '-v2 camellia256', '',
  ])('une clé chiffrée par le simulateur a la structure d’openssl et s’ouvre avec lui : %s', async (options) => {
    const command = `${SHROUD} ${options} -out sealed.pem`;
    expect(oracle.real(command).status).toBe(0);
    expect(await oracle.simulated(command)).toEqual({ out: '', err: '', status: 0 });
    const own = oracle.export('sealed.pem');
    expect(structure(own)).toEqual(structure('sealed.pem'));
    const opened = oracle.real(`pkcs8 -in ${own} -passin pass:x ${LEGACY}`);
    expect(opened).toEqual({ out: oracle.text('rsa.key'), err: '', status: 0 });
    expect(await oracle.simulated(`pkcs8 -in sealed.pem -passin pass:x ${LEGACY}`)).toEqual(opened);
  });
});
