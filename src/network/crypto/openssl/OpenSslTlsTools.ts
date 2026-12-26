import { type X509Certificate } from '@/network/pki/X509Certificate';
import { pemToCertChain } from '@/network/pki/pem';
import { createCipherList } from '@/network/tls/legacy/cipherString';
import { isImplementedCipher, type TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';
import { parseArgs } from './OpenSslArgs';
import { strerror } from '@/network/core/Errno';
import { pemToPrivateKey } from './OpenSslKeys';
import { ok, fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';

function unreadable(host: OpenSslHost, path: string): string {
  return strerror(host.readErrno(path) ?? 'ENOENT');
}

export function runSServer(
  host: OpenSslHost, argv: readonly string[],
  options: { readonly interactive?: boolean; readonly print?: (line: string) => void } = {},
): OpenSslResult {
  const { opts } = parseArgs('s_server', argv);
  const accept = opts.get('-accept') ?? opts.get('-port') ?? '4433';
  const port = Number(typeof accept === 'string' ? accept.slice(accept.lastIndexOf(':') + 1) : NaN);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return fail(`Error parsing -accept argument ${String(accept)}`, 1);
  const certPath = typeof opts.get('-cert') === 'string' ? opts.get('-cert') as string : 'server.pem';
  const keyPath = typeof opts.get('-key') === 'string' ? opts.get('-key') as string : certPath;
  const certText = host.readFile(certPath);
  if (certText === null) return fail(`Can't open "${certPath}" for reading, ${unreadable(host, certPath)}`, 1);
  const chain = pemToCertChain(certText);
  const keyText = host.readFile(keyPath);
  if (keyText === null) return fail(`Can't open "${keyPath}" for reading, ${unreadable(host, keyPath)}`, 1);
  const privateKey = pemToPrivateKey(keyText);
  if (chain.length === 0 || privateKey === null) return fail('Error getting private key or certificate', 1);
  const mode = opts.has('-www') ? 'www' : opts.has('-WWW') ? 'WWW' : opts.has('-HTTP') ? 'HTTP' : null;
  if (mode === null && options.interactive !== true) {
    return fail('openssl: s_server: interactive mode reads application data from a terminal; use -www, -WWW or -HTTP', 1);
  }
  const forced = (['-tls1_3', '-tls1_2', '-tls1_1', '-tls1'] as const).find((flag) => opts.has(flag));
  const versionOf: Record<string, TlsProtocolVersion> = { '-tls1_3': '1.3', '-tls1_2': '1.2', '-tls1_1': '1.1', '-tls1': '1.0' };
  const protocols: readonly TlsProtocolVersion[] | undefined = forced ? [versionOf[forced]] : opts.has('-no_tls1_3') ? ['1.2'] : undefined;
  const cipherSpec = opts.get('-cipher');
  if (typeof cipherSpec === 'string') {
    const list = createCipherList(cipherSpec, { isAvailable: isImplementedCipher });
    if (list.ok === false) return fail(`Error setting cipher list\n${list.error}`, 1);
  }
  const root = (host.workingDirectory?.() ?? '.').replace(/\/+$/, '');
  let clientAuth: { anchors: X509Certificate[]; required: boolean } | undefined;
  if (opts.has('-Verify') || opts.has('-verify')) {
    const caPath = opts.get('-CAfile');
    if (typeof caPath !== 'string') return fail('Error: -Verify/-verify needs -CAfile to locate the trusted certificates', 1);
    const caText = host.readFile(caPath);
    if (caText === null) return fail(`Can't open "${caPath}" for reading, ${unreadable(host, caPath)}`, 1);
    clientAuth = { anchors: pemToCertChain(caText), required: opts.has('-Verify') };
  }
  if (mode === null) {
    const print = options.print ?? (() => undefined);
    const controller = host.serveTlsStream?.(port, {
      chain, privateKey, ...(clientAuth ? { clientAuth } : {}),
      ...(protocols ? { protocols } : {}), ...(typeof cipherSpec === 'string' ? { cipherList: cipherSpec } : {}),
    }, {
      accepted: () => undefined,
      data: (text) => { for (const line of text.replace(/\r?\n$/, '').split(/\r?\n/)) print(line); },
      closed: () => { print('shutting down SSL'); print('CONNECTION CLOSED'); print('ACCEPT'); },
    });
    if (controller === undefined) return fail('openssl: s_server: cannot listen on this host', 1);
    if (controller === false) return fail('bind: Address already in use\nbind:errno=98', 1);
    return { ...ok('Using default temp DH parameters\nACCEPT'), streamServer: controller };
  }
  const served = host.serveTls?.(port, {
    chain, privateKey, ...(clientAuth ? { clientAuth } : {}), ...(protocols ? { protocols } : {}), ...(typeof cipherSpec === 'string' ? { cipherList: cipherSpec } : {}),
  }, (method, target) => {
    if (mode === 'www') {
      return { status: 200, contentType: 'text/html', body: `<HTML><BODY BGCOLOR="#ffffff">\n<pre>\n\ns_server -accept ${port} -www \n</pre></BODY></HTML>\n` };
    }
    const path = decodeURIComponent(target.split('?')[0]).replace(/^\/+/, '');
    const content = method === 'GET' && !path.includes('..') ? host.readFile(`${root}/${path === '' ? 'index.html' : path}`) : null;
    return content === null
      ? { status: 404, contentType: 'text/plain', body: `Error opening '${path}'\n` }
      : { status: 200, contentType: 'text/plain', body: content };
  });
  if (served === undefined) return fail('openssl: s_server: cannot listen on this host', 1);
  if (served === false) return fail(`bind: Address already in use\nbind:errno=98`, 1);
  return ok('Using default temp DH parameters\nACCEPT');
}
