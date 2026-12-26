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

export interface TextTable { readonly rows: string[][]; readonly uniqueSubject: boolean }

const tableText = (rows: readonly (readonly string[])[]): string => rows.map((row) => `${row.join('\t')}\n`).join('');

export function readTable(host: OpenSslHost, path: string, uniqueByDefault: boolean): Loaded<TextTable> {
  const problem = `Problem with index file: ${path} (could not load/parse file)`;
  const errno = host.readErrno(path);
  if (errno !== null) return refused(`${withErrors(host, '', openFailed(path, 'r', errno))}\n${problem}`);
  const rows = (host.readFile(path) ?? '').split('\n').filter((row) => row !== '' && !row.startsWith('#')).map((row) => row.split('\t'));
  if (rows.some((row) => row.length !== FIELD_COUNT)) return refused(problem);
  const attributes = host.readFile(`${path}.attr`);
  return loaded({ rows, uniqueSubject: isYes(attributes === null ? undefined : attributeOf(attributes), uniqueByDefault) });
}

export function saveTable(host: OpenSslHost, path: string, { rows, uniqueSubject }: TextTable): string | null {
  const refusal = host.writeErrno(path);
  if (refusal !== null) return `${path}: ${strerror(refusal)}\nUnable to open '${path}'`;
  rotatedWrite(host, path, tableText(rows));
  rotatedWrite(host, `${path}.attr`, `${DIRECTIVE} = ${uniqueSubject ? 'yes' : 'no'}\n`);
  return null;
}

export class CertificateIndex {
  constructor(private readonly host: OpenSslHost, readonly path: string, readonly entries: IndexEntry[], readonly uniqueSubject: boolean) {}

  static read(host: OpenSslHost, path: string, uniqueByDefault: boolean): Loaded<CertificateIndex> {
    const table = readTable(host, path, uniqueByDefault);
    if (table.ok === false) return table;
    const entries = table.value.rows.map(([type, expiry, revocation, serial, file, subject]) => ({ type, expiry, revocation, serial, file, subject }));
    return loaded(new CertificateIndex(host, path, entries, table.value.uniqueSubject));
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
    return tableText(this.rows());
  }

  private rows(): string[][] {
    return this.entries.map(({ type, expiry, revocation, serial, file, subject }) => [type, expiry, revocation, serial, file, subject]);
  }

  save(): string | null {
    return saveTable(this.host, this.path, { rows: this.rows(), uniqueSubject: this.uniqueSubject });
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
