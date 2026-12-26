/*
 * Probe - what s_client says of the handshake while it runs: -state, -msg, -msgfile, -debug, -tlsextdebug and -trace, compared with a real openssl that
 * connects, through a relay, to the same nginx of the same simulated machine. Ported from openssl-3.0.2 apps/lib/s_cb.c (apps_ssl_info_callback, msg_cb,
 * tlsext_cb, bio_dump_callback), ssl/t1_trce.c (SSL_trace), ssl/ssl_stat.c and ssl/statem/statem.c for the moment each state is announced.
 * Masked: random bytes, addresses of buffers, the length of the ClientHello, and the TLS 1.3 tickets, which the real tool reads or not depending on when
 * its standard input ends.
 * Measured against the commit before (f9c9609da, in a copy): the 45 cases fall. The options were accepted and did nothing, no close_notify was sent, the
 * TLS 1.3 client sent neither the legacy session identifier nor the compatibility ChangeCipherSpec, and a client without a protocol sent no alert.
 * The witness is probe-openssl-s-client-texts-real-oracle, the same connections without a trace, green on both sides.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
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


const TICKET_STATES = /(SSL_connect:SSL negotiation finished successfully\n){2}SSL_connect:SSLv3\/TLS read server session ticket\n/g;
const TICKET_MESSAGES = /(read from .*\n([0-9a-f]{4} - .*\n)*)?<<< TLS 1.2, RecordHeader.*\n.*\n(read from .*\n([0-9a-f]{4} - .*\n)*)?<<< TLS 1.3, InnerContent.*\n.*\n<<< TLS 1.3, Handshake \[length [0-9a-f]+\], NewSessionTicket\n( {3}.*\n)*/g;
const TICKET_TRACES = /Received Record\nHeader:\n.*\n.*\n.*\n.*\n {4}NewSessionTicket[^]*?\n\n/g;

function masked({ out, err, status }: Outcome): Outcome {
  const text = (value: string): string => value.replace(/---\nPost-Handshake New Session Ticket arrived:[^]*?\n---\n(read R BLOCK\n)?/g, '').replace(/^(read|write) R BLOCK\n/gm, '')
    .replace(TICKET_STATES, '').replace(/NewSessionTicket\n( {3}.*\n)*/g, (row) => row).replace(/^[0-9A-F]{16}:/gm, 'T:').replace(/(\.c):\d+:/g, '$1:N:')
    .replace(/has read \d+ bytes and written \d+/g, 'has read R bytes and written W').replace(/Start Time: \d+/g, 'Start Time: S').replace(/(Session-ID|Master-Key): [0-9A-F]+/g, '$1: X')
    .replace(/^ {4}[0-9a-f]{4} - .*\n?/gm, '').trimEnd();
  return { out: text(out), err: text(err), status };
}

const headersOf = (text: string): string => text.split('\n').filter((line) => /^(>>>|<<<|(read|write) (from|to)|TLS server extension|SSL|Sent|Received|Not)/.test(line)).join('\n');

function messagesOf(outcome: Outcome): Outcome {
  const { out, err, status } = masked({ ...outcome, out: outcome.out.replace(/TLS 1\.3[^]*/, (rest) => rest.replace(TICKET_MESSAGES, '')).replace(TICKET_TRACES, '') });
  const shape = (text: string): string => headersOf(text).replace(/0x[0-9a-f]{12}/g, 'P').replace(/(>>> TLS 1\.\d, Handshake \[length )[0-9a-f]{4}(\], ClientHello)/g, '$1L$2')
    .replace(/^write to .*/gm, 'write');
  return { out: shape(out), err, status };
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
  for (const port of [4431, 4432, 4433, 8081]) relays.set(port, await startTcpRelay(server.getTcpStack(), '127.0.0.1', port));
}, 60000);

afterAll(() => { for (const relay of relays.values()) relay.stop(); });


const STATES: readonly string[] = [
  '-state', '-tls1_2 -state', '-tls1_2 -state -reconnect', '-tls1_3 -state -no_middlebox', '-state -brief', '-state -quiet -no_ign_eof', '-tls1_1 -state',
  '-state -verify_return_error', '-tls1_2 -state -verify_return_error', '-state -cipher AES128-SHA -tls1_2', '-state -tls1_2 -no_ticket', '-state -sigalgs ECDSA+SHA256',
  '-state -tls1_2 -cipher ECDHE-ECDSA-AES128-SHA', '-state -status', '-state -groups P-256:X25519',
];
const MESSAGES: readonly string[] = [
  '-msg', '-tls1_2 -msg', '-msg -quiet -no_ign_eof', '-msg -brief', '-tls1_1 -msg', '-msg -verify_return_error', '-tls1_2 -msg -verify_return_error', '-msg -sigalgs ECDSA+SHA256',
  '-debug', '-tls1_2 -debug', '-tls1_2 -debug -quiet -no_ign_eof', '-tlsextdebug', '-tls1_2 -tlsextdebug', '-tlsextdebug -alpn http/1.1', '-trace', '-tls1_2 -trace',
];

describe('openssl s_client traces, as the real one', () => {
  it.each(STATES)('the states with %s', async (options) => {
    expect(masked(await simulated(4431, options))).toEqual(masked(await real(relays.get(4431)!.port, options)));
  }, 30000);

  it.each([...STATES.slice(0, 2), '-tls1_2 -state -cert c.crt -key c.key', '-state -cert c.crt -key c.key'])('a server asking for a certificate, the states with %s', async (options) => {
    expect(masked(await simulated(4433, options))).toEqual(masked(await real(relays.get(4433)!.port, options)));
  }, 30000);

  it.each(MESSAGES)('the messages with %s', async (options) => {
    expect(messagesOf(await simulated(4431, options))).toEqual(messagesOf(await real(relays.get(4431)!.port, options)));
  }, 30000);

  it.each(['-msg', '-tls1_2 -msg', '-trace', '-tls1_2 -trace', '-debug -msg'])('a server that speaks no TLS, with %s', async (options) => {
    expect(messagesOf(await simulated(8081, options))).toEqual(messagesOf(await real(relays.get(8081)!.port, options)));
  }, 30000);

  it.each(['-trace', '-tls1_2 -trace', '-tls1_2 -trace -cipher DHE-RSA-AES128-SHA', '-tls1_2 -trace -cipher AES128-SHA'])('what the server said, decoded, with %s', async (options) => {
    const received = ({ out }: Outcome): string => out.replace(TICKET_TRACES, '').split(/(?=^(?:Sent|Received) Record$)/m).filter((part) => part.startsWith('Received')).join('')
      .replace(/^CONNECTED.*\n|^---\n[^]*$/gm, '').replace(/(gmt_unix_time=0x)[0-9A-F]+/g, '$1T').replace(/(\(len=\d+\): )[0-9A-F]+/g, '$1H').trimEnd();
    expect(received(await simulated(4433, options))).toEqual(received(await real(relays.get(4433)!.port, options)));
  }, 30000);

  it('-msgfile takes the messages', async () => {
    await run('cd /root; openssl s_client -connect 127.0.0.1:4431 -brief -tls1_2 -msg -msgfile m.txt </dev/null 2>/dev/null >/tmp/o');
    expect(await run('cat /tmp/o')).toBe('');
    expect(await run('grep -c "Handshake" /root/m.txt')).toMatch(/^9/);
  });
});
