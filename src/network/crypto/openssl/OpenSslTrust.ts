import { pemToCertChain } from '@/network/pki/pem';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { openFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { inputPem } from './OpenSslKeys';
import type { CommandLine } from './OpenSslOptions';

const loadFileError = (reason: string, code: number, line: number): QueuedError => ({
  code, library: 'x509 certificate routines', routine: 'X509_load_cert_crl_file_ex', reason, file: '../crypto/x509/by_file.c', line,
});

function anchorFile(host: OpenSslHost, path: string): Loaded<readonly X509Certificate[]> {
  const errno = host.readErrno(path);
  if (errno !== null) {
    return refused(withErrors(host, `Error loading file ${path}`, [...openFailed(path, 'r', errno), loadFileError('system lib', 0x05880002, 228)]));
  }
  const certificates = pemToCertChain(inputPem(host.readFile(path) ?? '', 'CERTIFICATE'));
  return certificates.length === 0
    ? refused(withErrors(host, `Error loading file ${path}`, [loadFileError('no certificate or crl found', 0x05800088, 251)]))
    : loaded(certificates);
}

function storeAnchors(host: OpenSslHost, uri: string): readonly X509Certificate[] {
  const path = uri.replace(/^file:(\/\/)?/, '');
  return host.readErrno(path) === 'EISDIR' ? host.certificateDirectory?.(path) ?? [] : pemToCertChain(inputPem(host.readFile(path) ?? '', 'CERTIFICATE'));
}

export function anchorsFrom(host: OpenSslHost, line: CommandLine): Loaded<readonly X509Certificate[]> {
  const caFile = line.value('CAfile');
  const fromFile = caFile === undefined ? loaded<readonly X509Certificate[]>([]) : anchorFile(host, caFile);
  if (fromFile.ok === false) return fromFile;
  const caPath = line.value('CApath');
  const fromStore = line.value('CAstore');
  const directory = caPath !== undefined ? host.certificateDirectory?.(caPath) ?? [] : line.has('no-CApath') ? [] : host.trustAnchors?.() ?? [];
  return loaded([...fromFile.value, ...directory, ...(fromStore === undefined ? [] : storeAnchors(host, fromStore))]);
}
