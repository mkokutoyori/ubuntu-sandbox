import type { OpenFortiVpnLog } from './OpenFortiVpnLog';

export const RESOLV_CONF_PATH = '/etc/resolv.conf';

export interface TextFile {
  readonly read: () => string | null;
  readonly write: (content: string) => void;
}

export class VpnResolvConf {
  private added: string[] = [];

  constructor(private readonly file: TextFile, private readonly log: OpenFortiVpnLog) {}

  add(servers: readonly string[], suffix: string | null): void {
    this.log.debug('Attempting to modify /etc/resolv.conf directly.');
    const content = this.file.read();
    if (content === null) {
      this.log.warn('Could not open /etc/resolv.conf (No such file or directory).');
      return;
    }
    if (content === '') {
      this.log.warn('Could not read /etc/resolv.conf (Empty file).');
      return;
    }
    const present = new Set(content.split('\n'));
    const wanted = [
      ...servers.map((server) => `nameserver ${server}`),
      ...(suffix === null ? [] : [`search ${suffix.replace(/;/g, ' ')}`]),
    ];
    this.added = wanted.filter((line) => !present.has(line));
    for (const line of this.added) this.log.debug(`Adding "${line}", to /etc/resolv.conf.`);
    if (this.added.length > 0) this.file.write(this.added.map((line) => `${line}\n`).join('') + content);
  }

  restore(): void {
    const content = this.file.read();
    if (content === null || this.added.length === 0) return;
    for (const line of this.added) this.log.debug(`Deleting "${line}" from /etc/resolv.conf.`);
    this.file.write(content.split('\n').filter((line) => !this.added.includes(line)).join('\n'));
    this.added = [];
  }
}
