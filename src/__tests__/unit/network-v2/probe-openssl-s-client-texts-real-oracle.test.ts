/*
 * Probe - what openssl s_client writes, compared with a real openssl. The reference binary connects, through a relay, to the same nginx of the same
 * simulated machine, so both clients read the same certificate and the same answer. Ported from openssl-3.0.2 apps/s_client.c and apps/lib/s_cb.c.
 * Masked: the thread identifier, the source line numbers and the port of the error queue, the byte counts and the start time.
 * Measured against the commit before (e986026e2, in a worktree): the 13 cases fall. The depth and verify lines were missing, -brief was ignored, a failed
 * handshake answered with sentences of the simulator, TLS 1.1 was offered where Ubuntu forbids it (security level 2), and the name of the host was
 * never sent (SNI) unless -servername named it.
 * Then extended to 113 cases, one per option that changes the conversation; measured against 54810d2d7: 76 fall (-verify_return_error, -keymatexport, -status,
 * -reconnect, -dane_tlsa_*, -xcert, -verify_hostname, -crl_check, -nameopt, -sigalgs, -keylogfile, client certificates and the like). The 37 that pass either way are
 * the first 13 and options that leave the report unchanged on this server (-bugs, -comp, -crlf, -timeout, -strict, -use_srtp, -serverinfo and the like).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, X509Certificate } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { startTcpRelay, type TcpRelay } from './_tcpRelay';

const work = mkdtempSync(join(tmpdir(), 'openssl-s-client-'));
const relays = new Map<number, TcpRelay>();
let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

interface Outcome { readonly out: string; readonly err: string; readonly status: number }

function real(port: number, options: string): Promise<Outcome> {
  return new Promise((resolve) => {
    const child = spawn('openssl', ['s_client', '-connect', `127.0.0.1:${port}`, ...(options.match(/'[^']*'|\S+/g) ?? []).map((word) => word.replace(/'/g, ''))], { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.stdin.end();
    child.on('close', (status) => resolve({ out, err, status: status ?? -1 }));
  });
}

async function simulated(port: number, options: string): Promise<Outcome> {
  const status = await run(`cd /root; openssl s_client -connect 127.0.0.1:${port} ${options} </dev/null >/tmp/o 2>/tmp/e; echo $?`);
  return { out: await run('cat /tmp/o'), err: await run('cat /tmp/e'), status: Number(status.trim()) };
}

function masked({ out, err, status }: Outcome): Outcome {
  const text = (value: string): string => value.replace(/---\nPost-Handshake New Session Ticket arrived:[^]*?\n---\n(read R BLOCK\n)?/g, '').replace(/^(read|write) R BLOCK\n/gm, '').trimEnd()
    .replace(/^[0-9A-F]{16}:/gm, 'T:').replace(/(\.c):\d+:/g, '$1:N:').replace(/has read \d+ bytes and written \d+/g, 'has read R bytes and written W')
    .replace(/Start Time: \d+/g, 'Start Time: S').replace(/(Session-ID|Master-Key): [0-9A-F]+/g, '$1: X').replace(/^ {4}[0-9a-f]{4} - .*\n?/gm, '');
  return { out: text(out), err: text(err), status };
}

beforeAll(async () => {
  server = new LinuxServer('linux-server', 'srv');
  server.powerOn();
  await run('mkdir -p /srv/www; echo site > /srv/www/index.html; cd /root; '
    + 'openssl req -x509 -newkey rsa:2048 -nodes -subj "/C=FR/CN=Autorite" -keyout ca.key -out ca.crt 2>/dev/null; '
    + 'openssl req -newkey rsa:2048 -nodes -subj "/CN=lab.example" -keyout srv.key -out srv.csr 2>/dev/null; '
    + 'printf "subjectAltName=DNS:lab.example\\n" > ext; openssl x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -days 90 -extfile ext -out srv.crt 2>/dev/null');
  const site = (port: number, name: string): string => `server { listen ${port} ssl; root /srv/www; ssl_certificate /root/${name}.crt; ssl_certificate_key /root/${name}.key; }\n`;
  await run(`cat > /etc/nginx/conf.d/s.conf <<'FIN'\n${site(4431, 'srv')}${site(4432, 'ca')}${site(4433, 'srv').replace('ssl;', 'ssl; ssl_verify_client optional; ssl_client_certificate /root/ca.crt;')}server { listen 8081; root /srv/www; }\nFIN\nsystemctl start nginx`);
  await run('openssl req -newkey rsa:2048 -nodes -subj "/CN=client" -keyout c.key -out c.csr 2>/dev/null; openssl x509 -req -in c.csr -CA ca.crt -CAkey ca.key -days 90 -out c.crt 2>/dev/null; '
    + ': > database; printf "[ca]\\ndefault_ca=d\\n[d]\\ndatabase=database\\ndefault_md=sha256\\n" > ca.cnf; openssl ca -gencrl -keyfile ca.key -cert ca.crt -crldays 30 -out l.crl -config ca.cnf 2>/dev/null');
  for (const name of ['ca.crt', 'srv.crt', 'c.crt', 'c.key', 'l.crl']) writeFileSync(join(work, name), await run(`cat /root/${name}`));
  const logs = `enabled_logs = one\n[one]\ndescription = One\nkey = ${keyOf('ca.crt').toString('base64')}\n`;
  writeFileSync(join(work, 'logs.cnf'), logs);
  await run(`cat > /root/logs.cnf <<'FIN'\n${logs}FIN`);
  for (const port of [4431, 4432, 4433, 8081]) relays.set(port, await startTcpRelay(server.getTcpStack(), '127.0.0.1', port));
}, 60000);

afterAll(() => { for (const relay of relays.values()) relay.stop(); });

const CASES: readonly (readonly [string, number, string])[] = [
  ['a certificate whose issuer is unknown', 4431, ''],
  ['the same, briefly', 4431, '-brief'],
  ['with the authority', 4431, '-CAfile ca.crt'],
  ['with the authority, briefly', 4431, '-CAfile ca.crt -brief'],
  ['with the authority, quiet verification', 4431, '-CAfile ca.crt -verify_quiet'],
  ['with the certificates of the chain', 4431, '-showcerts -CAfile ca.crt'],
  ['over TLS 1.2, briefly', 4431, '-tls1_2 -brief'],
  ['a self-signed certificate', 4432, ''],
  ['TLS 1.1, which Ubuntu forbids', 4431, '-tls1_1'],
  ['TLS 1.1 allowed on the client, refused by the server', 4431, '-tls1_1 -cipher DEFAULT@SECLEVEL=0'],
  ['a server that speaks no TLS', 8081, ''],
];

const OPTIONS: readonly string[] = [
  '-verify_return_error', '-verify_return_error -brief', '-tls1_2 -verify_return_error', '-verify 3 -CAfile ca.crt', '-verify 1 -verify_return_error',
  '-CAfile ca.crt -verify_hostname lab.example', '-CAfile ca.crt -verify_hostname other.example', '-CAfile ca.crt -verify_ip 10.0.0.1',
  '-CAfile ca.crt -auth_level 5', '-CAfile ca.crt -policy_check -policy_print', '-CAfile ca.crt -explicit_policy', '-CAfile ca.crt -crl_check',
  '-CAfile ca.crt -crl_check -CRL l.crl', '-CAfile ca.crt -attime 100', '-CAfile ca.crt -attime 100 -no_check_time', '-CAfile ca.crt -purpose sslclient',
  '-CAfile ca.crt -verify_depth 0', '-CAfile srv.crt', '-CAfile srv.crt -partial_chain', '-verifyCAfile ca.crt', '-nameopt RFC2253', '-nameopt multiline -showcerts',
  '-nbio', '-prexit -tls1_2', '-tls1_2 -no_ticket', '-no_tls1_3', '-min_protocol TLSv1.3', '-max_protocol TLSv1.2', '-min_protocol TLSv1.3 -max_protocol TLSv1.2',
  '-no_tls1_3 -no_tls1_2 -no_tls1_1 -no_tls1', '-ciphersuites TLS_AES_128_GCM_SHA256', '-groups P-256', '-groups P-256 -tls1_2', '-tls1_2 -cipher AES128-SHA', '-alpn http/1.1',
  '-alpn foo,bar', '-nextprotoneg h2', '-servername other.example', '-status', '-noservername', '-maxfraglen 512', '-max_send_frag 512', '-fallback_scsv',
  '-use_srtp SRTP_AES128_CM_SHA1_80', '-tls1_2 -reconnect', '-tls1_2 -reconnect -brief', '-reconnect -brief', '-cert c.crt -key c.key', '-tls1_2 -cert c.crt -key c.key',
  '-crlf', '-nocommands', '-no_ign_eof', '-verify_quiet -CAfile ca.crt', '-quiet -no_ign_eof', '-comp', '-bugs -legacy_renegotiation', '-timeout', '-strict',
  '-sigalgs RSA-PSS+SHA384 -brief', '-sigalgs RSA+SHA256 -brief', '-sigalgs ECDSA+SHA256 -brief', '-tls1_2 -sigalgs RSA+SHA512 -brief', '-tls1_2 -sigalgs ECDSA+SHA256 -brief',
  '-tls1_2 -sigalgs RSA+SHA224 -brief', '-record_padding 512', '-tls1_2 -sigalgs rsa_pss_rsae_sha512',
  '-serverinfo 77,18', '-requestCAfile ca.crt', '-tls1_2 -fallback_scsv', '-ct -ctlogfile logs.cnf', '-ct -ctlogfile logs.cnf -tls1_2',
];

const MUTUAL: readonly string[] = [
  '', '-tls1_2', '-brief', '-tls1_2 -brief', '-cert c.crt -key c.key', '-tls1_2 -cert c.crt -key c.key', '-nameopt RFC2253',
  '-cert c.crt -key c.key -client_sigalgs RSA-PSS+SHA512', '-tls1_2 -cert c.crt -key c.key -client_sigalgs RSA+SHA384',
  '-xcert c.crt -xkey c.key', '-tls1_2 -xcert c.crt -xkey c.key', '-tls1_2 -xcert c.crt -xkey c.key -xchain ca.crt', '-xcert c.crt -xkey c.key -xcert srv.crt -xkey c.key',
];

const derOf = (name: string): Buffer => new X509Certificate(readFileSync(join(work, name))).raw;
const keyOf = (name: string): Buffer => new X509Certificate(readFileSync(join(work, name))).publicKey.export({ type: 'spki', format: 'der' });
const digest = (algorithm: string, data: Buffer): string => createHash(algorithm).update(data).digest('hex');

const DANE: readonly (readonly [string, readonly (() => string)[], string])[] = [
  ['the certificate of the server', [() => `3 0 1 ${digest('sha256', derOf('srv.crt'))}`], ''],
  ['its public key', [() => `3 1 1 ${digest('sha256', keyOf('srv.crt'))}`], '-brief'],
  ['its public key by SHA-512', [() => `3 1 2 ${digest('sha512', keyOf('srv.crt'))}`], ''],
  ['the whole certificate', [() => `3 0 0 ${derOf('srv.crt').toString('hex')}`], ''],
  ['another key', [() => `3 1 1 ${digest('sha256', keyOf('ca.crt'))}`], ''],
  ['the stronger digest decides', [() => `3 1 1 ${digest('sha256', keyOf('srv.crt'))}`, () => `3 1 2 ${digest('sha512', keyOf('ca.crt'))}`], ''],
  ['the authority as a whole certificate', [() => `2 0 0 ${derOf('ca.crt').toString('hex')}`], ''],
  ['the authority as a bare key', [() => `2 1 0 ${keyOf('ca.crt').toString('hex')}`], ''],
  ['an authority the server does not send', [() => `2 1 1 ${digest('sha256', keyOf('ca.crt'))}`], ''],
  ['an end entity that a public authority must also trust', [() => `1 1 1 ${digest('sha256', keyOf('srv.crt'))}`], ''],
  ['the same with the authority trusted', [() => `1 1 1 ${digest('sha256', keyOf('srv.crt'))}`], '-CAfile ca.crt'],
  ['a trusted authority named by its key', [() => `0 1 1 ${digest('sha256', keyOf('ca.crt'))}`], '-CAfile ca.crt'],
  ['a trusted authority that is another one', [() => `0 1 1 ${digest('sha256', keyOf('srv.crt'))}`], '-CAfile ca.crt'],
  ['records that cannot be used beside one that can', [() => '4 1 1 ab', () => '3 2 1 ab', () => '3 1 9 ab', () => '3 1 1 ab', () => '300 1 1 ab',
    () => '3 1 1 zz', () => `3 1 1 ${digest('sha256', keyOf('srv.crt'))}`], ''],
];

const EXPORTS: readonly string[] = ['-tls1_3', '-tls1_2'];

describe('openssl s_client, as the real one', () => {
  for (const [name, port, options] of CASES) it(name, async () => {
    expect(masked(await simulated(port, options))).toEqual(masked(await real(relays.get(port)!.port, options)));
  }, 30000);

  it.each(OPTIONS)('with %s', async (options) => {
    expect(masked(await simulated(4431, options))).toEqual(masked(await real(relays.get(4431)!.port, options)));
  }, 30000);

  it.each(MUTUAL)('a server asking for a client certificate, with %s', async (options) => {
    expect(masked(await simulated(4433, options))).toEqual(masked(await real(relays.get(4433)!.port, options)));
  }, 30000);

  it.each(DANE)('DANE, %s', async (_name, records, options) => {
    const given = records.map((record) => `-dane_tlsa_rrdata '${record()}'`).join(' ');
    const line = `-dane_tlsa_domain lab.example ${given} ${options}`;
    expect(masked(await simulated(4431, line))).toEqual(masked(await real(relays.get(4431)!.port, line)));
  }, 30000);

  it.each(EXPORTS)('the exported keys and the key log, with %s', async (options) => {
    const answer = await simulated(4431, `${options} -keymatexport lbl -keymatexportlen 12 -keylogfile k.log`);
    const shape = (text: string): string => text.replace(/[0-9a-fA-F]{24,}/g, (hex) => `<${hex.length}>`);
    const expected = await real(relays.get(4431)!.port, `${options} -keymatexport lbl -keymatexportlen 12 -keylogfile k.log`);
    expect(shape(masked(answer).out)).toEqual(shape(masked(expected).out));
    expect(shape(await run('cat /root/k.log')).trim()).toEqual(shape(readFileSync(join(work, 'k.log'), 'utf8')).trim());
    writeFileSync(join(work, 'k.log'), '');
    await run('rm /root/k.log');
  }, 30000);

  it('a port nobody listens on', async () => {
    expect(masked(await simulated(4999, ''))).toEqual(masked(await real(1, '')));
  });

  it('sends the name of the host unless -noservername says no', async () => {
    await run('echo "127.0.0.1 lab.example" >> /etc/hosts');
    expect(await run('openssl s_client -connect lab.example:4431 -brief </dev/null 2>&1')).not.toContain("Can't use SSL_get_servername");
    expect(masked(await simulated(4431, '-noservername'))).toEqual(masked(await real(relays.get(4431)!.port, '-noservername')));
  });
});
