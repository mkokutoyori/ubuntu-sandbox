import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandExecutor } from '../../LinuxCommandExecutor';

const PROGRAM = 'package-data-downloader';
const REQUESTS = '/usr/share/package-data-downloads';
const STAMPS = '/var/lib/update-notifier/package-data-downloads';
const PARTIAL = `${STAMPS}/partial`;
const TEMPLATE = '/usr/share/update-notifier/package-data-downloads-failed';
const NOTICE = '/var/lib/update-notifier/user.d/data-downloads-failed';
const PERMANENT = '-permanently';
const PERMANENT_AFTER_MS = 3 * 86_400_000;

interface DownloadRequest { readonly files: readonly { readonly url: string; readonly sha256: string }[]; readonly script: string }

function requestIn(text: string): DownloadRequest | null {
  const files: { url: string; sha256: string }[] = [];
  for (const paragraph of text.split(/\n\s*\n/).filter((block) => block.trim() !== '')) {
    const fields = new Map(paragraph.split('\n').flatMap((line) => {
      const field = /^([\w-]+):\s*(.*)$/.exec(line);
      return field === null ? [] : [[field[1], field[2]] as const];
    }));
    const script = fields.get('Script');
    if (script !== undefined) return files.length === 0 ? null : { files, script };
    const url = fields.get('Url');
    const sha256 = fields.get('Sha256');
    if (url === undefined || sha256 === undefined) return null;
    files.push({ url, sha256 });
  }
  return null;
}

class PackageDataDownloads {
  private readonly lines: string[] = [];
  private readonly failures: string[] = [];
  private readonly permanentFailures: string[] = [];

  constructor(private readonly executor: LinuxCommandExecutor) {}

  run(): { output: string; exitCode: number } {
    for (const name of this.requestNames()) this.process(name);
    this.report();
    return { output: this.lines.map((line) => `${line}\n`).join(''), exitCode: 0 };
  }

  private get vfs(): LinuxCommandExecutor['vfs'] { return this.executor.vfs; }

  private requestNames(): string[] {
    return (this.vfs.listDirectory(REQUESTS) ?? []).filter(({ name }) => name !== '.' && name !== '..' && !/\.dpkg[^.]*$/.test(name)).map(({ name }) => name);
  }

  private write(path: string, text: string): void { this.vfs.writeFile(path, text, 0, 0, 0o022); }

  private isSettled(name: string): boolean {
    const stamp = this.vfs.resolveInode(`${STAMPS}/${name}`);
    if (stamp === null) return false;
    if (this.vfs.exists(NOTICE) || this.vfs.exists(`${NOTICE}${PERMANENT}`)) return true;
    return (this.vfs.resolveInode(`${REQUESTS}/${name}`)?.mtime ?? 0) < stamp.mtime;
  }

  private process(name: string): void {
    if (this.isSettled(name)) return;
    const request = requestIn(this.vfs.readFile(`${REQUESTS}/${name}`) ?? '');
    if (request === null) { this.fail(name); return; }
    this.lines.push(`${name}: processing...`);
    const downloaded: string[] = [];
    for (const { url, sha256 } of request.files) {
      this.lines.push(`${name}: downloading ${url}`);
      const target = `${PARTIAL}/${url.slice(url.lastIndexOf('/') + 1)}`;
      const { status } = this.executor.executeChild(`/usr/lib/apt/apt-helper download-file '${url}' '${target}' 'SHA256:${sha256}'`);
      if (status !== 0) {
        this.vfs.deleteFile(target);
        this.fail(name);
        return;
      }
      downloaded.push(target);
    }
    if (this.executor.executeChild([request.script, ...downloaded].join(' ')).status !== 0) this.permanentFailures.push(name);
    else this.markSucceeded(name);
    for (const file of downloaded) this.vfs.deleteFile(file);
  }

  private fail(name: string): void {
    const since = this.vfs.resolveInode(`${STAMPS}/${name}.failed`)?.ctime;
    const lasting = since !== undefined && this.executor.simulatedDate().getTime() - since >= PERMANENT_AFTER_MS;
    (lasting ? this.permanentFailures : this.failures).push(name);
  }

  private markSucceeded(name: string): void {
    this.write(`${STAMPS}/${name}`, '');
    for (const suffix of ['.failed', '.permanent-failure']) this.vfs.deleteFile(`${STAMPS}/${name}${suffix}`);
  }

  private markFailed(name: string, suffix: '.failed' | '.permanent-failure'): void {
    this.write(`${STAMPS}/${name}${suffix}`, '');
    for (const other of ['', '.failed', '.permanent-failure']) if (other !== suffix) this.vfs.deleteFile(`${STAMPS}/${name}${other}`);
  }

  private notify(names: readonly string[], kind: '' | typeof PERMANENT): void {
    this.write(`${NOTICE}${kind}`, (this.vfs.readFile(`${TEMPLATE}${kind}`) ?? '').replaceAll('$packages', names.join(', ')));
  }

  private report(): void {
    const known = (this.vfs.listDirectory(STAMPS) ?? []).filter(({ name }) => name.endsWith('.permanent-failure')).map(({ name }) => name.slice(0, -'.permanent-failure'.length));
    const discovered = this.permanentFailures.filter((name) => !known.includes(name));
    for (const name of discovered) this.markFailed(name, '.permanent-failure');
    const permanent = [...known, ...discovered];
    if (discovered.length > 0) this.notify(permanent, PERMANENT);
    if (permanent.length === 0) this.vfs.deleteFile(`${NOTICE}${PERMANENT}`);
    const passing = this.failures.filter((name) => !permanent.includes(name));
    for (const name of passing) this.markFailed(name, '.failed');
    if (passing.length > 0) this.notify(passing, '');
    else this.vfs.deleteFile(NOTICE);
  }
}

export const packageDataDownloaderCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'update-notifier-common',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: PROGRAM,
  help: 'Process new requests to download per-package data.',
  run: (ctx) => new PackageDataDownloads(ctx.executor).run().output,
  runWithStatusSync: (ctx) => new PackageDataDownloads(ctx.executor).run(),
};
