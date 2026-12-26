import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { startTcpRelay } from './_tcpRelay';

export const work = mkdtempSync(join(tmpdir(), 'openssl-s-server-'));
const FILES = ['ca.crt', 'ca.key', 'srv.crt', 'srv.key', 'c.crt', 'c.key', 'ec.crt', 'ec.key', 'dsa.crt', 'dsa.key', 'ed.crt', 'ed.key', 'ed448.crt', 'ed448.key', 'dh.pem', 'page.html', 'note.txt'] as const;
let server: LinuxServer;
let nextPort = 26000 + Math.floor(Math.random() * 3000);
export const newPort = (): number => nextPort++;
export const relayTo = (port: number): ReturnType<typeof startTcpRelay> => startTcpRelay(server.getTcpStack(), '127.0.0.1', port);
export const run = (command: string): Promise<string> => server.executeCommand(command);
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const words = (text: string): string[] => (text.match(/'[^']*'|\S+/g) ?? []).map((word) => word.replace(/'/g, ''));

export interface Exchange { readonly server: string; readonly client: string }
export interface Talk { readonly client: string; readonly input: string; readonly typed: readonly string[]; readonly calls: number; readonly then?: readonly string[] }

const collected = (child: ChildProcess): (() => string) => {
  let text = '';
  child.stdout!.on('data', (data) => { text += data; });
  child.stderr!.on('data', (data) => { text += data; });
  return () => text;
};

export async function realClient(port: number, options: string, input: string, whileOpen: () => Promise<void>): Promise<string> {
  const child = spawn('openssl', ['s_client', '-connect', `127.0.0.1:${port}`, ...words(options)], { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] });
  const said = collected(child);
  const closed = new Promise<void>((resolve) => { child.on('close', () => resolve()); });
  for (const chunk of input.split('\f')) {
    if (chunk !== '') child.stdin.write(chunk);
    if (input.includes('\f')) await pause(200);
  }
  await pause(250);
  await whileOpen();
  child.stdin.end();
  await Promise.race([closed, pause(3000).then(() => { child.kill(); })]);
  return said();
}

export async function realServer(served: string, talk: Talk): Promise<Exchange> {
  const port = nextPort++;
  const child = spawn('script', ['-qefc', `stty -echo; openssl s_server -accept ${port} ${served}`, '/dev/null'], { cwd: work, stdio: ['pipe', 'pipe', 'pipe'] });
  const said = collected(child);
  await pause(350);
  let client = '';
  for (let call = 0; call < talk.calls + (talk.then?.length ?? 0); call++) {
    const options = call < talk.calls ? talk.client : talk.then![call - talk.calls];
    client += await realClient(port, options, talk.input, async () => {
      for (const line of talk.typed) { child.stdin.write(`${line}\n`); await pause(120); }
    });
    await pause(120);
  }
  child.kill();
  return { server: said(), client };
}

const key = (name: string): KeyEvent => ({ key: name, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });

export async function simulatedServer(served: string, talk: Talk): Promise<Exchange> {
  const port = nextPort++;
  const terminal = new LinuxTerminalSession(`t${port}`, server);
  await terminal.init();
  const type = async (line: string): Promise<void> => {
    terminal.setInput(line);
    terminal.setInputBuf(line);
    terminal.handleKey(key('Enter'));
    await pause(30);
  };
  await type('cd /root');
  const start = terminal.lines.length;
  await type(`openssl s_server -accept ${port} ${served}`);
  const relay = await startTcpRelay(server.getTcpStack(), '127.0.0.1', port);
  let client = '';
  for (let call = 0; call < talk.calls + (talk.then?.length ?? 0); call++) {
    const options = call < talk.calls ? talk.client : talk.then![call - talk.calls];
    client += await realClient(relay.port, options, talk.input, async () => { for (const line of talk.typed) await type(line); });
    await pause(60);
  }
  relay.stop();
  const said = terminal.lines.slice(start).map(({ text }) => text).filter((line) => !line.includes(`openssl s_server -accept ${port}`) && !talk.typed.includes(line));
  terminal.dispose?.();
  return { server: said.join('\n'), client };
}

export const masked = (text: string): string => text.replace(/\r/g, '').replace(/^DELAY\n/gm, '').replace(/-----BEGIN SSL SESSION PARAMETERS-----\n[^-]*-----END/g, '-----BEGIN SSL SESSION PARAMETERS-----\nX\n-----END')
  .replace(/^[0-9A-F]{16}:/gm, 'T:').replace(/(\.c):\d+:/g, '$1:N:').replace(/Keying material: [0-9A-F]+/g, 'Keying material: X').replace(/-accept \d+/g, '-accept P')
  .replace(/(Session-ID|Master-Key|Resumption PSK): [0-9A-F]+/g, '$1: X').replace(/Start Time: \d+/g, 'Start Time: S').replace(/^ {4}[0-9a-f]{4} - .*\n?/gm, '').trimEnd();

export const answerOf = (client: string): string => masked(client.replace(/^[^]*?verify return:1\n(?=HTTP|note)/, '')).replace(/\n(closed|read:errno=0|DONE)[^]*$/, '');

export async function prepareServer(): Promise<void> {
  server = new LinuxServer('linux-server', 'srv');
  server.powerOn();
  await run('cd /root; openssl req -x509 -newkey rsa:2048 -nodes -subj "/C=FR/CN=Autorite" -keyout ca.key -out ca.crt 2>/dev/null; '
    + 'openssl req -newkey rsa:2048 -nodes -subj "/CN=lab.example" -keyout srv.key -out srv.csr 2>/dev/null; openssl x509 -req -in srv.csr -CA ca.crt -CAkey ca.key -days 90 -out srv.crt 2>/dev/null; '
    + 'openssl req -newkey rsa:2048 -nodes -subj "/CN=client" -keyout c.key -out c.csr 2>/dev/null; openssl x509 -req -in c.csr -CA ca.crt -CAkey ca.key -days 90 -out c.crt 2>/dev/null; '
    + 'openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=lab.example" -keyout ec.key -out ec.crt 2>/dev/null; '
    + 'openssl dsaparam -out dsa.pem 2048 2>/dev/null; openssl gendsa -out dsa.key dsa.pem 2>/dev/null; openssl req -x509 -new -key dsa.key -subj "/CN=lab.example" -out dsa.crt 2>/dev/null; '
    + 'openssl req -x509 -newkey ed25519 -nodes -subj "/CN=lab.example" -keyout ed.key -out ed.crt 2>/dev/null; openssl req -x509 -newkey ed448 -nodes -subj "/CN=lab.example" -keyout ed448.key -out ed448.crt 2>/dev/null; '
    + 'openssl dhparam -out dh.pem 2048 2>/dev/null; printf "<p>page</p>\\n" > page.html; printf "note\\n" > note.txt; mkdir sub');
  for (const name of FILES) writeFileSync(join(work, name), await run(`cat /root/${name}`));
  mkdirSync(join(work, 'sub'));
}

export const OWN = '-cert srv.crt -key srv.key';
export const talk = (client = '', input = 'hello\n', typed: readonly string[] = [], calls = 1): Talk => ({ client, input, typed, calls });
