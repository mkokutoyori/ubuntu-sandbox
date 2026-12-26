import { sha1 } from '@/crypto/hash';
import { bytesToHex } from '@/crypto/encoding';
import { encodeCertificate, subjectNameDerOf } from '@/network/pki/der/X509Der';
import { crlIssuerNode, encodeCrl } from '@/network/pki/der/CrlDer';
import { pemToCert, pemToCrl, splitPemChain } from '@/network/pki/pem';
import { nameHash, oldNameHash } from './OpenSslCertificateText';
import { OPENSSL_DIRECTORY } from './OpenSslConfigFile';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { LIST_SEPARATOR } from './OpenSslInstallation';
import { parseCommandLine } from './OpenSslOptions';
import { REHASH_OPTIONS } from './UtilityOptionTables';

export interface RehashDirectory {
  list(directory: string): readonly string[] | null;
  read(path: string): string | null;
  linkTarget(path: string): string | null;
  removeLink(path: string): void;
  link(target: string, path: string): void;
  writable(directory: string): boolean;
}

export interface RehashOptions {
  readonly verbose: boolean;
  readonly keepLinks: boolean;
  readonly names: 'new' | 'old' | 'both';
}

type Kind = 'certificate' | 'CRL';

interface Entry { readonly filename: string; id: number; digest: string | null }
interface Bucket { readonly kind: Kind; readonly hash: string; needed: number; readonly entries: Entry[] }

const EXTENSION = /\.(pem|crt|cer|crl)$/i;
const HASH_LINK = /^([0-9a-f]{8})\.(r?)(\d*)$/i;
const TABLE_SIZE = 257;
const MOST_COLLISIONS = 256;
const UNNUMBERED = 0xffff;
const SUFFIXES: Readonly<Record<Kind, string>> = { certificate: '', CRL: 'r' };

class HashTable {
  private readonly buckets: Bucket[][] = Array.from({ length: TABLE_SIZE }, () => []);

  constructor(private readonly warn: (text: string) => void) {}

  add(kind: Kind, hash: string, filename: string, digest: string | null, id = UNNUMBERED): number {
    const slot = this.buckets[((kind === 'CRL' ? 1 : 0) + Number.parseInt(hash, 16)) % 0x100000000 % TABLE_SIZE];
    let bucket = slot.find((candidate) => candidate.kind === kind && candidate.hash === hash);
    if (bucket === undefined) {
      bucket = { kind, hash, needed: 0, entries: [] };
      slot.unshift(bucket);
    }
    if (digest !== null && bucket.entries.some((entry) => entry.digest === digest)) {
      this.warn(`rehash: warning: skipping duplicate ${kind} in ${filename}`);
      return 0;
    }
    let entry = bucket.entries.find((candidate) => candidate.filename === filename);
    if (entry === undefined) {
      if (bucket.needed >= MOST_COLLISIONS) {
        this.warn(`rehash: error: hash table overflow for ${filename}`);
        return 1;
      }
      entry = { filename, id: UNNUMBERED, digest: null };
      bucket.entries.push(entry);
    }
    entry.id = Math.min(entry.id, id);
    if (digest !== null && entry.digest === null) {
      entry.digest = digest;
      bucket.needed++;
    }
    return 0;
  }

  all(): readonly Bucket[] {
    return this.buckets.flat();
  }
}

interface HashedObject { readonly kind: Kind; readonly name: Uint8Array; readonly digest: string }

type Holding = Partial<Record<'certificate' | 'list' | 'key', string>>;

function holdingsOf(text: string): readonly Holding[] {
  const holdings: Holding[] = [];
  for (const block of splitPemChain(text)) {
    const label = /-----BEGIN ([^-]+)-----/.exec(block)![1];
    const slot = /^(X509 |TRUSTED )?CERTIFICATE$/.test(label) ? 'certificate' : label === 'X509 CRL' ? 'list' : label.endsWith('PRIVATE KEY') ? 'key' : null;
    if (slot === null) continue;
    if (holdings.length === 0 || holdings[holdings.length - 1][slot] !== undefined) holdings.push({});
    holdings[holdings.length - 1][slot] = block;
  }
  return holdings;
}

