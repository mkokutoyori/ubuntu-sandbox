/*
 * Probe - what openssl s_client writes, compared with a real openssl. The reference binary connects, through a relay, to the same nginx of the same
 * simulated machine, so both clients read the same certificate and the same answer. Ported from openssl-3.0.2 apps/s_client.c and apps/lib/s_cb.c.
 * Masked: the thread identifier, the source line numbers and the port of the error queue, the byte counts and the start time.
 * Measured against the commit before (e986026e2, in a worktree): the 13 cases fall. The depth and verify lines were missing, -brief was ignored, a failed
 * handshake answered with sentences of the simulator, TLS 1.1 was offered where Ubuntu forbids it (security level 2), and the name of the host was
 * never sent (SNI) unless -servername named it.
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
    const child = spawn('openssl', ['s_client', '-connect', `127.0.0.1:${port}`, ...options.split(' ').filter(Boolean)], { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] });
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
  const text = (value: string): string => value.trimEnd()
    .replace(/^[0-9A-F]{16}:/gm, 'T:').replace(/(\.c):\d+:/g, '$1:N:').replace(/has read \d+ bytes and written \d+/, 'has read R bytes and written W')
    .replace(/Start Time: \d+/, 'Start Time: S').replace(/(Session-ID|Master-Key): [0-9A-F]+/g, '$1: X').replace(/^ {4}[0-9a-f]{4} - .*\n?/gm, '');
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
  await run(`cat > /etc/nginx/conf.d/s.conf <<'FIN'\n${site(4431, 'srv')}${site(4432, 'ca')}server { listen 8081; root /srv/www; }\nFIN\nsystemctl start nginx`);
  writeFileSync(join(work, 'ca.crt'), await run('cat /root/ca.crt'));
  for (const port of [4431, 4432, 8081]) relays.set(port, await startTcpRelay(server.getTcpStack(), '127.0.0.1', port));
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

describe('openssl s_client, as the real one', () => {
  for (const [name, port, options] of CASES) it(name, async () => {
    expect(masked(await simulated(port, options))).toEqual(masked(await real(relays.get(port)!.port, options)));
  }, 30000);

  it('a port nobody listens on', async () => {
    expect(masked(await simulated(4999, ''))).toEqual(masked(await real(1, '')));
  });

  it('sends the name of the host unless -noservername says no', async () => {
    await run('echo "127.0.0.1 lab.example" >> /etc/hosts');
    expect(await run('openssl s_client -connect lab.example:4431 -brief </dev/null 2>&1')).not.toContain("Can't use SSL_get_servername");
    expect(await run('openssl s_client -connect lab.example:4431 -noservername -brief </dev/null 2>&1')).toContain("Can't use SSL_get_servername");
  });
});
