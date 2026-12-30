import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { CiscoFileSystem, type CiscoFile } from '@/network/devices/shells/cisco/CiscoFileSystem';

export const DIRECTORY_BYTES = 4096;
const TOTAL_BYTES = 7859437568;
const FACTORY_DIRECTORIES = ['log', 'crypto_archive', 'coredumpinfo'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DEVICE = /^(disk0|flash):\/?/i;

export interface AsaDirectoryListing { readonly path: string; readonly files: readonly CiscoFile[] }

export class AsaFlash {
  readonly files: CiscoFileSystem;

  constructor(now: () => number, private readonly offsetMin: () => number) {
    this.files = new CiscoFileSystem({
      flashTotalBytes: TOTAL_BYTES, nvramKB: 0, files: FACTORY_DIRECTORIES.map((name) => ({ name, size: DIRECTORY_BYTES, directory: true })),
    }, () => new Date(now()), offsetMin);
  }

  resolve(typed: string, directory: string): string | undefined {
    if (/^[a-z0-9]+:/i.test(typed) && !DEVICE.test(typed)) return undefined;
    const path = DEVICE.test(typed) || typed.startsWith('/') ? typed.replace(DEVICE, '') : [directory, typed].filter(Boolean).join('/');
    const parts: string[] = [];
    for (const part of path.split('/').filter((each) => each !== '' && each !== '.')) {
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    return parts.join('/');
  }

  isDirectory(path: string): boolean { return path === '' || this.files.get(path)?.directory === true; }

  holds(path: string): boolean {
    const parent = path.split('/').slice(0, -1).join('/');
    return this.isDirectory(parent);
  }

  listed(path: string, recursive: boolean): AsaDirectoryListing {
    const lead = path === '' ? '' : `${path}/`;
    const files = this.files.list().filter(({ name }) => name.startsWith(lead) && name !== path && (recursive || !name.slice(lead.length).includes('/')));
    return { path, files };
  }

  private numberOf(file: CiscoFile): number { return this.files.list().findIndex(({ name }) => name === file.name) + 1; }

  private stamp(at: Date, order: 'time first' | 'date first'): string {
    const local = new Date(at.getTime() + this.offsetMin() * 60_000);
    const time = local.toISOString().slice(11, 19);
    const date = `${MONTHS[local.getUTCMonth()]} ${String(local.getUTCDate()).padStart(2, '0')} ${local.getUTCFullYear()}`;
    return order === 'time first' ? `${time} ${date}` : `${date} ${time}`;
  }

  renderDirectory(path: string, recursive: boolean): string {
    const { files } = this.listed(path, recursive);
    const lead = path === '' ? 0 : path.length + 1;
    const plain = files.filter(({ directory }) => directory !== true);
    const total = this.files.capacityBytes();
    const free = this.files.freeBytes();
    return [
      `Directory of disk0:/${path === '' ? '' : `${path}/`}`, '',
      ...files.map((file) => `${padToWidth(String(this.numberOf(file)), 7)}${file.directory === true ? 'drwx' : '-rwx'}  ${padToWidth(String(file.size), 13)}${this.stamp(file.modified, 'time first')}  ${file.name.slice(lead)}`),
      '', `${plain.length} file(s) total size: ${plain.reduce((sum, { size }) => sum + size, 0)} bytes`, `${total} bytes total (${free} bytes free/${Math.floor((free * 100) / total)}% free)`,
    ].join('\n');
  }

  renderFlash(): string {
    const files = this.files.list().filter(({ directory }) => directory !== true);
    return ['-#- --length-- -----date/time------ path', ...files.map((file) => `${padToWidth(String(this.numberOf(file)), 5, 'right')} ${padToWidth(String(file.size), 11)}${this.stamp(file.modified, 'date first')} ${file.name}`),
      '', `${this.files.freeBytes()} bytes available (${this.files.capacityBytes() - this.files.freeBytes()} bytes used)`].join('\n');
  }
}
