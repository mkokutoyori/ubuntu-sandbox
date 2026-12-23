import type { CurlOptions } from './CurlArgs';
import type { CurlHost } from './CurlHost';
import type { CurlFailure, CurlOutcome, CurlUrl } from './CurlTransfer';
import { fileTextOfWireString, wireStringOfFileText } from '@/crypto/encoding';

const FILE_URL = /^file:(?:\/\/([^/?#]*))?(\/[^]*)?$/i;
const LOCAL_AUTHORITIES: ReadonlySet<string> = new Set(['', 'localhost', '127.0.0.1']);
const BAD_FILE_URL = 'curl: (3) URL rejected: Bad file:// URL';

export function isFileUrl(raw: string): boolean {
  return /^file:/i.test(raw);
}

export function parseFileUrl(raw: string): { ok: true; url: CurlUrl } | { ok: false; code: number; message: string } {
  const [, authority = '', path] = FILE_URL.exec(raw) ?? [];
  if (path === undefined || !LOCAL_AUTHORITIES.has(authority.toLowerCase())) return { ok: false, code: 3, message: BAD_FILE_URL };
  return { ok: true, url: { scheme: 'file', host: '', port: 0, path, effective: `file://${path}` } };
}

function localPath(url: CurlUrl): string {
  const typed = url.path.split(/[?#]/)[0];
  try {
    return decodeURIComponent(typed).replace(/^\/(?=[A-Za-z]:)/, '');
  } catch {
    return typed;
  }
}

function slice(body: string, range: string | null): string {
  const [, first = '', last = ''] = /^(\d*)-(\d*)$/.exec(range ?? '') ?? [];
  if (first === '' && last === '') return body;
  if (first === '') return body.slice(Math.max(0, body.length - Number(last)));
  return body.slice(Number(first), last === '' ? undefined : Number(last) + 1);
}

export function performCurlFile(host: CurlHost, url: CurlUrl, opts: CurlOptions, upload: string | null): CurlOutcome {
  const path = localPath(url);
  const trace = ['* Closing connection'];
  const failure = (code: number, reason: string): CurlFailure => ({
    ok: false, code, message: `curl: (${code}) ${reason}`, url, remoteIp: '', method: 'GET', numRedirects: 0, trace,
  });
  const served = (body: string, headers: ReadonlyArray<{ name: string; value: string }>): CurlOutcome => ({
    ok: true, url, remoteIp: '', localIp: '', localPort: 0, statusCode: 0, reasonPhrase: '', httpVersion: '',
    headers, body, method: opts.head ? 'HEAD' : 'GET', numRedirects: 0, trace,
  });
  if (opts.uploadFile !== null) {
    return host.writeFile(path, fileTextOfWireString(upload ?? '')) ? served('', []) : failure(23, `Can't open ${path} for writing`);
  }
  const status = host.fileStatus?.(path) ?? null;
  if (status?.kind === 'directory') return served('', []);
  const text = host.readFile(path);
  if (text === null) return failure(37, `Couldn't open file ${path}`);
  const body = wireStringOfFileText(text);
  const headers = [
    { name: 'Content-Length', value: String(body.length) }, { name: 'Accept-ranges', value: 'bytes' },
    ...(status === null ? [] : [{ name: 'Last-Modified', value: new Date(status.mtimeMs).toUTCString() }]),
  ];
  return served(slice(body, opts.range), headers);
}
