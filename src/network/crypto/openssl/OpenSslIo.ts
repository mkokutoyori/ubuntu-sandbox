import { strerror } from '@/network/core/Errno';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { openFailed, withErrors } from './OpenSslErrorQueue';

export type FileMode = 'text' | 'binary';

export type Loaded<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export const loaded = <T>(value: T): Loaded<T> => ({ ok: true, value });
export const refused = (error: string): Loaded<never> => ({ ok: false, error });

export function readInputText(host: OpenSslHost, path: string | undefined, mode: FileMode = 'text'): Loaded<string> {
  if (path === undefined || path === '-') return loaded(host.stdin() ?? '');
  const errno = host.readErrno(path);
  if (errno !== null && errno !== 'EISDIR') {
    return refused(withErrors(host, `Can't open "${path}" for reading, ${strerror(errno)}`, openFailed(path, mode === 'text' ? 'r' : 'rb', errno)));
  }
  return loaded(host.readFile(path) ?? '');
}

export interface OutputTarget {
  readonly path: string | undefined;
  readonly mode: FileMode;
  readonly ownerOnly?: string;
}

export function finishWith(
  host: OpenSslHost, target: OutputTarget, content: string, stderr = '', exitCode = 0,
): OpenSslResult {
  if (target.path === undefined || target.path === '-') {
    return { output: content, stderr, exitCode, ...(target.mode === 'binary' ? { raw: true } : {}) };
  }
  const errno = host.writeErrno(target.path);
  if (errno !== null) {
    return fail(target.ownerOnly !== undefined
      ? `${target.ownerOnly}: Can't open "${target.path}" for writing, ${strerror(errno)}`
      : withErrors(host, `Can't open "${target.path}" for writing, ${strerror(errno)}`, openFailed(target.path, target.mode === 'text' ? 'w' : 'wb', errno)));
  }
  if (!host.writeFile(target.path, content, target.ownerOnly !== undefined)) return fail(`${target.path}: ${strerror('ENOSPC')}`);
  return { output: '', stderr, exitCode };
}
