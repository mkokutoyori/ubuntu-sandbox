/*
 * Probe - openssl x509, verify and req, compared with a real openssl on the same files: same standard output, same standard error, same exit
 * status. Ported from openssl-3.0.2 (the version jammy ships and the simulator announces): apps/{x509,verify,req}.c, apps/lib/{opt,apps}.c,
 * crypto/x509/{t_x509,v3_prn,v3_purp,v3_akid,x509_cmp,x509_txt,by_file}.c. The reference binary of the test host is a later 3.0.x: the thread
 * identifier, the source line numbers of the error queue, the "req warning:" prefix (still "req:" in 3.0.2) and a missing last newline are masked; two texts reworded since are left out ("unsupported certificate
 * purpose", now "unsuitable", and the extra "Unable to load CA certificate" line after a missing -CA file).
 *
 * Measured before (git stash push -u -- src/network): 74 of the 108 cases fall. x509 ignored most of its options (-ext, -purpose, -hash,
 * -checkhost, -fingerprint with a digest, -nameopt), a failure of verify was announced without its depth, an unreadable CA file was "not found",
 * a CSR's subjectAltName was copied into the certificate (openssl does not without -copy_extensions) and an anchor's own dates were not checked.
 * Pass either way, what was already right: the plain views of a certificate and of a CSR (-subject, -issuer, -dates, -modulus, -checkend, PEM
 * and DER output, req -text) and the ordinary verdicts of verify (OK, unknown issuer, self-signed).
 * The 58 cases that make a request or a certificate came with the port of req.c: 57 of them fall before it (-newkey ec made an RSA key, a key with
 * no -keyout was thrown away, -config and the prompts read from a pipe were refused, -CAcreateserial wrote no file, a wrong extension had
 * no error queue). Passes either way: req -subj /CN=x -noout -subject on an EC key.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesToFileText } from '@/crypto/encoding';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Outcome { readonly out: string; readonly err: string; readonly status: number }

const DIRECTORY = '/root/oracle';
const work = mkdtempSync(join(tmpdir(), 'openssl-certificates-'));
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
  const status = await server.executeCommand(`cd ${DIRECTORY}; openssl ${words(command).map((word) => `'${word}'`).join(' ')} </dev/null >/tmp/o 2>/tmp/e; echo $?`);
  return { out: vfs.readFile('/tmp/o') ?? '', err: vfs.readFile('/tmp/e') ?? '', status: Number(status.trim()) };
}

function normalized(outcome: Outcome): Outcome {
  return {
    ...outcome,
    err: outcome.err.replace(/^40[0-9A-F]{14}:/gm, 'T:').replace(/(\.c):\d+:/g, '$1:N:').replace(/^req warning: /gm, 'req: ').trimEnd(),
  };
}

async function sameAnswer(command: string): Promise<void> {
  expect({ command, ...normalized(await simulated(command)) }).toEqual({ command, ...normalized(real(command)) });
}


const EXTENSION_TEXTS = [
  'foo=bar', 'basicConstraints=CA:maybe', 'basicConstraints=CA:TRUE,pathlen:x', 'basicConstraints=XX:1', 'basicConstraints=', 'keyUsage=foo', 'keyUsage=,,',
  'extendedKeyUsage=foo', 'subjectAltName=foo', 'subjectAltName=XX:foo', 'subjectAltName=IP:foo', 'subjectAltName=@none', 'authorityInfoAccess=OCSP',
  'authorityInfoAccess=foo;URI:http://x', 'subjectKeyIdentifier=foo', 'subjectKeyIdentifier=', 'authorityKeyIdentifier=foo', 'crlDistributionPoints=foo',
  'subjectAltName=DNS:', 'foo', 'keyUsage=critical,digitalSignature', 'subjectAltName=DNS:a,IP:1.2.3.4,email:x@y.z,URI:http://u', 'subjectKeyIdentifier=hash',
];

beforeAll(async () => {
  writeFileSync(join(work, 'bad.srl'), 'zz\n');
  writeFileSync(join(work, 'nine.srl'), '09\n');
  writeFileSync(join(work, 'bad.ext'), 'extendedKeyUsage=foo\n');
  writeFileSync(join(work, 'web.cnf'), '[req]\ndistinguished_name = dn\nprompt = no\nreq_extensions = ext\nx509_extensions = ext\n[dn]\nC=FR\nCN = web # le site\n0.OU=A\n[ext]\nsubjectAltName=@alt\nkeyUsage = critical, digitalSignature\n[alt]\nDNS.1=a\nDNS.2 = b\nIP.1=1.2.3.4\n');
  writeFileSync(join(work, 'san.ext'), 'subjectAltName = DNS:srv-tilleuls, DNS:www.clinique.lan, IP:192.168.20.10\nkeyUsage = critical, digitalSignature, keyEncipherment\nextendedKeyUsage = serverAuth\nbasicConstraints = CA:FALSE\nsubjectKeyIdentifier = hash\nauthorityKeyIdentifier = keyid,issuer\n');
  writeFileSync(join(work, 'm.txt'), 'bonjour\n');
  for (const [command] of [
    ['genrsa -out ca.key 2048'], ['genrsa -out srv.key 2048'], ['genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ec.key'],
  ]) expect(real(command).status).toBe(0);
  const run = (...args: string[]) => { const r = spawnSync('openssl', args, { cwd: work, input: '' }); expect({ args, e: r.status ? r.stderr.toString() : '' }).toEqual({ args, e: '' }); };
  run('req', '-x509', '-key', 'ca.key', '-subj', '/C=FR/O=Clinique des Tilleuls/CN=Autorite des Tilleuls', '-days', '3650', '-out', 'ca.crt');
  run('req', '-new', '-key', 'srv.key', '-subj', '/C=FR/O=Clinique des Tilleuls/CN=srv-tilleuls', '-out', 'srv.csr');
  run('req', '-new', '-key', 'srv.key', '-subj', '/CN=srv-tilleuls', '-addext', 'subjectAltName=DNS:srv-tilleuls', '-out', 'san.csr');
  run('x509', '-req', '-in', 'srv.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-set_serial', '4660', '-days', '365', '-extfile', 'san.ext', '-out', 'srv.crt');
  run('req', '-x509', '-key', 'ec.key', '-subj', '/CN=ec', '-days', '30', '-out', 'ec.crt');
  writeFileSync(join(work, 'chain.pem'), readFileSync(join(work, 'srv.crt'), 'utf8') + readFileSync(join(work, 'ca.crt'), 'utf8'));
  server = new LinuxServer('linux-server', 'srv'); server.powerOn();
  vfs = (server as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.mkdirp(DIRECTORY, 0o755, 0, 0);
  for (const name of readdirSync(work)) vfs.writeFile(`${DIRECTORY}/${name}`, bytesToFileText(new Uint8Array(readFileSync(join(work, name)))), 0, 0, 0o022);
}, 60000);
const COMMANDS: readonly string[] = [
 'verify -CRLfile absent srv.crt','verify -CRLfile m.txt srv.crt','verify -trusted absent srv.crt','rsa -in ca.crt','x509 -in m.txt -foo','req -in srv.csr -noout -subject -foo','req -new -key srv.key -subj /CN=x -foo',
 'verify -CAfile srv.crt srv.crt','verify -partial_chain -CAfile srv.crt srv.crt','verify -attime 1 -CAfile ca.crt srv.crt','verify -untrusted ca.crt srv.crt','verify -untrusted ca.crt -show_chain ca.crt','verify -CAfile srv.key srv.crt','verify -CAfile m.txt srv.crt','verify -untrusted absent srv.crt','verify -untrusted m.txt srv.crt','verify -trusted ca.crt srv.crt','verify -trusted ca.crt -CAfile ca.crt srv.crt','verify -purpose foo srv.crt','verify -CAfile ca.crt -verify_ip 192.168.20.10 srv.crt','verify -CAfile ca.crt -verify_ip 10.0.0.1 srv.crt','verify -CAfile ca.crt -verify_depth 0 srv.crt','verify -CAfile ca.crt -crl_check srv.crt','verify -CAfile ca.crt absent srv.crt','verify -CAfile ca.crt chain.pem','verify -no_check_time -CAfile ca.crt srv.crt','verify -CApath absent srv.crt',
 'x509 -in ca.crt -noout -purpose','x509 -in ec.crt -noout -purpose','x509 -in srv.crt -noout -fingerprint -md5','x509 -in ec.crt -noout -modulus','x509 -in srv.crt -noout -subject_hash_old -issuer_hash_old','x509 -in srv.crt -noout -email -ocsp_uri -alias','x509 -in srv.crt -noout -next_serial','x509 -in srv.crt -noout -ext keyUsage,foo','x509 -in srv.crt -noout -ext foo','x509 -in srv.crt -noout -subject -nameopt compat','x509 -in srv.crt -noout -subject -nameopt oneline','x509 -in srv.crt -noout -text -nameopt RFC2253','x509 -in srv.crt -noout -checkhost www.clinique.lan','x509 -in srv.crt -noout -checkip 10.0.0.1','x509 -in ec.crt -noout -checkhost ec','x509 -req -in m.txt -CA ca.crt -CAkey ca.key','x509 -req -in srv.csr -CA ca.crt -CAkey absent','x509 -req -in srv.csr -CA ca.crt','x509 -req -in srv.csr -signkey ca.key -CA ca.crt','x509 -in srv.crt reste','req -foo','req -in srv.csr reste',
 'x509 -in srv.crt -noout -subject','x509 -in srv.crt -noout -issuer','x509 -in srv.crt -noout -subject -issuer -dates','x509 -in srv.crt -noout -dates -issuer -serial','x509 -in srv.crt -noout -text','x509 -in ca.crt -noout -text','x509 -in ec.crt -noout -text',
 'x509 -in srv.crt','x509 -in srv.crt -text','x509 -in srv.crt -noout -pubkey','x509 -in srv.crt -noout -fingerprint','x509 -in srv.crt -noout -fingerprint -sha256','x509 -in srv.crt -noout -modulus','x509 -in srv.crt -noout -serial -enddate','x509 -in srv.crt -noout -checkend 0','x509 -in srv.crt -noout -checkend 99999999','x509 -in srv.crt -noout -ext subjectAltName','x509 -in srv.crt -noout -ext subjectAltName,keyUsage','x509 -in srv.crt -noout -purpose','x509 -in srv.crt -noout -hash','x509 -in srv.crt -noout -subject_hash','x509 -in srv.crt -noout -issuer_hash','x509 -in srv.crt -noout -checkhost srv-tilleuls','x509 -in srv.crt -noout -checkhost autre','x509 -in srv.crt -noout -checkip 192.168.20.10','x509 -in srv.crt -outform DER','x509 -in srv.crt -foo','x509 -help','x509 -in srv.key','x509 -in srv.crt -noout -subject -nameopt RFC2253','x509 -in srv.crt -noout -subject -nameopt multiline',
 'req -in srv.csr -noout -subject','req -in srv.csr -noout -text','req -in san.csr -noout -text','req -in srv.csr -noout -verify','req -in srv.csr -verify','req -in srv.csr -text','req -in srv.csr -noout -pubkey','req -in srv.csr -noout -modulus','req -help',
 'verify -CAfile ca.crt srv.crt','verify srv.crt','verify ca.crt','verify -CAfile ca.crt ca.crt srv.crt','verify -CAfile ca.crt ec.crt','verify -CAfile absent srv.crt','verify -CAfile ca.crt -verify_hostname srv-tilleuls srv.crt','verify -CAfile ca.crt -verify_hostname autre srv.crt','verify -verbose -CAfile ca.crt srv.crt','verify -show_chain -CAfile ca.crt srv.crt','verify -CAfile ca.crt -purpose sslserver srv.crt','verify -CAfile ca.crt -purpose any srv.crt','verify -help',
 'x509 -req -in srv.csr','x509 -req -in absent -CA ca.crt -CAkey ca.key','x509 -req -in srv.csr -CA ca.crt -CAkey srv.key -set_serial 1','x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -extfile absent -set_serial 1',
 'req -new -key srv.key -subj /CN=x -noout -text','req -new -key ec.key -subj /CN=x -noout -subject','req -newkey ec -nodes -subj /CN=x','req -newkey rsa:300 -nodes -subj /CN=x','req -newkey foo -nodes -subj /CN=x','req -newkey rsa:abc -nodes -subj /CN=x',
 'req -new -key srv.key -subj CN=x','req -new -key srv.key -subj /XX=y/CN=x -noout -subject','req -new -key srv.key -subj /CN=/O=b -noout -subject','req -new -key srv.key -subj / -noout -subject','req -new -key srv.key -subj /CN -noout','req -new -key srv.key -subj /CN=a\\/b/O=c -noout -subject','req -new -key srv.key -subj /CN=x -days 3 -noout',
 'req -new -key absent -subj /CN=x','req -new -key srv.key -noout','req -x509 -key srv.key -in san.csr -noout -subject','req -in srv.csr -subj /CN=new -noout -subject -verify','req -in srv.csr -x509 -noout','req -key srv.key -noout','req -in srv.csr -key ec.key -noout -verify',
 'req -new -key srv.key -subj /CN=x -config absent','req -new -key srv.key -config web.cnf -noout -text','req -new -key srv.key -batch -noout -subject','req -new -key srv.key -subj /CN=x -verbose -noout','req -x509 -key srv.key -subj /CN=x -copy_extensions foo','req -x509 -key srv.key -subj /CN=x -CA ca.crt -CAkey srv.key -noout',
 'x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -extfile bad.ext','x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -extfile bad.ext -extensions none',
];

describe('the extensions of req -addext, as the real openssl', () => {
  for (const extension of EXTENSION_TEXTS) it(extension, async () => { await sameAnswer(`req -new -key srv.key -subj /CN=x -noout -text -addext ${extension}`); });
});

describe('a request typed at the prompts', () => {
  const typed = async (answers: string, options: string): Promise<void> => {
    const oracle = spawnSync('openssl', words(`req -new -key srv.key ${options}`), { cwd: work, input: answers });
    vfs.writeFile('/tmp/answers', answers, 0, 0, 0o022);
    const status = await server.executeCommand(`cd ${DIRECTORY}; openssl req -new -key srv.key ${options} </tmp/answers >/tmp/o 2>/tmp/e; echo $?`);
    expect({ out: vfs.readFile('/tmp/o'), err: (vfs.readFile('/tmp/e') ?? '').trimEnd(), status: Number(status.trim()) })
      .toEqual({ out: oracle.stdout.toString(), err: oracle.stderr.toString().trimEnd(), status: oracle.status });
  };

  it('takes the defaults, a dot, and the two attributes', () => typed('FR\n\n.\nClinique\n\nwww\n\nabcd\nfoo\n', '-noout -text'));
  it('asks again after an answer of the wrong length', () => typed('FRANCE\nFR\n\n\nClinique\n\nwww\n\nab\n\n\n', '-noout -subject'));
  it('refuses a last line with no end', () => typed('FR\n\n\nClinique\n\nwww\n\nabcd\nfoo', '-noout'));
  it('gives up when the input ends', () => typed('FR\n', '-noout'));
});

describe('x509, verify and req, as the real openssl', () => {
  for (const command of COMMANDS) it(command, async () => { await sameAnswer(command); });
});

describe('a certificate the simulator signs', () => {
  const issue = (options: string) => server.executeCommand(`cd ${DIRECTORY}; openssl x509 -req -in san.csr -CA ca.crt -CAkey ca.key -days 90 ${options} 2>&1`);

  it('is accepted by the real openssl, with the extensions of the extfile', async () => {
    await issue('-set_serial 7 -extfile san.ext -out made.crt');
    writeFileSync(join(work, 'made.crt'), vfs.readFile(`${DIRECTORY}/made.crt`) ?? '');
    expect(real('verify -CAfile ca.crt -purpose sslserver -verify_hostname www.clinique.lan made.crt').out).toBe('made.crt: OK\n');
    await sameAnswer('x509 -in made.crt -noout -text');
  });

  it('is accepted when req -x509 made it, from the configuration file or from -addext', async () => {
    const make = async (name: string, options: string): Promise<void> => {
      await server.executeCommand(`cd ${DIRECTORY}; openssl req -x509 -key ec.key ${options} -out ${name} 2>&1`);
      writeFileSync(join(work, name), vfs.readFile(`${DIRECTORY}/${name}`) ?? '');
      await sameAnswer(`x509 -in ${name} -noout -text`);
    };
    const shape = (text: string): string => text.replace(/Serial Number:[\s\S]*?Signature/, 'Signature').replace(/Not .*/g, '').replace(/Signature Value:[\s\S]*/, '');
    await make('own.crt', '-subj /CN=own -addext basicConstraints=CA:FALSE -addext subjectAltName=DNS:own');
    expect(shape(real('x509 -in own.crt -noout -text').out))
      .toBe(shape(real('req -x509 -key ec.key -subj /CN=own -addext basicConstraints=CA:FALSE -addext subjectAltName=DNS:own -noout -text').out));
    await make('web.crt', '-config web.cnf');
    expect(shape(real('x509 -in web.crt -noout -text').out)).toBe(shape(real('req -x509 -key ec.key -config web.cnf -noout -text').out));
    await make('issued.crt', '-subj /CN=issued -CA ca.crt -CAkey ca.key');
    expect(shape(real('x509 -in issued.crt -noout -text').out)).toBe(shape(real('req -x509 -key ec.key -subj /CN=issued -CA ca.crt -CAkey ca.key -noout -text').out));
    expect(real('verify -CAfile ca.crt issued.crt').out).toBe('issued.crt: OK\n');
  });

  it('numbers its certificates from the .srl file', async () => {
    for (const command of ['-CAserial none.srl', '-CAserial bad.srl', '-CAserial nine.srl']) await sameAnswer(`x509 -req -in srv.csr -CA ca.crt -CAkey ca.key ${command} -noout -serial`);
    expect(vfs.readFile(`${DIRECTORY}/nine.srl`)).toBe(readFileSync(join(work, 'nine.srl'), 'utf8'));
    await issue('-CAcreateserial -out first.crt');
    await issue('-CAcreateserial -out second.crt');
    const serials = await server.executeCommand(`cd ${DIRECTORY}; for c in first second; do openssl x509 -in $c.crt -noout -serial; done; cat ca.srl`);
    const [first, second, kept] = serials.trim().split('\n').map((line) => BigInt(`0x${line.replace('serial=', '')}`));
    expect(second).toBe(first + 1n);
    expect(kept).toBe(second);
  });

  it('leaves the key where openssl.cnf says when -keyout names no file', async () => {
    await server.executeCommand('mkdir -p /root/fresh; cd /root/fresh; openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj /CN=x -out x.csr 2>&1');
    expect(vfs.readFile('/root/fresh/privkey.pem')).toContain('-----BEGIN PRIVATE KEY-----');
    expect(await server.executeCommand('stat -c %a /root/fresh/privkey.pem; openssl req -in /root/fresh/x.csr -noout -text | grep Algorithm:')).toMatch(/^600\n +Public Key Algorithm: id-ecPublicKey\n/);
  });

  it('keeps nothing of the subjectAltName of the request unless -copy_extensions asks for it', async () => {
    await issue('-set_serial 8 -out bare.crt');
    await issue('-set_serial 9 -copy_extensions copy -out copied.crt');
    const read = (name: string) => server.executeCommand(`openssl x509 -in ${DIRECTORY}/${name} -noout -text`);
    expect(await read('bare.crt')).not.toContain('DNS:srv-tilleuls');
    expect(await read('bare.crt')).toContain('Version: 1 (0x0)');
    expect(await read('copied.crt')).toContain('DNS:srv-tilleuls');
  });
});
