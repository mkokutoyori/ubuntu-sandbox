import { base64ToBytes } from '@/crypto/encoding';
import { parseDer } from '@/network/pki/der/Asn1';
import { decodeSubjectPublicKeyInfo } from '@/network/pki/der/X509Der';
import { configString, readConfiguration } from './OpenSslConfig';
import { openFailed, printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { OPENSSL_DIRECTORY } from './OpenSslConfigFile';

const DEFAULT_LOG_LIST = `${OPENSSL_DIRECTORY}/ct_log_list.cnf`;

const transparencyError = (reason: number, routine: string, text: string, line: number): QueuedError => ({
  code: 0x19000000 + reason, library: 'CT routines', routine, reason: text, file: '../crypto/ct/ct_log.c', line,
});

const INVALID_CONFIGURATION = transparencyError(0x6d, 'CTLOG_STORE_load_file', 'log conf invalid', 239);
const NO_SUCH_FILE: QueuedError = {
  code: 0x07000072, library: 'configuration file routines', routine: 'def_load', reason: 'no such file', file: '../crypto/conf/conf_def.c', line: 179,
};

function isPublicKey(base64: string): boolean {
  try { return decodeSubjectPublicKeyInfo(parseDer(base64ToBytes(base64.trim()))) !== null; } catch { return false; }
}

export function logListRefusal(host: OpenSslHost, path = DEFAULT_LOG_LIST): string | null {
  const errno = host.readErrno(path);
  if (errno !== null) return printErrors(host, [...openFailed(path, 'rb', errno), NO_SUCH_FILE, INVALID_CONFIGURATION]);
  const file = readConfiguration(host, 's_client', path);
  const enabled = file.ok ? configString(file.value, 'default', 'enabled_logs') : undefined;
  if (!file.ok || enabled === undefined) return printErrors(host, [INVALID_CONFIGURATION]);
  const problems = enabled.split(',').map((name) => name.trim()).filter((name) => name !== '').flatMap((name): readonly QueuedError[] => {
    const [description, key] = [configString(file.value, name, 'description'), configString(file.value, name, 'key')];
    if (description === undefined) return [transparencyError(0x6f, 'ctlog_new_from_conf', 'log conf missing description', 163)];
    if (key === undefined) return [transparencyError(0x70, 'ctlog_new_from_conf', 'log conf missing key', 169)];
    return isPublicKey(key) ? [] : [transparencyError(0x6e, 'CTLOG_new_from_base64_ex', 'log conf invalid key', 293)];
  });
  return problems.length === 0 ? null : printErrors(host, [...problems, INVALID_CONFIGURATION]);
}
