import { simulationDate } from '@/network/core/SystemClock';

import { DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import { PathClock } from '@/network/core/time/PathClock';
import { DnsClass, RRType } from '@/network/dns/wire/RRType';
import { encodeDnsMessage } from '@/network/dns/wire/DnsMessageCodec';
import { cookieOption, EDNS_OPTION_COOKIE, EDNS_OPTION_NSID, EDNS_OPTION_TCP_KEEPALIVE, extendedRcodeOf, findOpt, nsidOption, tcpKeepaliveOption, tcpKeepaliveUnits } from '@/network/dns/wire/EdnsOptRecord';
import { CLIENT_COOKIE_LENGTH } from '@/network/dns/cookie/DnsCookie';
import { systemRandom } from '@/crypto/random';
import { cookieLine, parseCookieHex, readCookie, type CookieReading, type DigCookieSetting } from './DigCookie';
import { DigExit, digFatal, parseDigCommandLine, usesStream, type DigDisplay, type DigLookup, type DigSession } from './DigArguments';
import { EDNS_BADCOOKIE_RCODE, rcodeText, isIpLiteral } from '@/network/dns/compat/DnsWireCompat';
import type { DnsQueryFn, DnsQueryOptions } from '@/network/dns/compat/DnsWireCompat';
import type { DnsMessage } from '@/network/dns/wire/DnsMessage';
import { pemToCertChain, pemToPrivateKey } from '@/network/pki/pem';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type {
  ARecordData, NsRecordData, ResourceRecord, ResourceRecordData,
} from '@/network/dns/wire/ResourceRecord';
import { formatQuestionLine, formatRdata, formatRecordLine, formatRecordLinesMultiline, headerFlags, isDisplayableRecord } from './RecordFormat';
import { bindVersionOf } from '../../bind9/BindVersion';
import { nameserversToAsk, parseResolvConf, searchCandidates, type AddressFamilies } from '../../nss/ResolvConf';
import type { ResolvConfOptions } from '../../nss/ResolvConf';

const DEFAULT_EDNS_BUFFER = 1232;
const EXIT_NO_REPLY = 9;
const EXIT_BATCH_UNREADABLE = 8;

type DigInvocation = Omit<DigLookup, 'qtype' | 'qclass' | 'tcp'> & {
  readonly qtype: string;
  readonly qclass: number;
  readonly tcp: boolean;
  readonly serverName?: string;
  readonly otherServers: readonly string[];
  readonly short: boolean;
  readonly printsCommand: boolean;
  readonly greets: boolean;
  readonly search: boolean;
  readonly port: number | null;
  readonly timeoutSeconds: number;
  readonly typedArguments: string;
};

function digPort(invocation: DigInvocation): number {
  return invocation.port ?? (invocation.https !== null ? (invocation.https.plain ? 80 : 443) : invocation.tls ? 853 : 53);
}

function commandLines(invocation: DigInvocation, always = false): string[] {
  if (!invocation.greets || !(invocation.printsCommand || always)) return [];
  return [
    '',
    `; <<>> DiG ${bindVersionOf('dnsutils')} <<>>${invocation.typedArguments}`,
    ...(invocation.announcesServer ? ['; (1 server found)'] : []),
    ';; global options: +cmd',
  ];
}

function digDate(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = date.toUTCString().slice(0, 3);
  const month = date.toUTCString().slice(8, 11);
  return `${day} ${month} ${two(date.getUTCDate())} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} UTC ${date.getUTCFullYear()}`;
}

/** The one diagnostic dig writes to stderr when no server answered. */
export const DIG_NO_SERVERS = ';; no servers could be reached';

function noServersLine(invocation: DigInvocation, communications: readonly string[] = []): string {
  return [...communications, ...commandLines(invocation, true), DIG_NO_SERVERS].join('\n');
}

function shortOutput(answers: readonly ResourceRecord<ResourceRecordData>[]): string {
  return answers.filter(isDisplayableRecord).map(formatRdata).join('\n');
}

function transferOutput(invocation: DigInvocation, message: DnsMessage, elapsedMs: number): string {
  const lines: string[] = commandLines(invocation);
  const records = message.answers.filter(isDisplayableRecord);
  if (message.flags.rcode !== DnsRcode.NOERROR || records.length === 0) {
    lines.push('; Transfer failed.');
    return lines.join('\n');
  }
  lines.push(...recordLines(invocation.display, records));
  lines.push(`;; Query time: ${Math.round(elapsedMs)} msec`);
  lines.push(serverLine(invocation));
  lines.push(`;; WHEN: ${digDate(simulationDate())}`);
  lines.push(`;; XFR size: ${records.length} records (messages 1, bytes ${encodeDnsMessage(message).length})`);
  return lines.join('\n');
}

function recordLines(display: DigDisplay, records: readonly ResourceRecord<ResourceRecordData>[]): string[] {
  const columns = { ttl: display.ttl, units: display.ttlUnits, recordClass: display.recordClass };
  return display.multiline ? formatRecordLinesMultiline(records, columns) : records.map((record) => formatRecordLine(record, columns));
}

function pushSection(
  lines: string[],
  display: DigDisplay,
  title: string,
  shown: boolean,
  records: readonly ResourceRecord<ResourceRecordData>[],
): void {
  const displayable = records.filter(isDisplayableRecord);
  if (!shown || displayable.length === 0) return;
  if (display.comments) lines.push(`;; ${title} SECTION:`);
  lines.push(...recordLines(display, displayable));
  if (display.comments) lines.push('');
}

function transportName(invocation: DigInvocation): string {
  if (invocation.https !== null) {
    const base = invocation.https.plain ? 'HTTP' : 'HTTPS';
    return invocation.https.method === 'GET' ? `${base}-GET` : base;
  }
  return invocation.tls ? 'TLS' : invocation.tcp ? 'TCP' : 'UDP';
}

function serverLine(invocation: DigInvocation): string {
  return `;; SERVER: ${invocation.server}#${digPort(invocation)}(${invocation.serverName ?? invocation.server}) (${transportName(invocation)})`;
}

function fullOutput(invocation: DigInvocation, message: DnsMessage, elapsedMs: number, cookie: CookieReading | null = null): string {
  const { display } = invocation;
  const lines: string[] = commandLines(invocation);
  if (display.comments) {
    lines.push(
      ';; Got answer:',
      `;; ->>HEADER<<- opcode: QUERY, status: ${rcodeText(extendedRcodeOf(message))}, id: ${message.id}`,
      `;; flags: ${headerFlags(message)}; QUERY: ${message.questions.length}, ` +
        `ANSWER: ${message.answers.length}, AUTHORITY: ${message.authorities.length}, ` +
        `ADDITIONAL: ${message.additionals.length}`,
    );
    if (invocation.recurse && !message.flags.ra) {
      lines.push(';; WARNING: recursion requested but not available');
    }
    lines.push('');
    const opt = findOpt(message);
    if (opt) {
      const doFlag = opt.data.dnssecOk ? 'flags: do;' : 'flags:;';
      lines.push(';; OPT PSEUDOSECTION:', `; EDNS: version: ${opt.data.version}, ${doFlag} udp: ${opt.data.udpPayloadSize}`);
      for (const option of opt.data.options ?? []) {
        if (option.code === EDNS_OPTION_TCP_KEEPALIVE) {
          const keepaliveUnits = tcpKeepaliveUnits(message);
          if (keepaliveUnits !== null) lines.push(`; TCP KEEPALIVE: ${Math.floor(keepaliveUnits / 10)}.${keepaliveUnits % 10} secs`);
        } else if (option.code === EDNS_OPTION_NSID && option.data.length > 0) {
          lines.push(`; NSID: ${[...option.data].map(byte => `${byte.toString(16).padStart(2, '0')} `).join('')}("${[...option.data].map(byte => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '.')).join('')}")`);
        } else if (option.code === EDNS_OPTION_COOKIE) {
          const line = cookieLine(cookie ?? { verdict: null, warnings: [], received: option.data, nextCookie: null });
          if (line !== null) lines.push(line);
        }
      }
    }
  }
  if (display.question) {
    if (display.comments) lines.push(';; QUESTION SECTION:');
    for (const question of message.questions) lines.push(formatQuestionLine(question.qname, question.qclass, question.qtype));
    if (display.comments) lines.push('');
  }
  pushSection(lines, display, 'ANSWER', display.answer, message.answers);
  pushSection(lines, display, 'AUTHORITY', display.authority, message.authorities);
  pushSection(lines, display, 'ADDITIONAL', display.additional, message.additionals);
  if (display.stats) {
    lines.push(
      `;; Query time: ${invocation.microseconds ? `${Math.round(elapsedMs * 1000)} usec` : `${Math.round(elapsedMs)} msec`}`,
      serverLine(invocation),
      `;; WHEN: ${digDate(simulationDate())}`,
      `;; MSG SIZE  rcvd: ${encodeDnsMessage(message).length}`,
      '',
    );
  }
  return lines.join('\n');
}

const MAX_TRACE_HOPS = 8;

/**
 * Resolves a delegation's next-hop server address: prefer in-bailiwick glue
 * (additionals) exactly like a real resolver, and only fall back to an
 * out-of-band A query for the NS name when no glue was offered.
 */
async function resolveNsAddress(
  nsName: string,
  glue: readonly ResourceRecord<ResourceRecordData>[],
  referenceServer: string,
  query: DnsQueryFn,
  timeoutMs: number,
): Promise<string | null> {
  const normalized = nsName.endsWith('.') ? nsName.slice(0, -1) : nsName;
  const glued = glue.find(
    (rr): rr is ResourceRecord<ARecordData> =>
      rr.data.type === RRType.A && (rr.name.endsWith('.') ? rr.name.slice(0, -1) : rr.name) === normalized,
  );
  if (glued) return glued.data.address.toString();

  const response = await query(referenceServer, nsName, 'A', timeoutMs, { recursionDesired: true });
  const a = response?.answers.find((rr): rr is ResourceRecord<ARecordData> => rr.data.type === RRType.A);
  return a ? a.data.address.toString() : null;
}

/** Prints one `+trace` hop (the delegation or final answer received from one server) dig-trace style. */
function pushTraceHop(
  lines: string[], server: string, port: number, message: DnsMessage, elapsedMs: number,
): void {
  const records = (message.answers.length > 0 ? message.answers : message.authorities).filter(isDisplayableRecord);
  for (const rr of records) lines.push(formatRecordLine(rr));
  for (const rr of message.additionals.filter(isDisplayableRecord)) lines.push(formatRecordLine(rr));
  lines.push(
    `;; Received ${encodeDnsMessage(message).length} bytes from ${server}#${port}(${server}) in ` +
      `${Math.round(elapsedMs)} ms`,
  );
  lines.push('');
}

/**
 * `dig +trace`: walks the delegation chain hop by hop instead of asking a
 * single (possibly recursive) server for the final answer — mirroring real
 * `dig(1)`'s iterative trace mode. Built entirely on the same `DnsQueryFn`
 * transport as the rest of `dig` (no dependency on `RecursiveResolver`/
 * `EndHost`, which aren't reachable from this CLI-only module): each hop is
 * just another non-recursive query, exactly like a real iterative resolver
 * would send.
 */
async function traceOutput(invocation: DigInvocation, query: DnsQueryFn): Promise<string> {
  const lines: string[] = commandLines(invocation);
  const timeoutMs = invocation.timeoutSeconds * 1000;
  const port = invocation.port ?? 53;
  let server = invocation.server;

  const rootStartedAt = PathClock.now();
  const rootMessage = await query(server, '.', 'NS', timeoutMs, { recursionDesired: false, port: invocation.port });
  const rootElapsedMs = PathClock.now() - rootStartedAt;
  let nsRecords: ResourceRecord<NsRecordData>[] = [];
  let glue: readonly ResourceRecord<ResourceRecordData>[] = [];
  if (rootMessage && (rootMessage.answers.length > 0 || rootMessage.authorities.length > 0)) {
    pushTraceHop(lines, server, port, rootMessage, rootElapsedMs);
    nsRecords = [...rootMessage.answers, ...rootMessage.authorities]
      .filter((rr): rr is ResourceRecord<NsRecordData> => rr.data.type === RRType.NS);
    glue = rootMessage.additionals;
  }

  for (let hop = 0; hop < MAX_TRACE_HOPS; hop++) {
    if (nsRecords.length > 0) {
      let nextServer: string | null = null;
      for (const ns of nsRecords) {
        nextServer = await resolveNsAddress(ns.data.nsdname, glue, invocation.server, query, timeoutMs);
        if (nextServer) break;
      }
      if (!nextServer) {
        lines.push(';; connection timed out; no servers could be reached');
        return lines.join('\n');
      }
      server = nextServer;
    }

    const hopStartedAt = PathClock.now();
    const message = await query(
      server, invocation.domain, invocation.qtype, timeoutMs,
      { recursionDesired: false, port: invocation.port ?? undefined },
    );
    const hopElapsedMs = PathClock.now() - hopStartedAt;
    if (!message) {
      lines.push(';; connection timed out; no servers could be reached');
      return lines.join('\n');
    }
    pushTraceHop(lines, server, port, message, hopElapsedMs);

    if (message.answers.length > 0) return lines.join('\n');
    const referral = message.authorities.filter(
      (rr): rr is ResourceRecord<NsRecordData> => rr.data.type === RRType.NS,
    );
    if (referral.length === 0) return lines.join('\n');
    nsRecords = referral;
    glue = message.additionals;
  }
  return lines.join('\n');
}

const STREAM_FAILURE_TEXT: Readonly<Record<'refused' | 'alpn' | 'tls', string>> = {
  refused: 'connection refused',
  alpn: 'ALPN for HTTP/2 failed',
  tls: 'TLS error',
};

interface Exchange {
  readonly server: string;
  readonly bareFailure: boolean;
  readonly message: DnsMessage | null;
  readonly startedAt: number;
  readonly communications: readonly string[];
  readonly retriedOverTcp: boolean;
  readonly tlsFailure: string | null;
  readonly preamble: readonly string[];
  readonly cookie: CookieReading | null;
}

function withCookieOption(options: DnsQueryOptions, cookie: Uint8Array | null): DnsQueryOptions {
  if (cookie === null) return options;
  const kept = (options.ednsOptions ?? []).filter((option) => option.code !== EDNS_OPTION_COOKIE);
  return { ...options, ednsOptions: [...kept, cookieOption(cookie)] };
}

async function exchangeWith(invocation: DigInvocation, query: DnsQueryFn, options: DnsQueryOptions, clientCookie: Uint8Array | null): Promise<Exchange> {
  let { server } = invocation;
  let message: DnsMessage | null = null;
  let startedAt = PathClock.now();
  const communications: string[] = [];
  let refused = false;
  let answeredWithError = false;
  let bareFailure = false;
  let tlsFailure: string | null = null;
  const attemptOptions: DnsQueryOptions = {
    ...options,
    onTransportFailure: () => {
      refused = true;
      communications.push(`;; communications error to ${server}#${digPort(invocation)}: connection refused`);
    },
    onTlsVerifyFailure: (text) => { tlsFailure = text; },
    onStreamFailure: (failure) => {
      answeredWithError = true;
      const where = `${server}#${digPort(invocation)}`;
      if (failure === 'eof') {
        communications.push(`;; communications error to ${where}: end of file`);
        return;
      }
      bareFailure = true;
      communications.push(
        `;; Connection to ${where}(${server}) for ${invocation.domain} failed: ${STREAM_FAILURE_TEXT[failure]}.`,
        DIG_NO_SERVERS,
      );
    },
    onHttpFailure: () => {
      answeredWithError = true;
      communications.push(`;; communications error to ${server}#${digPort(invocation)}: failure`);
    },
  };
  const rotation = [...Array<string>(Math.max(1, invocation.tries)).fill(invocation.server), ...invocation.otherServers];
  for (const candidate of rotation) {
    server = candidate;
    startedAt = PathClock.now();
    refused = false;
    answeredWithError = false;
    message = await query(
      server, invocation.domain, invocation.qtype,
      invocation.timeoutSeconds * 1000, attemptOptions,
    );
    if (message || tlsFailure !== null) break;
    if (!refused && !answeredWithError) communications.push(`;; communications error to ${server}#${digPort(invocation)}: timed out`);
  }
  const preamble: string[] = [];
  if (!message) return { server, message, startedAt, communications, retriedOverTcp: false, tlsFailure, bareFailure, preamble, cookie: null };

  let sent = clientCookie;
  let reading: CookieReading | null = null;
  let seenBadCookie = false;
  let mode = attemptOptions;
  while (sent !== null) {
    reading = readCookie(message, sent);
    preamble.push(...reading.warnings);
    const accepted = reading.verdict === 'good' || reading.verdict === 'echoed';
    if (!(extendedRcodeOf(message) === EDNS_BADCOOKIE_RCODE && !mode.tcp && invocation.cookie.retryBadCookie && accepted)) break;
    if (invocation.cookie.showBadCookie) preamble.push(fullOutput(invocation, message, PathClock.now() - startedAt, reading));
    if (invocation.display.comments) preamble.push(`;; BADCOOKIE, retrying${seenBadCookie ? ' in TCP mode' : ''}.`);
    sent = reading.nextCookie;
    mode = withCookieOption({ ...mode, tcp: mode.tcp || seenBadCookie }, sent);
    seenBadCookie = true;
    startedAt = PathClock.now();
    const retried = await query(server, invocation.domain, invocation.qtype, invocation.timeoutSeconds * 1000, mode);
    if (retried === null) return { server, message: null, startedAt, communications, retriedOverTcp: false, tlsFailure, bareFailure, preamble, cookie: null };
    message = retried;
  }

  let retriedOverTcp = false;
  if (message.flags.tc && !options.tcp && !options.tls && !options.https && !invocation.ignoreTruncation) {
    const tcpOptions = withCookieOption({ ...options, tcp: true }, reading?.nextCookie ?? sent);
    const tcpMessage = await query(
      server, invocation.domain, invocation.qtype,
      invocation.timeoutSeconds * 1000, tcpOptions,
    );
    if (tcpMessage) {
      message = tcpMessage;
      retriedOverTcp = true;
      if (invocation.display.comments) preamble.push(';; Truncated, retrying in TCP mode.');
      if (sent !== null) {
        reading = readCookie(message, reading?.nextCookie ?? sent);
        preamble.push(...reading.warnings);
      }
    }
  }
  return { server, message, startedAt, communications, retriedOverTcp, tlsFailure, bareFailure, preamble, cookie: reading };
}

const COOKIE_DATA_LIMIT = 80;
const EXIT_BAD_COOKIE = 10;

function cookieFailure(setting: DigCookieSetting): string | null {
  if (!setting.send || setting.hex === null) return null;
  if (setting.hex.length >= COOKIE_DATA_LIMIT + 1) return 'dig: COOKIE data too large';
  return parseCookieHex(setting.hex) === null ? 'dig: isc_hex_decodestring: bad hex encoding' : null;
}

interface DigReply { readonly text: string; readonly exitCode: number }
const answered = (text: string): DigReply => ({ text, exitCode: 0 });
const unanswered = (text: string): DigReply => ({ text, exitCode: EXIT_NO_REPLY });

async function executeSingleQuery(
  invocation: DigInvocation, query: DnsQueryFn, searchList: ResolvConfOptions, tls: DigTlsContext, processCookie: Uint8Array,
): Promise<DigReply> {
  if (!invocation.server || !isIpLiteral(invocation.server)) return unanswered(noServersLine(invocation));

  if (invocation.trace) {
    const printed = await traceOutput(invocation, query);
    return printed.endsWith('no servers could be reached') ? unanswered(printed) : answered(printed);
  }

  if ((invocation.tlsCertFile === null) !== (invocation.tlsKeyFile === null)) return unanswered(TLS_IDENTITY_INCOMPLETE);
  const authentication = tlsAuthentication(invocation, tls);
  if (authentication === 'context') return unanswered(TLS_CONTEXT_FAILURE);
  const identity = tlsClientIdentity(invocation, tls);
  if (identity === 'context') return unanswered(TLS_CONTEXT_FAILURE);

  const failedCookie = cookieFailure(invocation.cookie);
  if (failedCookie !== null) throw new DigExit(EXIT_BAD_COOKIE, failedCookie);
  const clientCookie = invocation.cookie.send && invocation.edns
    ? (invocation.cookie.hex === null ? processCookie : parseCookieHex(invocation.cookie.hex))
    : null;
  const options: DnsQueryOptions = {
    recursionDesired: invocation.recurse,
    tcp: invocation.tcp,
    tls: invocation.tls && invocation.https === null,
    ...(invocation.https === null ? {} : { https: invocation.https }),
    ...(authentication === null ? { tlsVerify: false } : { tlsVerify: true, tlsAnchors: authentication.anchors, serverName: authentication.serverName }),
    ...(identity === null ? {} : { tlsClientIdentity: identity }),
    dnssecOk: invocation.dnssec,
    ...(invocation.keepalive || invocation.nsid || clientCookie !== null ? { ednsOptions: [...(invocation.nsid ? [nsidOption()] : []), ...(clientCookie !== null ? [cookieOption(clientCookie)] : []), ...(invocation.keepalive ? [tcpKeepaliveOption()] : [])] } : {}),
    udpPayloadSize: invocation.bufsize ?? (invocation.dnssec ? 4096 : !invocation.edns ? undefined : DEFAULT_EDNS_BUFFER),
    port: invocation.port ?? undefined,
    qclass: invocation.qclass,
  };
  const candidates = invocation.search ? searchCandidates(invocation.domain, searchList.search, searchList.ndots) : [invocation.domain];
  let asked = { ...invocation, domain: candidates[0] };
  let exchange = await exchangeWith(asked, query, options, clientCookie);
  for (let index = 1; index < candidates.length && exchange.message !== null && exchange.message.flags.rcode === DnsRcode.NXDOMAIN; index++) {
    asked = { ...invocation, domain: candidates[index] };
    exchange = await exchangeWith(asked, query, options, clientCookie);
  }
  asked = { ...asked, server: exchange.server };
  const { startedAt, retriedOverTcp } = exchange;
  const message = exchange.message;
  if (!message && exchange.tlsFailure !== null) {
    return unanswered(`;; TLS peer certificate verification for ${asked.server}#${digPort(asked)} failed: ${exchange.tlsFailure}`);
  }
  if (!message) return unanswered(exchange.bareFailure ? exchange.communications.join('\n') : noServersLine(asked, exchange.communications));
  if (asked.qtype === 'AXFR' || asked.qtype === 'IXFR') {
    const printed = transferOutput(asked, message, PathClock.now() - startedAt);
    return printed.endsWith('; Transfer failed.') ? unanswered(printed) : answered(printed);
  }
  if (asked.short) return answered([...exchange.communications, asked.display.answer ? shortOutput(message.answers) : ''].filter(Boolean).join('\n'));
  const printed = fullOutput(retriedOverTcp ? { ...asked, tcp: true } : asked, message, PathClock.now() - startedAt, exchange.cookie);
  return answered([...exchange.communications, ...exchange.preamble, printed].join('\n'));
}

export interface DigTlsContext {
  readonly readFile?: (path: string) => string | null;
  readonly systemAnchors?: () => readonly X509Certificate[];
}

const TLS_CONTEXT_FAILURE = ';; TLS context cannot be created';
const TLS_IDENTITY_INCOMPLETE = ';; both TLS client certificate and key file must be specified a the same time';

function tlsClientIdentity(invocation: DigInvocation, tls: DigTlsContext): NonNullable<DnsQueryOptions['tlsClientIdentity']> | 'context' | null {
  const secure = invocation.tls || invocation.https !== null;
  if (!secure || invocation.tlsCertFile === null || invocation.tlsKeyFile === null) return null;
  const certificates = pemToCertChain(tls.readFile?.(invocation.tlsCertFile) ?? '');
  const key = pemToPrivateKey(tls.readFile?.(invocation.tlsKeyFile) ?? '');
  if (certificates.length === 0 || key === null || !privateKeyPairsWith(certificates[0].publicKey, key)) return 'context';
  return { certificate: certificates[0], chain: certificates.slice(1), privateKey: key };
}

function tlsAuthentication(
  invocation: DigInvocation, tls: DigTlsContext,
): { anchors: readonly X509Certificate[]; serverName: string } | 'context' | null {
  const secure = invocation.tls || invocation.https !== null;
  if (!secure || (invocation.tlsCa === null && invocation.tlsHostname === null && invocation.tlsCertFile === null)) return null;
  const file = invocation.tlsCa?.file ?? null;
  let anchors: readonly X509Certificate[];
  if (file === null) {
    anchors = tls.systemAnchors?.() ?? [];
  } else {
    const text = tls.readFile?.(file) ?? null;
    anchors = text === null ? [] : pemToCertChain(text);
    if (anchors.length === 0) return 'context';
  }
  return { anchors, serverName: invocation.tlsHostname ?? invocation.serverName ?? invocation.server };
}

export interface DigResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface DigHost {
  readonly query: DnsQueryFn;
  readonly families?: AddressFamilies;
  readonly readFile?: (path: string) => string | null;
  readonly systemAnchors?: () => readonly X509Certificate[];
  readonly resolveServer?: (name: string) => Promise<string | null>;
  readonly processCookie?: Uint8Array;
}

async function reachableServer(lookup: DigLookup, transport: DigSession['transport'], host: DigHost, nameservers: readonly string[]): Promise<{ server: string; serverName?: string; otherServers: readonly string[] }> {
  const { server, serverGiven } = lookup;
  const usable = (address: string): boolean => transport === null || address.includes(':') === (transport === 6);
  const families = host.families ?? { ipv4: true, ipv6: true };
  if (!serverGiven) {
    const [first, ...otherServers] = nameserversToAsk(nameservers, { ipv4: transport !== 6 && families.ipv4, ipv6: transport !== 4 && families.ipv6 });
    return { server: first, otherServers };
  }
  if (server !== '' && isIpLiteral(server) && usable(server)) return { server, otherServers: [] };
  const address = server === '' || isIpLiteral(server) ? null : await host.resolveServer?.(server) ?? null;
  if (address === null || !usable(address)) throw digFatal(`couldn't get address for '${server}': not found`);
  return { server: address, serverName: server, otherServers: [] };
}

async function runCommandLine(args: readonly string[], shown: readonly string[], host: DigHost, cookie: Uint8Array, stderr: string[], out: string[], batched: boolean): Promise<number> {
  const { session, lookups, warnings } = parseDigCommandLine(args, '');
  stderr.push(...warnings);
  if (session.batchFile !== null && !batched) return runBatch(args, session.batchFile, host, cookie, stderr, out);
  const configured = parseResolvConf(host.readFile?.('/etc/resolv.conf') ?? '');
  const searchList = {
    ...configured,
    ...(session.searchDomain === null ? {} : { search: [session.searchDomain] }),
    ...(session.ndots === null ? {} : { ndots: session.ndots }),
  };
  const targets = [];
  for (const lookup of lookups) targets.push(await reachableServer(lookup, session.transport, host, configured.nameservers));
  let exitCode = 0;
  for (const [index, lookup] of lookups.entries()) {
    const reply = await executeSingleQuery({
      ...lookup, ...targets[index], qtype: lookup.qtype ?? 'A', qclass: lookup.qclass ?? DnsClass.IN, tcp: usesStream(lookup),
      short: session.short, printsCommand: session.printsCommand, greets: index === 0, search: session.searches || session.searchDomain !== null,
      port: session.port, timeoutSeconds: session.timeoutSeconds, typedArguments: shown.map((word) => ` ${word}`).join(''),
    }, host.query, searchList, { readFile: host.readFile, systemAnchors: host.systemAnchors }, cookie);
    out.push(reply.text);
    exitCode = Math.max(exitCode, reply.exitCode);
  }
  return exitCode;
}

async function runBatch(args: readonly string[], file: string, host: DigHost, cookie: Uint8Array, stderr: string[], out: string[]): Promise<number> {
  const content = host.readFile?.(file) ?? null;
  if (content === null) {
    stderr.push(`${file}: No such file or directory`, "dig: couldn't open specified batch file");
    return EXIT_BATCH_UNREADABLE;
  }
  let exitCode = 0;
  for (const line of content.split('\n').filter((text) => text.trim() !== '' && !/^[#;\r]/.test(text))) {
    const words = line.trim().split(/\s+/);
    exitCode = Math.max(exitCode, await runCommandLine([...args, ...words], [...args, ...words], host, cookie, stderr, out, true));
  }
  return exitCode;
}

export async function executeDig(args: readonly string[], host: DigHost): Promise<DigResult> {
  const stderr: string[] = [];
  const out: string[] = [];
  const settled = (exitCode: number): DigResult => ({ output: out.join('\n'), stderr: stderr.join('\n'), exitCode });
  try {
    return settled(await runCommandLine(args, args, host, host.processCookie ?? systemRandom(CLIENT_COOKIE_LENGTH), stderr, out, false));
  } catch (error) {
    if (!(error instanceof DigExit)) throw error;
    if (error.stdout !== '') out.push(error.stdout);
    if (error.stderr !== '') stderr.push(error.stderr);
    return settled(error.exitCode);
  }
}
