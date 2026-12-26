import { strerror } from '@/network/core/Errno';
import { der, parseDer, timeValue, TAG } from '@/network/pki/der/Asn1';
import { utf8ToBytes } from '@/crypto/encoding';
import { sameSerial } from '@/network/pki/der/X509Der';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { openFailed, withErrors } from './OpenSslErrorQueue';
import { parseOpensslConfig, type ConfigFile } from './OpenSslConfig';

export interface IndexEntry {
  readonly type: string;
  readonly expiry: string;
  readonly revocation: string;
  readonly serial: string;
  readonly file: string;
  readonly subject: string;
}

const FIELD_COUNT = 6;

export const isYes = (text: string | undefined, fallback: boolean): boolean =>
  (text === undefined ? fallback : /^[yYtT1]/.test(text) || (!/^[nNfF0]/.test(text) && fallback));

export function utcTimeText(epochMs: number): string {
  const text = new Date(epochMs).toISOString().replace(/[-:T]/g, '').replace(/\.\d+Z$/, 'Z');
  const year = new Date(epochMs).getUTCFullYear();
  return year >= 1950 && year < 2050 ? text.slice(2) : text;
}

export function timeFromText(text: string): number | null {
  const tag = /^\d{12}Z$/.test(text) ? TAG.UTC_TIME : /^\d{14}Z$/.test(text) ? TAG.GENERALIZED_TIME : null;
  if (tag === null) return null;
  try {
    const value = timeValue(parseDer(der.tagged(tag, utf8ToBytes(text))));
    return Number.isNaN(value) ? null : value;
  } catch { return null; }
}

const DIRECTIVE = 'unique_subject';

export class CertificateIndex {
  constructor(private readonly host: OpenSslHost, readonly path: string, readonly entries: IndexEntry[], readonly uniqueSubject: boolean) {}

  static read(host: OpenSslHost, path: string, uniqueByDefault: boolean): Loaded<CertificateIndex> {
    const problem = `Problem with index file: ${path} (could not load/parse file)`;
    const errno = host.readErrno(path);
    if (errno !== null) return refused(`${withErrors(host, '', openFailed(path, 'r', errno))}\n${problem}`);
    const entries: IndexEntry[] = [];
    for (const row of (host.readFile(path) ?? '').split('\n')) {
      if (row === '' || row.startsWith('#')) continue;
      const [type, expiry, revocation, serial, file, subject, ...others] = row.split('\t');
      if (subject === undefined || others.length > 0) return refused(problem);
      entries.push({ type, expiry, revocation, serial, file, subject });
    }
    const attributes = host.readFile(`${path}.attr`);
    const declared = attributes === null ? undefined : attributeOf(attributes);
    return loaded(new CertificateIndex(host, path, entries, isYes(declared, uniqueByDefault)));
  }

  bySerial(serial: string): IndexEntry | undefined {
    return this.entries.find((entry) => sameSerial(entry.serial, serial));
  }

  validNamed(subject: string): IndexEntry | undefined {
    return this.entries.find((entry) => entry.type === 'V' && entry.subject === subject);
  }

  replace(entry: IndexEntry, changes: Partial<IndexEntry>): void {
    this.entries[this.entries.indexOf(entry)] = { ...entry, ...changes };
  }

  text(): string {
    return this.entries.map((entry) => `${[entry.type, entry.expiry, entry.revocation, entry.serial, entry.file, entry.subject].slice(0, FIELD_COUNT).join('\t')}\n`).join('');
  }

  save(): string | null {
    const refusal = this.host.writeErrno(this.path);
    if (refusal !== null) return `${this.path}: ${strerror(refusal)}\nUnable to open '${this.path}'`;
    rotatedWrite(this.host, this.path, this.text());
    rotatedWrite(this.host, `${this.path}.attr`, `${DIRECTIVE} = ${this.uniqueSubject ? 'yes' : 'no'}\n`);
    return null;
  }
}

function attributeOf(text: string): string | undefined {
  let config: ConfigFile;
  try { config = parseOpensslConfig(text); } catch { return undefined; }
  return [...config.sections.get('default') ?? []].reverse().find(([name]) => name === DIRECTIVE)?.[1];
}

export function rotatedWrite(host: OpenSslHost, path: string, content: string): void {
  const previous = host.readFile(path);
  if (previous !== null) host.writeFile(`${path}.old`, previous);
  host.writeFile(path, content);
}
