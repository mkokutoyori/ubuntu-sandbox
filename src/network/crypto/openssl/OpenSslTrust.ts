import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { pemToCertChain, pemToCrls } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { openFailed, printErrors, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { inputPem } from './OpenSslKeys';
import type { CommandLine } from './OpenSslOptions';

export interface TrustStore {
  readonly certificates: readonly X509Certificate[];
  readonly lists: readonly CertificateRevocationList[];
}

const EMPTY: TrustStore = { certificates: [], lists: [] };

const loadFileError = (reason: string, code: number, line: number): QueuedError => ({
  code, library: 'x509 certificate routines', routine: 'X509_load_cert_crl_file_ex', reason, file: '../crypto/x509/by_file.c', line,
});

const storeOfText = (text: string): TrustStore => ({ certificates: pemToCertChain(inputPem(text, 'CERTIFICATE')), lists: pemToCrls(text) });

function fileProblem(host: OpenSslHost, path: string): readonly QueuedError[] {
  const errno = host.readErrno(path);
  if (errno !== null) return [...openFailed(path, 'r', errno), loadFileError('system lib', 0x05880002, 228)];
  const { certificates, lists } = storeOfText(host.readFile(path) ?? '');
  return certificates.length + lists.length === 0 ? [loadFileError('no certificate or crl found', 0x05800088, 251)] : [];
}

function storeOfFile(host: OpenSslHost, path: string): Loaded<TrustStore> {
  const problem = fileProblem(host, path);
  return problem.length > 0 ? refused(withErrors(host, `Error loading file ${path}`, problem)) : loaded(storeOfText(host.readFile(path) ?? ''));
}

const storeOfDirectory = (host: OpenSslHost, path: string): TrustStore => host.certificateDirectory?.(path) ?? EMPTY;

function storeOfLocation(host: OpenSslHost, uri: string): TrustStore {
  const path = uri.replace(/^file:(\/\/)?/, '');
  return host.readErrno(path) === 'EISDIR' ? storeOfDirectory(host, path) : storeOfText(host.readFile(path) ?? '');
}

const joinedStores = (stores: readonly TrustStore[]): TrustStore =>
  ({ certificates: stores.flatMap(({ certificates }) => certificates), lists: stores.flatMap(({ lists }) => lists) });

export interface StoreLocations { readonly file?: string; readonly directory?: string; readonly location?: string }

export function storeFromLocations(host: OpenSslHost, { file, directory, location }: StoreLocations): Loaded<TrustStore> {
  const problem = file === undefined ? [] : fileProblem(host, file);
  if (problem.length > 0) return refused(printErrors(host, problem));
  return loaded(joinedStores([
    ...(file === undefined ? [] : [storeOfText(host.readFile(file) ?? '')]),
    ...(directory === undefined ? [] : [storeOfDirectory(host, directory)]), ...(location === undefined ? [] : [storeOfLocation(host, location)]),
  ]));
}

export function trustStoreFrom(host: OpenSslHost, line: CommandLine, explicitOnly = false): Loaded<TrustStore> {
  const [caFile, caPath, caStore] = [line.value('CAfile'), line.value('CApath'), line.value('CAstore')];
  const fromFile = caFile === undefined ? loaded(EMPTY) : storeOfFile(host, caFile);
  if (fromFile.ok === false) return fromFile;
  const byDefault = (): TrustStore => (explicitOnly || line.has('no-CApath') ? EMPTY : { certificates: host.trustAnchors?.() ?? [], lists: [] });
  const stores = [fromFile.value, caPath === undefined ? byDefault() : storeOfDirectory(host, caPath), ...(caStore === undefined ? [] : [storeOfLocation(host, caStore)])];
  return loaded(joinedStores(stores));
}

export function anchorsFrom(host: OpenSslHost, line: CommandLine): Loaded<readonly X509Certificate[]> {
  const store = trustStoreFrom(host, line);
  return store.ok === false ? store : loaded(store.value.certificates);
}
