import { sha256 } from '@/crypto/hash';
import { bytesToHex } from '@/crypto/encoding';
import { encodeCertificate, subjectNameDerOf } from '@/network/pki/der/X509Der';
import { pemToCertChain } from '@/network/pki/pem';
import { nameHash, oldNameHash } from './OpenSslCertificateText';

export interface RehashDirectory {
  list(directory: string): readonly string[] | null;
  read(path: string): string | null;
  isLink(path: string): boolean;
  removeLink(path: string): void;
  link(target: string, path: string): void;
  writable(directory: string): boolean;
}

export interface RehashOptions {
  readonly verbose: boolean;
  readonly keepLinks: boolean;
  readonly names: 'new' | 'old' | 'both';
}

const CERTIFICATE_FILE = /\.(pem|crt|cer|crl)$/i;
const HASH_LINK = /^[0-9a-f]{8}\.r?\d+$/;
const BUCKETS = 257;

export function rehashDirectory(files: RehashDirectory, directory: string, options: RehashOptions): { stdout: string[]; stderr: string[]; failed: boolean } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const names = files.list(directory);
  if (names === null || !files.writable(directory)) return { stdout, stderr: [`Skipping ${directory}, can't write`], failed: true };
  if (options.verbose) stdout.push(`Doing ${directory}`);
  const buckets = new Map<string, { fingerprint: string; name: string }[]>();
  const ordered = [...names].sort();
  if (!options.keepLinks) for (const name of ordered) if (HASH_LINK.test(name) && files.isLink(`${directory}/${name}`)) files.removeLink(`${directory}/${name}`);
  for (const name of ordered) {
    if (!CERTIFICATE_FILE.test(name)) continue;
    const certificates = pemToCertChain(files.read(`${directory}/${name}`) ?? '');
    if (certificates.length !== 1) {
      stderr.push(`rehash: warning: skipping ${name},it does not contain exactly one certificate or CRL`);
      continue;
    }
    const fingerprint = bytesToHex(sha256(encodeCertificate(certificates[0])));
    const subject = subjectNameDerOf(certificates[0]);
    const hashes = [...(options.names === 'old' ? [] : [nameHash(subject)]), ...(options.names === 'new' ? [] : [oldNameHash(subject)])];
    for (const hash of hashes) {
      const held = buckets.get(hash) ?? [];
      if (held.some((entry) => entry.fingerprint === fingerprint)) {
        stderr.push(`rehash: warning: skipping duplicate certificate in ${name}`);
        continue;
      }
      buckets.set(hash, [...held, { fingerprint, name }]);
    }
  }
  const bucketOf = (hash: string): number => Number.parseInt(hash, 16) % BUCKETS;
  for (const [hash, entries] of [...buckets].sort((a, b) => bucketOf(a[0]) - bucketOf(b[0]))) {
    entries.forEach(({ name }, index) => {
      if (options.verbose) stdout.push(`link ${name} -> ${hash}.${index}`);
      if (!files.isLink(`${directory}/${hash}.${index}`)) files.link(name, `${directory}/${hash}.${index}`);
    });
  }
  return { stdout, stderr, failed: false };
}