function hashedObject({ certificate, list }: Holding): HashedObject | 'unreadable' | null {
  if (certificate !== undefined) {
    const read = pemToCert(certificate);
    return read === null ? 'unreadable' : { kind: 'certificate', name: subjectNameDerOf(read), digest: bytesToHex(sha1(encodeCertificate(read))) };
  }
  if (list === undefined) return null;
  const read = pemToCrl(list);
  return read === null ? 'unreadable' : { kind: 'CRL', name: crlIssuerNode(read).raw, digest: bytesToHex(sha1(encodeCrl(read))) };
}

export function rehashDirectory(files: RehashDirectory, directory: string, options: RehashOptions): { stdout: string[]; stderr: string[]; errors: number } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const listed = files.list(directory);
  if (listed === null || !files.writable(directory)) return { stdout, stderr: [`Skipping ${directory}, can't write`], errors: 1 };
  const path = (name: string): string => `${directory}${directory === '' || directory.endsWith('/') ? '' : '/'}${name}`;
  const table = new HashTable((text) => stderr.push(text));
  const say = (text: string): void => { if (options.verbose) stdout.push(text); };
  let errors = 0;
  say(`Doing ${directory}`);
  for (const name of [...listed].sort()) {
    const link = HASH_LINK.exec(name);
    const target = link === null ? null : files.linkTarget(path(name));
    if (link !== null && target !== null) {
      errors += table.add(link[2] === '' ? 'certificate' : 'CRL', link[1].toLowerCase(), target, null, Number(link[3]));
      continue;
    }
    if (!EXTENSION.test(name)) continue;
    const text = files.read(path(name));
    if (text === null) {
      stderr.push(`rehash: error: skipping ${name}, cannot open file`);
      errors++;
      continue;
    }
    const holdings = holdingsOf(text);
    if (holdings.length !== 1) {
      stderr.push(`rehash: warning: skipping ${name},it does not contain exactly one certificate or CRL`);
      continue;
    }
    const object = hashedObject(holdings[0]);
    if (object === null) errors++;
    if (object === null || object === 'unreadable') continue;
    if (options.names !== 'old') errors += table.add(object.kind, nameHash(object.name), name, object.digest);
    if (options.names !== 'new') errors += table.add(object.kind, oldNameHash(object.name), name, object.digest);
  }
  for (const { kind, hash, needed, entries } of table.all()) {
    const taken = new Set(entries.map((entry) => entry.id).filter((id) => id < needed));
    const linkName = (id: number): string => `${hash}.${SUFFIXES[kind]}${id}`;
    let next = 0;
    for (const { filename, id, digest } of entries) {
      if (id < needed) say(`link ${filename} -> ${linkName(id)}`);
      else if (digest !== null) {
        while (taken.has(next)) next++;
        say(`link ${filename} -> ${linkName(next)}`);
        if (files.linkTarget(path(linkName(next))) !== null) files.removeLink(path(linkName(next)));
        files.link(filename, path(linkName(next)));
        taken.add(next);
      } else if (!options.keepLinks) {
        say(`unlink ${linkName(id)}`);
        files.removeLink(path(linkName(id)));
      }
    }
  }
  return { stdout, stderr, errors };
}

export function runRehash(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(REHASH_OPTIONS, argv);
  if (parsed.ok === false) return { ...parsed.result, exitCode: 0 };
  const { line } = parsed;
  const files = host.rehashFiles;
  if (files === undefined) return fail('Not available; use c_rehash script');
  const naming = line.lastOf(['compat', 'old']);
  const configured = host.environmentVariable?.('SSL_CERT_DIR') ?? null;
  const directories = line.rest.length > 0 ? line.rest
    : configured === null ? [`${OPENSSL_DIRECTORY}/certs`] : configured.split(LIST_SEPARATOR).filter((directory) => directory !== '');
  const results = directories.map((directory) => rehashDirectory(files, directory, {
    verbose: line.has('v'), keepLinks: line.has('n'), names: naming === 'compat' ? 'both' : naming === 'old' ? 'old' : 'new',
  }));
  return {
    output: results.flatMap((result) => result.stdout).join('\n'), stderr: results.flatMap((result) => result.stderr).join('\n'),
    exitCode: results.reduce((total, result) => total + result.errors, 0) % 256,
  };
}
