import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

export interface Outcome { readonly out: string; readonly err: string; readonly status: number }

const DIRECTORY = '/root/oracle';

const quoted = (word: string): string => `'${word.replace(/'/g, `'\\''`)}'`;

export function words(command: string): string[] {
  return (command.match(/'[^']*'|\S+/g) ?? []).map((word) => word.replace(/^'(.*)'$/s, '$1'));
}

export function normalized(outcome: Outcome): Outcome {
  const stable = (text: string): string => text.replace(/^40[0-9A-F]{14}:/gm, 'T:').replace(/(\.c):\d+:/g, '$1:N:');
  return { ...outcome, out: stable(outcome.out), err: stable(outcome.err) };
}

export type Environment = Readonly<Record<string, string>>;

export class OpenSslOracle {
  readonly work = mkdtempSync(join(tmpdir(), 'openssl-oracle-'));
  readonly server = new LinuxServer('linux-server', 'srv');
  private readonly vfs: VirtualFileSystem;

  constructor() {
    this.server.powerOn();
    this.vfs = (this.server as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
    this.vfs.mkdirp(DIRECTORY, 0o755, 0, 0);
  }

  write(name: string, content: string | Uint8Array): void {
    writeFileSync(join(this.work, name), content);
  }

  text(name: string): string {
    return readFileSync(join(this.work, name), 'latin1');
  }

  prepare(commands: readonly string[]): void {
    for (const command of commands) expect({ command, status: this.real(command).status }).toEqual({ command, status: 0 });
    this.publish();
  }

  publish(): void {
    for (const name of readdirSync(this.work)) {
      if (!statSync(join(this.work, name)).isFile()) continue;
      this.vfs.writeFile(`${DIRECTORY}/${name}`, bytesToFileText(new Uint8Array(readFileSync(join(this.work, name)))), 0, 0, 0o022);
    }
  }

  real(command: string, input = '', environment: Environment = {}): Outcome {
    const result = spawnSync('setsid', ['-w', 'openssl', ...words(command)], { cwd: this.work, input, maxBuffer: 1 << 26, env: { ...process.env, ...environment } });
    return { out: bytesToFileText(new Uint8Array(result.stdout)), err: result.stderr.toString(), status: result.status ?? -1 };
  }

  async simulated(command: string, input?: string, environment: Environment = {}): Promise<Outcome> {
    let source = '/dev/null';
    if (input !== undefined) {
      this.vfs.writeFile('/tmp/i', input, 0, 0, 0o022);
      source = '/tmp/i';
    }
    const settings = Object.entries(environment).map(([name, value]) => `${name}=${quoted(value)} `).join('');
    const status = await this.server.executeCommand(
      `cd ${DIRECTORY}; ${settings}openssl ${words(command).map(quoted).join(' ')} <${source} >/tmp/o 2>/tmp/e; echo $?`,
    );
    return { out: this.vfs.readFile('/tmp/o') ?? '', err: this.vfs.readFile('/tmp/e') ?? '', status: Number(status.trim()) };
  }

  simulatedText(name: string): string {
    return this.vfs.readFile(`${DIRECTORY}/${name}`) ?? '';
  }

  export(name: string): string {
    const target = `sim-${name}`;
    this.write(target, fileTextToBytes(this.vfs.readFile(`${DIRECTORY}/${name}`) ?? ''));
    return target;
  }

  async sameAnswer(command: string, input?: string, wordingOfAnnouncedVersion: (text: string) => string = (text) => text, environment: Environment = {}): Promise<void> {
    const answered = normalized(this.real(command, input ?? '', environment));
    const real = { ...answered, out: wordingOfAnnouncedVersion(answered.out), err: wordingOfAnnouncedVersion(answered.err) };
    expect({ command, ...normalized(await this.simulated(command, input, environment)) }).toEqual({ command, ...real });
  }
}
