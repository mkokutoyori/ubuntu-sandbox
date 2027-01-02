import { fileTextOfWireString, wireStringOfFileText } from '@/crypto/encoding';
import { isValidIPv4 } from '@/network/core/ip';
import { parseCurlArgs } from '@/network/http/curl/CurlArgs';
import type { CurlHost } from '@/network/http/curl/CurlHost';
import { parseCurlUrl, performCurlRequest, startOperation, type CurlOutcome } from '@/network/http/curl/CurlTransfer';
import { performCurlFtp } from '@/network/http/curl/CurlFtp';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { AsaFirewall } from '../AsaFirewall';

export interface UrlCredentials { readonly user: string; readonly password: string }

export interface UrlExchange {
  readonly url: string;
  readonly credentials?: UrlCredentials;
  readonly activeMode?: boolean;
  readonly ascii?: boolean;
  readonly body?: string;
}

export interface UrlBrowse { readonly method: string; readonly url: string; readonly headers: readonly (readonly [string, string])[]; readonly body?: string }

export type UrlPage =
  | { readonly status: number; readonly reason: string; readonly headers: readonly (readonly [string, string])[]; readonly body: string }
  | { readonly failure: string };

export type UrlResult = { readonly content: string } | { readonly failure: string; readonly status?: number };

const ABSENT = 'No such file or directory';
const DENIED = 'Permission denied';
const FAILURES: Readonly<Record<number, string>> = Object.freeze({ 6: 'Unknown host', 7: 'Connection refused', 9: ABSENT, 19: ABSENT, 25: DENIED, 28: 'Timed out', 60: 'Certificate validation failed', 67: DENIED, 78: ABSENT });
const HTTP_FAILURES: Readonly<Record<number, string>> = Object.freeze({ 401: DENIED, 403: DENIED, 404: ABSENT });
const OTHER_FAILURE = 'Undefined error';
const FIRST_HTTP_ERROR = 400;
const BODY_FILE = 'body';

const failureOf = (outcome: CurlOutcome, scheme: string): string | undefined => {
  if (outcome.ok === false) return FAILURES[outcome.code] ?? OTHER_FAILURE;
  if (scheme === 'ftp' || outcome.statusCode < FIRST_HTTP_ERROR) return undefined;
  return HTTP_FAILURES[outcome.statusCode] ?? OTHER_FAILURE;
};

export class AsaUrlTransfer {
  constructor(private readonly fw: AsaFirewall, private readonly tcp: TcpStack = fw.getTcpStack()) {}

  async exchange({ url, credentials, activeMode = false, ascii = false, body }: UrlExchange): Promise<UrlResult> {
    const address = parseCurlUrl(url);
    const options = parseCurlArgs([
      '-H', 'User-Agent:', ...(credentials === undefined ? [] : ['-u', `${credentials.user}:${credentials.password}`]),
      ...(activeMode ? ['-P', '-'] : []), ...(ascii ? ['-B'] : []), ...(body === undefined ? [] : ['-T', BODY_FILE]), url,
    ]);
    if (address.ok === false || options.ok === false) return { failure: ABSENT };
    const host = this.host(body);
    const outcome = address.url.scheme === 'ftp'
      ? await performCurlFtp(host, address.url, options.options, body === undefined ? null : wireStringOfFileText(body), startOperation(host, options.options))
      : await performCurlRequest(host, address.url, options.options);
    const failure = failureOf(outcome, address.url.scheme);
    return failure !== undefined || outcome.ok === false ? { failure: failure ?? OTHER_FAILURE, status: outcome.ok ? outcome.statusCode : undefined } : { content: fileTextOfWireString(outcome.body) };
  }

  async browse({ method, url, headers, body }: UrlBrowse): Promise<UrlPage> {
    const address = parseCurlUrl(url);
    const options = parseCurlArgs([
      '-k', ...(method === 'HEAD' ? ['-I'] : ['-X', method]), ...headers.flatMap(([name, value]) => ['-H', `${name}: ${value}`]), ...(headers.some(([name]) => name === 'User-Agent') ? [] : ['-H', 'User-Agent:']),
      ...(body === undefined ? [] : ['--data-binary', `@${BODY_FILE}`]), url,
    ]);
    if (address.ok === false || options.ok === false) return { failure: ABSENT };
    const outcome = await performCurlRequest(this.host(body), address.url, options.options);
    if (outcome.ok === false) return { failure: FAILURES[outcome.code] ?? OTHER_FAILURE };
    return { status: outcome.statusCode, reason: outcome.reasonPhrase, headers: outcome.headers.map(({ name, value }) => [name, value] as const), body: outcome.body };
  }

  private host(body: string | undefined): CurlHost {
    const { fw } = this;
    return {
      resolveHostname: async (name) => (isValidIPv4(name) ? name : (await fw.addressBehind(name))?.toString() ?? null),
      tcpStack: () => this.tcp,
      interfaceAddress: (nameif) => fw.getInterfaceTable().get(fw.portNamed(nameif) ?? '')?.ip ?? null,
      ownsAddress: (address) => fw.getInterfaceTable().owningInterface(address) !== undefined,
      trustAnchors: () => fw.pki().peerVerifier().trustAnchors,
      readFile: (path) => (path === BODY_FILE ? body ?? null : null),
      writeFile: () => false,
    };
  }
}
