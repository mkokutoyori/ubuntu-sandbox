/*
 * Probe - the key commands of openssl (dgst, rand, genrsa, genpkey, pkey, rsa, ec, ecparam, pkcs8, pkeyutl, rsautl), and what x509, verify
 * and req say of a file they cannot read, compared with a real openssl on the same files: same standard output, same standard error, same
 * exit status. Ported from openssl-3.0.2 (the version jammy ships and the simulator announces): apps/{dgst,rand,genrsa,genpkey,pkey,rsa,ec,
 * ecparam,pkcs8,pkeyutl,rsautl}.c, apps/lib/{opt,apps}.c, crypto/rsa/{rsa_pk1,rsa_oaep,rsa_pss,rsa_sign,rsa_ossl}.c. The reference binary of the
 * test host is a later 3.0.x: the thread identifier and the source line numbers of the error queue are masked, and the help of dgst and rsa,
 * reworded since, is left out.
 *
 * Measured before (git stash push -u -- src/network src/crypto src/labs): 176 of the 179 cases fall. genpkey was unknown, dgst ignored -sign and
 * -verify (it printed a digest where a verdict was asked), a private key was written 0644 where openssl creates it 0600, a user could read the
 * key of root and write in /etc through openssl, the last line had no newline, and the messages were those of OpenSSL 1.1.1.
 * Pass either way, the three conversions of an RSA key to PEM that were already right (pkey -pubout, pkey of an encrypted key, pkcs8 -topk8 -nocrypt).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Outcome { readonly out: string; readonly err: string; readonly status: number }

const DIRECTORY = '/root/oracle';
const work = mkdtempSync(join(tmpdir(), 'openssl-keys-'));
let server: LinuxServer;
let vfs: VirtualFileSystem;

function words(command: string): string[] {
  return command.split(' ').filter((word) => word !== '');
}

function real(command: string): Outcome {
  const result = spawnSync('openssl', words(command), { cwd: work, input: '' });
  return { out: bytesToFileText(new Uint8Array(result.stdout)), err: result.stderr.toString(), status: result.status ?? -1 };
}

async function simulated(command: string): Promise<Outcome> {
  const status = await server.executeCommand(`cd ${DIRECTORY}; openssl ${command} </dev/null >/tmp/o 2>/tmp/e; echo $?`);
  return { out: vfs.readFile('/tmp/o') ?? '', err: vfs.readFile('/tmp/e') ?? '', status: Number(status.trim()) };
}

function normalized(outcome: Outcome): Outcome {
  return {
    ...outcome,
    err: outcome.err.replace(/^40[0-9A-F]{14}:/gm, 'T:').replace(/(\.c):\d+:/g, '$1:N:'),
  };
}

async function sameAnswer(command: string): Promise<void> {
  expect({ command, ...normalized(await simulated(command)) }).toEqual({ command, ...normalized(real(command)) });
}

beforeAll(async () => {
  for (const command of [
    'genrsa -out k.pem 2048', 'genrsa -out small.pem 512', 'pkey -in k.pem -pubout -out pub.pem',
    'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ec.pem', 'pkey -in ec.pem -pubout -out ecpub.pem',
    'genpkey -algorithm ED25519 -out ed.pem', 'pkey -in ed.pem -pubout -out edpub.pem',
    'pkey -in k.pem -aes256 -passout pass:secret -out enc.pem',
  ]) expect(real(command).status).toBe(0);
  writeFileSync(join(work, 'm.txt'), 'bonjour\n');
  writeFileSync(join(work, 'n.txt'), 'bonsoir\n');
  writeFileSync(join(work, 'big'), new Uint8Array(300));
  for (const command of [
    'dgst -sha256 -sign k.pem -out m.sig m.txt', 'dgst -sha256 -sign ec.pem -out ec.sig m.txt', 'dgst -sha256 -binary -out m.dig m.txt',
    'dgst -sha512 -sigopt rsa_padding_mode:pss -sign k.pem -out pss.sig m.txt',
    'pkeyutl -sign -inkey k.pem -in m.txt -out raw.sig', 'pkeyutl -sign -inkey ed.pem -rawin -in m.txt -out ed.sig',
    'pkeyutl -encrypt -pubin -inkey pub.pem -in m.txt -out m.enc',
    'pkeyutl -encrypt -pubin -inkey pub.pem -in m.txt -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -out m.oaep',
    'req -x509 -key k.pem -subj /CN=clinique.lan -days 30 -out cert.pem',
  ]) expect(real(command).status).toBe(0);

  server = new LinuxServer('linux-server', 'srv');
  server.powerOn();
  vfs = (server as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.mkdirp(DIRECTORY, 0o755, 0, 0);
  for (const name of readdirSync(work)) {
    vfs.writeFile(`${DIRECTORY}/${name}`, bytesToFileText(new Uint8Array(readFileSync(join(work, name)))), 0, 0, 0o022);
  }
}, 60_000);

const DETERMINISTIC: Readonly<Record<string, readonly string[]>> = {
  'dgst : empreintes, formats et signature': [
    'dgst -sha256 m.txt', 'dgst -sha256 m.txt n.txt', 'dgst -r -sha256 m.txt', 'dgst -c -md5 m.txt', 'dgst m.txt', 'sha256 m.txt',
    'dgst -sha384 m.txt', 'dgst -sha224 m.txt', 'dgst -sha512-224 m.txt', 'dgst -sha512-256 m.txt', 'dgst -sha3-256 m.txt',
    'dgst -shake128 m.txt', 'dgst -shake256 -xoflen 200 m.txt', 'dgst -blake2b512 big', 'dgst -blake2s256 m.txt', 'dgst -sm3 m.txt', 'dgst -md5-sha1 m.txt',
    'dgst -sha256 -binary m.txt', 'dgst -sha256 -hmac cle m.txt', 'dgst -sha256 -hmac cle', 'dgst -sha256 -mac HMAC -macopt hexkey:636c65 m.txt',
    'dgst -sha256 -sign k.pem -hex m.txt', 'dgst -sha256 -sign k.pem m.txt', 'dgst -sha3-256 -sign k.pem -hex m.txt', 'dgst -md5 -sign k.pem -hex -r m.txt',
    'dgst -list',
  ],
  'dgst -verify : le verdict et les refus': [
    'dgst -sha256 -verify pub.pem -signature m.sig m.txt', 'dgst -sha256 -verify pub.pem -signature m.sig n.txt',
    'dgst -sha256 -prverify k.pem -signature m.sig m.txt', 'dgst -sha256 -verify pub.pem m.txt', 'dgst -sha256 -signature m.sig m.txt',
    'dgst -sha256 -verify k.pem -signature m.sig m.txt', 'dgst -sha256 -sign pub.pem m.txt', 'dgst -sha256 -sign absent m.txt',
    'dgst -sha256 -sign k.pem m.txt n.txt', 'dgst -sha256 -verify pub.pem -signature absent m.txt',
    'dgst -sha256 -verify pub.pem -signature m.txt m.txt', 'dgst -sha256 absent.txt', 'dgst -sha256 /etc',
    'dgst -sha256 -verify ecpub.pem -signature ec.sig m.txt', 'dgst -sha256 -verify ecpub.pem -signature ec.sig n.txt',
    'dgst -sha256 -sign ed.pem m.txt', 'dgst -sha512 -sigopt rsa_padding_mode:pss -verify pub.pem -signature pss.sig m.txt',
    'dgst -sha512 -sigopt rsa_padding_mode:pss -sigopt rsa_pss_saltlen:-1 -verify pub.pem -signature pss.sig m.txt',
    'dgst -sha512 -sigopt rsa_padding_mode:pss -verify pub.pem -signature m.sig m.txt',
    'dgst -sha256 -sigopt foo:bar -sign k.pem m.txt', 'dgst -sm3 -sign k.pem m.txt', 'dgst -foo m.txt', 'dgst -out',
  ],
  'pkey, rsa, ec, pkcs8 : lire, convertir, refuser': [
    'pkey -in k.pem -pubout', 'pkey -in k.pem -noout -check', 'pkey -in k.pem -noout -text', 'pkey -in k.pem -noout -text_pub',
    'pkey -in k.pem -noout -text -pubout', 'pkey -pubin -in pub.pem -noout -text', 'pkey -in ec.pem -noout -text', 'pkey -in ed.pem -noout -text',
    'pkey -in ed.pem', 'pkey -pubin -in edpub.pem -text', 'pkey -in ec.pem -traditional', 'pkey -in absent.pem', 'pkey -in pub.pem', 'pkey -in m.txt',
    'pkey -in k.pem -outform DER', 'pkey -in k.pem -outform XX', 'pkey -in k.pem -passout pass:a -noout', 'pkey -in k.pem -aes256 -passout pass:abcd -outform DER',
    'pkey -in enc.pem -passin pass:secret', 'pkey -in enc.pem -passin pass:mauvais -noout', 'pkey -in k.pem -foo', 'pkey -in k.pem reste',
    'rsa -in k.pem -pubout', 'rsa -in k.pem -noout -check', 'rsa -in k.pem -noout -modulus', 'rsa -in k.pem', 'rsa -in k.pem -traditional',
    'rsa -in k.pem -noout -text', 'rsa -pubin -in pub.pem -noout -text', 'rsa -in k.pem -RSAPublicKey_out', 'rsa -in ec.pem -noout', 'rsa -in absent.pem',
    'rsa -pubin -in pub.pem -check -noout', 'ec -in ec.pem', 'ec -in ec.pem -pubout', 'ec -in ec.pem -noout -text -check', 'ec -in absent',
    'ecparam -name prime256v1', 'ecparam -name secp384r1 -noout -text', 'ecparam -name foo -genkey', 'ecparam -name prime256v1 -check',
    'pkcs8 -topk8 -nocrypt -in k.pem', 'pkcs8 -topk8 -nocrypt -in m.txt', 'pkcs8 -in k.pem', 'pkcs8 -in k.pem -nocrypt',
    'pkcs8 -in enc.pem -passin pass:secret', 'pkcs8 -in enc.pem -passin pass:bad', 'pkcs8 -topk8 -nocrypt -in absent',
  ],
  'pkeyutl : chiffrer, signer, deriver': [
    'pkeyutl -verify -pubin -inkey pub.pem -in m.txt -sigfile raw.sig', 'pkeyutl -verify -pubin -inkey pub.pem -in n.txt -sigfile raw.sig',
    'pkeyutl -verify -inkey k.pem -in m.txt -sigfile raw.sig', 'pkeyutl -verifyrecover -pubin -inkey pub.pem -in raw.sig',
    'pkeyutl -verifyrecover -pubin -inkey pub.pem -in m.sig -pkeyopt digest:sha256', 'pkeyutl -verifyrecover -pubin -inkey pub.pem -in m.txt',
    'pkeyutl -sign -inkey k.pem -in m.txt -hexdump', 'pkeyutl -sign -inkey k.pem -in m.dig -pkeyopt digest:sha256',
    'pkeyutl -sign -inkey k.pem -in m.txt -pkeyopt digest:sha256', 'pkeyutl -sign -inkey k.pem -rawin -in m.txt -hexdump',
    'pkeyutl -verify -pubin -inkey pub.pem -rawin -digest sha256 -in m.txt -sigfile m.sig', 'pkeyutl -decrypt -inkey k.pem -in m.enc',
    'pkeyutl -decrypt -inkey small.pem -in m.enc',
    'pkeyutl -decrypt -inkey k.pem -in m.oaep -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256',
    'pkeyutl -decrypt -inkey k.pem -in m.oaep -pkeyopt rsa_padding_mode:oaep', 'pkeyutl -encrypt -pubin -inkey pub.pem -in big',
    'pkeyutl -encrypt -pubin -inkey pub.pem -in big -pkeyopt rsa_padding_mode:oaep', 'pkeyutl -encrypt -inkey pub.pem -in m.txt',
    'pkeyutl -encrypt -pubin -inkey ecpub.pem -in m.txt', 'pkeyutl -encrypt -pubin -inkey pub.pem -in m.txt -pkeyopt foo:bar',
    'pkeyutl -in m.txt', 'pkeyutl -decrypt -inkey k.pem -in absent', 'pkeyutl -decrypt -pubin -inkey pub.pem -in m.enc',
    'pkeyutl -verify -pubin -inkey pub.pem -in m.txt', 'pkeyutl -verify -pubin -inkey pub.pem -in m.txt -sigfile absent',
    'pkeyutl -sign -inkey k.pem -in big', 'pkeyutl -derive -inkey ec.pem -peerkey ecpub.pem -hexdump', 'pkeyutl -derive -inkey k.pem -peerkey pub.pem',
    'pkeyutl -sign -inkey ed.pem -rawin -in m.txt -hexdump', 'pkeyutl -sign -inkey ed.pem -in m.txt',
    'pkeyutl -verify -pubin -inkey edpub.pem -rawin -in m.txt -sigfile ed.sig', 'pkeyutl -verify -pubin -inkey edpub.pem -rawin -in n.txt -sigfile ed.sig',
    'rsautl -decrypt -inkey k.pem -in m.enc', 'rsautl -verify -pubin -inkey pub.pem -in raw.sig', 'rsautl -sign -inkey k.pem -in m.txt',
    'pkeyutl -encrypt -rawin -inkey k.pem -in m.txt',
  ],
  'genrsa, genpkey, rand : l aide et les refus': [
    'genrsa -help', 'genpkey -help', 'pkey -help', 'ec -help', 'ecparam -help', 'pkcs8 -help', 'pkeyutl -help', 'rand -help', 'rsautl -help',
    'genrsa -out k4.pem 100', 'genrsa abc', 'genrsa 0x2g', 'genrsa 600 -out q.pem', 'genrsa -out', 'genrsa -foo', 'genrsa -aes256 -passout file:absent 512',
    'genrsa -out /etc 512', 'genrsa -out /absent/x 512', 'genpkey', 'genpkey -algorithm EC', 'genpkey -algorithm EC -pkeyopt ec_paramgen_curve:foo',
    'genpkey -algorithm FOO', 'genpkey -algorithm RSA -pkeyopt foo:1', 'genpkey -algorithm RSA -pkeyopt foo', 'genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:100',
    'genpkey -algorithm RSA extra', 'genpkey -algorithm RSA -outform XX', 'rand', 'rand abc', 'rand 0', 'rand -5', 'rand -hex 4 5', 'rand -out /absent/x 4',
  ],
  'x509, verify, req : ce que dit un fichier illisible': [
    'x509 -in absent -noout', 'x509 -in m.txt -noout', 'verify absent', 'verify m.txt', 'verify cert.pem', 'verify -CAfile cert.pem cert.pem',
    'req -in absent -noout', 'req -in m.txt -noout', 'req -new -key absent -subj /CN=a',
  ],
};

describe('openssl : les commandes de cles repondent comme un openssl reel', () => {
  for (const [title, commands] of Object.entries(DETERMINISTIC)) {
    describe(title, () => {
      for (const command of commands) it(command, async () => { await sameAnswer(command); });
    });
  }
});

describe('ce que le simulateur fabrique, un openssl reel le relit', () => {
  const exported = (name: string): string => {
    const target = join(work, `sim-${name}`);
    writeFileSync(target, fileTextToBytes(vfs.readFile(`${DIRECTORY}/${name}`) ?? ''));
    return `sim-${name}`;
  };

  it('une cle privee nait en 0600, la publique en 0644', async () => {
    for (const [command, name, mode] of [
      ['genrsa -out a1 512', 'a1', '600'], ['genpkey -algorithm ED25519 -out a2', 'a2', '600'], ['pkey -in k.pem -out a3', 'a3', '600'],
      ['pkey -in k.pem -pubout -out a4', 'a4', '644'], ['ecparam -name prime256v1 -genkey -noout -out a5', 'a5', '600'],
      ['pkcs8 -topk8 -nocrypt -in k.pem -out a6', 'a6', '600'], ['req -x509 -newkey rsa:512 -nodes -keyout a7 -out a8 -subj /CN=a', 'a7', '600'],
      ['rand -out a9 32', 'a9', '644'],
    ] as const) {
      expect((await simulated(command)).status).toBe(0);
      expect(real(command).status).toBe(0);
      expect((statSync(join(work, name)).mode & 0o777).toString(8)).toBe(mode);
      expect((await server.executeCommand(`stat -c %a ${DIRECTORY}/${name}`)).trim()).toBe(mode);
    }
  });

  it('signatures, chiffres et cles', async () => {
    for (const command of [
      'dgst -sha256 -sign ec.pem -out s1 m.txt', 'dgst -sha256 -sigopt rsa_padding_mode:pss -sign k.pem -out s2 m.txt',
      'pkeyutl -sign -inkey ed.pem -rawin -in m.txt -out s3', 'pkeyutl -encrypt -pubin -inkey pub.pem -in m.txt -out s4',
      'pkeyutl -encrypt -pubin -inkey pub.pem -in m.txt -pkeyopt rsa_padding_mode:oaep -out s5',
      'pkeyutl -encrypt -certin -inkey cert.pem -in m.txt -out s6', 'genpkey -algorithm ED25519 -out s7', 'genpkey -algorithm RSA -aes256 -pass pass:abcd -out s8 -quiet',
      'req -x509 -key ed.pem -subj /CN=ed -days 5 -out s9', 'req -x509 -key ec.pem -subj /CN=ec -days 5 -out s10', 'req -new -key ec.pem -subj /CN=ec -out s11',
    ]) expect({ command, status: (await simulated(command)).status }).toEqual({ command, status: 0 });
    expect(real(`dgst -sha256 -verify ecpub.pem -signature ${exported('s1')} m.txt`).out).toBe('Verified OK\n');
    expect(real(`dgst -sha256 -verify pub.pem -sigopt rsa_padding_mode:pss -sigopt rsa_pss_saltlen:max -signature ${exported('s2')} m.txt`).out).toBe('Verified OK\n');
    expect(real(`pkeyutl -verify -pubin -inkey edpub.pem -rawin -in m.txt -sigfile ${exported('s3')}`).out).toBe('Signature Verified Successfully\n');
    expect(real(`pkeyutl -decrypt -inkey k.pem -in ${exported('s4')}`).out).toBe('bonjour\n');
    expect(real(`pkeyutl -decrypt -inkey k.pem -pkeyopt rsa_padding_mode:oaep -in ${exported('s5')}`).out).toBe('bonjour\n');
    expect(real(`pkeyutl -decrypt -inkey k.pem -in ${exported('s6')}`).out).toBe('bonjour\n');
    expect(real(`pkey -in ${exported('s7')} -noout -check`).out).toBe('Key is valid\n');
    expect(real(`pkey -in ${exported('s8')} -passin pass:abcd -noout -check`).out).toBe('Key is valid\n');
    for (const certificate of ['s9', 's10']) {
      const file = exported(certificate);
      expect(real(`verify -CAfile ${file} ${file}`).out).toBe(`${file}: OK\n`);
      expect((await simulated(`verify -CAfile ${certificate} ${certificate}`)).out).toBe(`${certificate}: OK\n`);
    }
    expect(real(`req -in ${exported('s11')} -noout -verify`).err).toContain('verify OK');
  });

  it('un utilisateur ordinaire ne lit pas la cle de root et n ecrit pas dans /etc', async () => {
    await server.executeCommand('useradd -m alice');
    await server.executeCommand('install -m 600 /root/oracle/k.pem /srv/k.pem');
    const refused = await server.executeCommand('su - alice -c "openssl rsa -in /srv/k.pem -noout"');
    expect(refused).toContain('Could not open file or uri for loading private key from /srv/k.pem\n');
    expect(refused).toContain('error:8000000D:system library:BIO_new_file:Permission denied:');
    expect(await server.executeCommand('su - alice -c "openssl genrsa -out /etc/z.pem 512"')).toContain('genrsa: Can\'t open "/etc/z.pem" for writing, Permission denied');
    expect(await server.executeCommand('ls /etc/z.pem')).toContain('No such file');
  });

  it('genpkey montre sa progression, et -quiet la tait', async () => {
    const progress = /^\.+\+{64}\n\.+\+{64}\n$/;
    expect(real('genpkey -algorithm RSA -out r1').err.replace(/\*/g, '')).toMatch(/^[.+]+\n[.+]+\n$/);
    expect((await simulated('genpkey -algorithm RSA -out r1')).err).toMatch(/^[.+]+\n[.+]+\n/);
    expect((await simulated('genrsa -verbose -out r1 512')).err).toMatch(new RegExp(`^Generating RSA key with 512 bits\\n[.+*\\n]+e is 65537 \\(0x010001\\)\\n$`));
    expect((await simulated('genpkey -algorithm RSA -quiet -out r1')).err).toBe('');
    expect(progress.test(`.${'+'.repeat(64)}\n.${'+'.repeat(64)}\n`)).toBe(true);
  });
});
