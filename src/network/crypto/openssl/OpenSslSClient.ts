import { fileTextToBytes, utf8ToBytes } from '@/crypto/encoding';
import { MAX_PORT, PortNumber } from '@/network/core/ports/PortNumber';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { connectErrno } from '@/network/tcp/types';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { nameStyleFrom, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { daneRecord, parsedDaneData, type DaneProblem, type DaneRecord } from '@/network/pki/validation/dane';
import type { PathParameters } from '@/network/pki/validation/PathValidation';
import { VERIFY_ERROR, type VerifyErrorCode } from '@/network/pki/validation/verificationErrors';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { LegacyPskClient } from '@/network/tls/legacy/LegacyHandshake';
import type { SslConfState } from '@/network/tls/legacy/sslConf';
import { isEllipticGroup, OPENSSL_DEFAULT_GROUPS } from '@/network/tls/keyExchange';
import type { TlsProtocolVersion } from '@/network/tls/legacy/legacyCipherSuites';
import { sslSessionFromPem, sslSessionToPem } from '@/network/tls/sslSession';
import { sslSessionToResumable } from '@/network/tls/sslSessionBridge';
import { START_TLS_PROTOCOLS, type StartTlsProtocol } from '@/network/tls/startTls';
import { HANDSHAKE_MESSAGE, type HandshakeTracer, type TraceEvent } from '@/network/tls/handshakeTrace';
import type { TlsProbeOptions, TlsProbeOutcome } from '@/network/tls/tlsPeerProbe';
import { PROTOCOL_VERSION_WIRE } from '@/network/tls/legacy/legacyCipherSuites';
import { resultOf } from './CommandSession';
import { engineMessage } from './OpenSslLibraryContext';
import { LOADABLE_ENGINES } from './OpenSslInstallation';
import { keyMismatchErrors, printErrors, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { loadCertificate, loadCertificates, loadPrivateKey } from './OpenSslKeys';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import {
  bindingRefused, briefReport, connectionRefused, connectionReport, handshakeErrors, isDnsName, lookupFailed, sessionOf, ticketReport,
  type PeerConnection, type ReportSettings,
} from './OpenSslSClientReport';
import { extendedCertificates, selectionAmong } from './ExtendedCertificates';
import { logListRefusal } from './TransparencyLogs';
import { ocspResponseText } from './OcspText';
import { parsedHostAndService, type HostAndService } from './OpenSslTarget';
import type { TrustStore } from './OpenSslTrust';
import { pathParametersFrom } from './OpenSslVerificationOptions';
import { HandshakeNarration, keyExchangeName } from './HandshakeNarration';
import { computedSchemes, encodedFormat, protocolNames, TlsCommand, VERSION_OPTIONS } from './TlsCommand';
import { ReportingVerifier } from './PeerVerification';
import { SClientDialogue, type Spoken } from './SClientDialogue';
import { builtChain, chainFromStore, configuredTls, type Credential } from './TlsContextOptions';
import { S_CLIENT_TABLE } from './TlsOptionTables';

export const DEFAULT_TLS_PORT = '4433';
const DATAGRAM_OPTIONS: ReadonlySet<string> = new Set(['dtls', 'dtls1', 'dtls1_2']);
const INTERNET_OPTIONS: ReadonlySet<string> = new Set(['4', '6', 'host', 'port', 'connect']);
const FRAGMENT_LENGTHS: readonly number[] = [512, 1024, 2048, 4096];
const MOST_ADDITIONAL_EXTENSIONS = 100;
const LARGEST_EXTENSION_TYPE = 0xffff;
const OWN_EXTENSIONS: ReadonlySet<number> = new Set([
  0, 1, 5, 10, 11, 12, 13, 14, 16, 21, 22, 23, 35, 41, 42, 43, 44, 45, 47, 49, 50, 51, 13172, 0xff01,
]);
const LARGEST_OCTET = 255;
const DANE_REASONS: Readonly<Record<DaneProblem, number>> = {
  'bad certificate': 180, 'bad certificate usage': 184, 'bad digest length': 192, 'bad matching type': 200, 'bad public key': 201, 'bad selector': 202,
};
const RECONNECTIONS = 5;
const FIRST_DESCRIPTOR = 3;
const DEFAULT_EXPORT_LENGTH = 20;

export interface TlsToolOptions { readonly interactive?: boolean; readonly print?: (line: string) => void }

interface Destination {
  readonly name: string | null;
  readonly address: string;
  readonly port: number;
}

interface Context {
  readonly configuration: SslConfState;
  readonly parameters: PathParameters;
  readonly style: NamePrintingStyle;
  readonly store: TrustStore;
  readonly credential: Credential | null;
  readonly offered: TlsProbeOptions;
  readonly versions: readonly TlsProtocolVersion[];
}

const NAMELESS = "Can't use SSL_get_servername";

class ClientCommand extends TlsCommand {
  private output = '';
  private interleaved = '';
  private saidBefore = 0;
  private selectionErrors: readonly QueuedError[] = [];
  private narration: HandshakeNarration | null = null;
  private tracer: HandshakeTracer | null = null;
  private arrivals: readonly TraceEvent[] = [];
  private followed: Spoken[] | null = null;
  private pskLines: readonly string[] = [];

  constructor(host: OpenSslHost, line: CommandLine, private readonly interactive: boolean) { super(host, line, 's_client'); }

  run(): OpenSslResult {
    this.refuseContradictions();
    const target = this.target();
    const proxy = this.proxyTarget(target);
    const source = this.source();
    const context = this.context();
    if (this.line.has('unix')) return this.answered(this.unixRefusal(this.line.value('unix')!));
    const destination = this.destination(proxy ?? target);
    if ('stderr' in destination) return this.answered(destination);
    return this.connected(destination, target, context, source, proxy !== null);
  }

  private get quiet(): boolean { return (this.line.has('quiet') || this.line.has('brief')) && !this.line.has('debug'); }


  private print(...lines: readonly string[]): void {
    if (this.quiet || lines.length === 0) return;
    this.write(`${lines.join('\n')}\n`);
  }

  private write(text: string): void {
    this.syncNotices();
    this.output += text;
    this.interleaved += text;
  }

  private syncNotices(): void {
    const fresh = this.messages.slice(this.saidBefore);
    this.saidBefore = this.messages.length;
    this.interleaved += fresh.map((text) => `${text}\n`).join('');
  }

  private answered(result: OpenSslResult): OpenSslResult {
    return { ...result, stderr: [...this.messages, ...(result.stderr === '' ? [] : [result.stderr])].join('\n') };
  }

  private concluded(exitCode: number, extra: Partial<OpenSslResult> = {}): OpenSslResult {
    this.syncNotices();
    return { output: this.output, stderr: this.messages.join('\n'), exitCode, interleaved: this.interleaved.replace(/\n$/, ''), ...extra };
  }

  private refuseContradictions(): void {
    const { line } = this;
    let family: 'inet' | 'unix' | null = null;
    let [protocols, exclusions] = [0, 0];
    for (const [name, value] of line.inOrder()) {
      if (family === 'unix' && INTERNET_OPTIONS.has(name)) this.refuse('s_client: Intermixed protocol flags (unix and internet domains)');
      if (family === 'inet' && name === 'unix') this.refuse('s_client: Intermixed protocol flags (internet and unix domains)');
      if (INTERNET_OPTIONS.has(name)) family = 'inet';
      if (name === 'unix') family = 'unix';
      if ((name in VERSION_OPTIONS || DATAGRAM_OPTIONS.has(name)) && ++protocols > 1) this.refuse('Cannot supply multiple protocol flags');
      if (/^no_(ssl3|tls1(_[123])?)$/.test(name)) exclusions++;
      if (protocols === 1 && exclusions > 0) this.refuse("Cannot supply both a protocol flag and '-no_<prot>'");
      this.readOption(name, value);
    }
    if (line.rest.length === 1 && line.has('connect')) this.usage('s_client: cannot provide both -connect option and target parameter');
    if (line.rest.length > 1) this.usage();
    if (line.values('4').length + line.values('6').length >= 2) this.usage("s_client: Can't use both -4 and -6");
    if (line.has('noservername') && line.has('servername')) this.usage("s_client: Can't use -servername and -noservername together");
    if (line.has('noservername') && line.has('dane_tlsa_domain')) this.usage("s_client: Can't use -dane_tlsa_domain and -noservername together");
    if (line.has('tls1_3') && line.has('nextprotoneg')) this.usage('Cannot supply -nextprotoneg with TLSv1.3');
  }

  private usage(...texts: readonly string[]): never {
    return this.refuse(...texts, 's_client: Use -help for summary.');
  }

  private readOption(name: string, value: string): void {
    const given = this.line.inOrder();
    const index = given.findIndex((entry) => entry[0] === name && entry[1] === value);
    const quietBefore = given.slice(0, index).some(([earlier]) => earlier === 'quiet' || earlier === 'brief');
    if (name === 'verify' && !quietBefore) this.say(`verify depth is ${Number(value)}`);
    if (name === 'nameopt' && nameStyleFrom([value]) === null) this.refuse();
    if (name === 'ssl_client_engine') {
      this.say(engineMessage(this.host, value));
      if (!LOADABLE_ENGINES.has(value)) this.usage('Error getting client auth engine');
    }
    if (name === 'srp_strength') this.say(`SRP minimal length for N is ${Number(value)}`);
    if (name === 'psk' && !/^[0-9A-Fa-f]*$/.test(value)) this.refuse(`Not a hex number '${value}'`);
    if (name === 'starttls' && !(START_TLS_PROTOCOLS as readonly string[]).includes(value)) {
      this.refuse('s_client: Value must be one of:', ...START_TLS_PROTOCOLS.map((protocol) => `\t${protocol}`));
    }
    if (name === 'maxfraglen' && !FRAGMENT_LENGTHS.includes(Number(value))) {
      this.refuse(`s_client: Max Fragment Len ${Number(value)} is out of permitted valuess_client: Use -help for summary.`);
    }
    if (name === 'msgfile') this.openMessageFile(value);
  }

  private target(): HostAndService {
    const { line } = this;
    const service = line.value('port') ?? DEFAULT_TLS_PORT;
    const text = line.value('connect') ?? line.rest[0];
    if (text === undefined) return { host: line.value('host') ?? null, service };
    const parsed = parsedHostAndService(text);
    if (parsed === null) return this.refuse('s_client: -connect argument or target parameter malformed or ambiguous');
    return { host: parsed.host, service: parsed.service ?? (/:$/.test(text) ? null : service) };
  }

  private proxyTarget(target: HostAndService): HostAndService | null {
    const text = this.line.value('proxy');
    if (text === undefined) return null;
    if (target.host === null || target.service === null) this.usage('s_client: -proxy requires use of -connect or target parameter');
    const parsed = parsedHostAndService(text) ?? this.refuse('s_client: -proxy argument malformed or ambiguous');
    return { host: parsed.host, service: parsed.service ?? target.service };
  }

  private source(): HostAndService | null {
    const text = this.line.value('bind');
    return text === undefined ? null : parsedHostAndService(text) ?? this.refuse('s_client: -bind argument parameter malformed or ambiguous');
  }

  private context(): Context {
    const { line, host } = this;
    if (line.has('unix') && [...DATAGRAM_OPTIONS].some((name) => line.has(name))) this.refuse("Can't use unix sockets and datagrams together");
    const parameters = this.obtained(pathParametersFrom(line, host.now()));
    const style = this.nameStyle();
    if (line.has('nextprotoneg') && protocolNames(line.value('nextprotoneg')!) === null) this.refuse('Error parsing -nextprotoneg argument');
    const passPhrase = this.secret('pass', 'Error getting private key password');
    if (this.secret('proxy_pass', 'Error getting proxy password') !== null && !line.has('proxy_user')) {
      this.refuse('Error: Must specify proxy_user with proxy_pass');
    }
    const certificates = this.ownCertificates(passPhrase);
    const lists = this.revocationLists();
    const extended = this.obtained(extendedCertificates(host, line));
    this.secret('srppass', 'Error getting password');
    const configuration = this.obtained(configuredTls(host, line, false));
    this.refuseSizes();
    const verificationStore = this.storeNamed('verifyCA', 'Error loading store locations');
    const chainStore = this.storeNamed('chainCA', 'Error loading store locations');
    const authorities = line.has('requestCAfile') ? this.authorities(line.value('requestCAfile')!) : [];
    const offered = this.sessionOffer();
    this.refuseProfiles();
    const alpn = line.has('alpn') ? protocolNames(line.value('alpn')!) ?? this.refuse('Error parsing -alpn argument') : null;
    const extensions = this.additionalExtensions();
    if (this.validatesTransparency) this.refuseLogList();
    const store = this.trustStore();
    const usedStore = verificationStore ?? store;
    const credential = certificates === null ? null : this.credential(certificates, chainStore ?? store);
    if (line.has('keylogfile')) this.openKeyLog(line.value('keylogfile')!);
    if (line.has('psk') && line.has('debug')) this.print('PSK key given, setting client callback');
    const versions = this.versions(configuration);
    const dane = this.daneRecords();
    const selection = extended.length === 0 ? {} : { selectClientCertificate: selectionAmong(host, extended, chainStore ?? store, style, (...lines) => this.say(...lines), (errors) => { this.selectionErrors = errors; }) };
    return {
      configuration, style, parameters: { ...parameters, ...dane }, credential, versions, store: { certificates: usedStore.certificates, lists: [...usedStore.lists, ...lists] },
      offered: {
        ...offered, ...(alpn === null ? {} : { alpn }), ...selection, ...(authorities.length === 0 ? {} : { certificateAuthorities: authorities }),
        ...(extensions.length === 0 ? {} : { additionalExtensions: extensions }), ...(line.has('fallback_scsv') ? { sendsFallbackSignal: true } : {}),
      },
    };
  }

  private ownCertificates(passPhrase: string | null): { leaf: X509Certificate; key: Credential['privateKey']; chain: readonly X509Certificate[] | null } | null {
    const { line, host } = this;
    const [certificatePath, keyPath] = [line.value('cert'), line.value('key') ?? line.value('cert')];
    const key = keyPath === undefined ? null : this.obtained(loadPrivateKey(host, keyPath, passPhrase, 'client certificate private key', encodedFormat(line.value('keyform'))));
    const leaf = certificatePath === undefined ? null : this.obtained(loadCertificate(host, certificatePath, 'client certificate', encodedFormat(line.value('certform'))));
    const chain = line.has('cert_chain') ? this.obtained(loadCertificates(host, line.value('cert_chain'), 'client certificate chain')) : null;
    return key === null || leaf === null ? null : { leaf, key, chain };
  }

  private credential({ leaf, key, chain }: NonNullable<ReturnType<ClientCommand['ownCertificates']>>, store: TrustStore): Credential {
    if (publicKeyOf(key).material !== leaf.publicKey.material) this.refuse(withErrors(this.host, 'error setting private key', keyMismatchErrors(leaf.publicKey, key)));
    if (this.line.has('build_chain')) {
      return { chain: [leaf, ...this.obtained(builtChain(this.host, leaf, chain === null ? store.certificates : [...chain, leaf]))], privateKey: key };
    }
    return { chain: [leaf, ...(chain ?? chainFromStore(this.host, leaf, store))], privateKey: key };
  }

  private get validatesTransparency(): boolean {
    return this.line.lastOf(['ct', 'noct']) === 'ct';
  }

  private refuseLogList(): void {
    const refusal = logListRefusal(this.host, this.line.value('ctlogfile'));
    if (refusal !== null) this.refuse(refusal);
  }

  private additionalExtensions(): readonly number[] {
    const types: number[] = [];
    for (const text of (this.line.value('serverinfo')?.split(',') ?? []).slice(0, MOST_ADDITIONAL_EXTENSIONS)) {
      const type = Number.parseInt(text, 10) || 0;
      if (type < 0 || type > LARGEST_EXTENSION_TYPE || types.includes(type) || OWN_EXTENSIONS.has(type)) {
        this.say(`Warning: Unable to add custom extension ${type >>> 0}, skipping`);
      } else types.push(type);
    }
    return types;
  }

  private sessionOffer(): TlsProbeOptions {
    const externalPsk = this.externalPsk();
    return { ...(externalPsk === null ? {} : { externalPsk }), ...(this.line.has('psk') ? { legacyPsk: this.legacyPsk() } : {}), ...this.earlierSession() };
  }

  private legacyPsk(): LegacyPskClient {
    return {
      answer: (hint) => {
        const [identity, key] = [this.pskIdentity, this.pskKeyHex];
        this.pskLines = [
          'psk_client_cb', hint === null ? 'NULL received PSK identity hint, continuing anyway' : `Received PSK identity hint '${hint}'`,
          `created identity '${identity}' len=${utf8ToBytes(identity).length}`, `created PSK len=${key.length / 2}`,
        ];
        return { identity, key };
      },
    };
  }

  private earlierSession(): TlsProbeOptions {
    const text = this.sessionText('sess_in', "Can't open session file", "Can't open session file");
    if (text === null) return {};
    const resumable = sslSessionToResumable(sslSessionFromPem(text)!);
    if (resumable.kind === 'unsupported') return this.refuse(`Can't set session\n${resumable.reason}`);
    if (resumable.kind === 'legacy') return { legacySession: resumable.session };
    const early = this.line.value('early_data');
    if (early === undefined || (resumable.ticket.maxEarlyDataSize ?? 0) === 0) return { resumptionTicket: resumable.ticket };
    const errno = this.host.readErrno(early);
    if (errno !== null) return this.refuse('Cannot open early data file');
    return { resumptionTicket: resumable.ticket, earlyData: fileTextToBytes(this.host.readFile(early) ?? '') };
  }

  private daneRecords(): Pick<PathParameters, 'dane' | 'host'> {
    const { line } = this;
    const domain = line.value('dane_tlsa_domain');
    const given = line.values('dane_tlsa_rrdata');
    if (domain === undefined) return given.length === 0 ? {} : this.refuse('s_client: DANE TLSA authentication requires the -dane_tlsa_domain option.');
    if (given.length === 0) this.refuse('s_client: DANE TLSA authentication requires at least one -dane_tlsa_rrdata option.');
    const records = given.map((text) => this.daneRecord(text)).filter((record) => record !== null);
    if (records.length === 0) this.refuse('s_client: Failed to import any TLSA records.');
    return { dane: { records, checksEndEntityName: !line.has('dane_ee_no_namechecks') }, host: domain };
  }

  private daneRecord(text: string): DaneRecord | null {
    const unreadable = (field: string): null => {
      this.say(`s_client: warning: bad TLSA ${field} field in: ${text}`);
      return null;
    };
    const numbers: number[] = [];
    let rest = text;
    for (const field of ['usage', 'selector', 'mtype']) {
      const [whole, digits] = /^\s*([+-]?\d+)\s+/.exec(rest) ?? [];
      if (whole === undefined || Number(digits) < 0 || Number(digits) > LARGEST_OCTET) return unreadable(field);
      numbers.push(Number(digits));
      rest = rest.slice(whole.length);
    }
    const data = parsedDaneData(rest);
    if (data === null) return unreadable('data');
    const record = daneRecord(numbers[0], numbers[1], numbers[2], data);
    if (typeof record !== 'string') return record;
    this.say(printErrors(this.host, [{
      code: 0x0a000000 + DANE_REASONS[record], library: 'SSL routines', routine: 'dane_tlsa_add', reason: `dane tlsa ${record}`, file: '../ssl/ssl_lib.c', line: 310,
    }]), `s_client: warning: unusable TLSA rrdata: ${text}`);
    return null;
  }

  private unixRefusal(path: string): OpenSslResult {
    const errno = this.host.readErrno(path);
    return connectionRefused(this.host, errno === 'ENOENT' || errno === 'EACCES' ? errno : 'ECONNREFUSED');
  }

  private destination({ host: name, service }: HostAndService): Destination | OpenSslResult {
    const address = name === null ? '127.0.0.1' : this.resolved(name);
    if (address === null) return lookupFailed(this.host, (name !== null ? this.host.lookupFailure?.(name) : undefined) ?? 'Name or service not known');
    const wrongFamily = IPAddress.tryParse(address) === null ? this.line.has('4') : this.line.has('6');
    if (wrongFamily) return lookupFailed(this.host, 'Address family for hostname not supported');
    const port = service === null ? 0 : /^\d+$/.test(service) ? Number(service) : this.host.servicePort?.(service) ?? null;
    if (port === null || port > MAX_PORT) return lookupFailed(this.host, 'Servname not supported for ai_socktype');
    return { name, address, port };
  }

  private resolved(name: string): string | null {
    return IPAddress.tryParse(name) !== null || IPv6Address.tryParse(name) !== null ? name : this.host.resolveHost(name);
  }

  private serverName(target: HostAndService): string | undefined {
    if (this.line.has('noservername')) return undefined;
    const given = this.line.value('servername');
    if (given !== undefined) return given;
    if (this.line.has('dane_tlsa_domain')) return this.line.value('dane_tlsa_domain');
    if (target.host === null) return 'localhost';
    return this.line.has('proxy') || isDnsName(target.host) ? target.host : undefined;
  }

  private verifier({ store, parameters, style }: Context): ReportingVerifier {
    const depth = this.line.value('verify');
    return new ReportingVerifier(store, this.listsFor(store), parameters, {
      quiet: this.line.has('verify_quiet') || this.line.has('brief'), depth: depth === undefined ? null : Number(depth),
      stopsOnError: this.line.has('verify_return_error'), style, say: (...lines) => this.say(...lines),
    });
  }

  private probeOptions(target: HostAndService, context: Context, serverName: string | undefined): TlsProbeOptions {
    const { line } = this;
    const { configuration, offered, credential } = context;
    const [startTls, fragment, sendLimit] = [line.value('starttls'), this.numberOf('maxfraglen'), this.numberOf('max_send_frag')];
    const resumed = offered.resumptionTicket !== undefined ? ['1.3' as const] : offered.legacySession !== undefined ? [offered.legacySession.state.version] : null;
    return {
      ...offered, versions: resumed ?? context.versions, ...(serverName === undefined ? {} : { servername: serverName }),
      ...(configuration.cipherString === null ? {} : { cipherList: configuration.cipherString }),
      ...(configuration.tls13Ciphersuites === null ? {} : { tls13Ciphersuites: configuration.tls13Ciphersuites }),
      signatureSchemes: configuration.signatureSchemes ?? computedSchemes(configuration.cipherString),
      ...(configuration.clientSignatureSchemes === null ? {} : { clientSignatureSchemes: configuration.clientSignatureSchemes }),
      ...(configuration.recordPadding === 0 ? {} : { recordPadding: configuration.recordPadding }),
      ...(configuration.middleboxCompat ? { middleboxCompatibility: true } : {}),
      supportedGroups: (configuration.groups ?? OPENSSL_DEFAULT_GROUPS).filter((group) => (resumed ?? context.versions).includes('1.3') || isEllipticGroup(group)),
      opensslHello: true, ...(configuration.pskWithoutDhe ? { allowPskWithoutDhe: true } : {}), encryptThenMac: configuration.encryptThenMac,
      ...(configuration.sessionTicket === false ? { offersSessionTicket: false } : {}),
      ...(line.has('legacy_server_connect') || line.has('legacy_renegotiation') ? { allowsUnsafeLegacyRenegotiation: true } : {}),
      ...(line.has('status') || this.validatesTransparency ? { requestStatus: true } : {}), ...(credential === null ? {} : { clientCredential: credential }),
      ...(fragment === null ? {} : { maxFragmentLength: fragment }), ...(sendLimit === null ? {} : { maxSendFragment: sendLimit }),
      ...(line.has('proxy') ? { proxy: this.tunnel(target) }
        : startTls === undefined ? {} : { startTls: { protocol: startTls as StartTlsProtocol, host: target.host ?? '', ...this.mailName() } }),
      ...(line.has('keymatexport') ? { exporter: this.exporter()! } : {}),
      ...(line.has('keylogfile') ? { keyLog: (entry) => this.logKey(entry) } : {}),
      ...(this.traces ? { traces: true } : {}),
      abortsOnUntrustedPeer: line.has('verify') || line.has('verify_return_error'), keepOpen: true,
    };
  }

  private mailName(): { readonly name?: string } {
    const option = this.line.lastOf(['name', 'xmpphost']);
    return option === undefined ? {} : { name: this.line.value(option)! };
  }

  private tunnel({ host, service }: HostAndService): NonNullable<TlsProbeOptions['proxy']> {
    const [user, password] = [this.line.value('proxy_user'), this.secret('proxy_pass', '')];
    return { host: host!, port: service!, program: 's_client', ...(user === undefined ? {} : { user }), ...(password === null ? {} : { password }) };
  }

  private exporter(): ReportSettings['exporter'] {
    const label = this.line.value('keymatexport');
    return label === undefined ? undefined : { label, length: this.numberOf('keymatexportlen') ?? DEFAULT_EXPORT_LENGTH };
  }

  private sourceOptions(source: HostAndService | null): TlsProbeOptions | OpenSslResult {
    if (source === null) return {};
    const text = source.host === null ? null : this.resolved(source.host);
    if (source.host !== null && (text === null || this.host.ownsAddress?.(text) === false)) return bindingRefused(this.host);
    const address = text === null ? null : IPAddress.tryParse(text) ?? IPv6Address.tryParse(text);
    const port = source.service === null ? null : PortNumber.tryParse(source.service);
    return { source: { ...(address === null ? {} : { address }), ...(port === null ? {} : { port }) } };
  }

  private connected(destination: Destination, target: HostAndService, context: Context, source: HostAndService | null, tunnelled: boolean): OpenSslResult {
    const serverName = this.serverName(target);
    const local = this.sourceOptions(source);
    if ('stderr' in local) return this.answered(local);
    const options = { ...this.probeOptions(target, context, serverName), ...local };
    const settings: ReportSettings = { style: context.style, showsCertificates: this.line.has('showcerts'), validatesTransparency: this.validatesTransparency, exporter: this.exporter() };
    const attempts = this.line.has('reconnect') ? RECONNECTIONS + 1 : 1;
    let connection: PeerConnection | null = null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (connection !== null) this.print('drop connection and then reconnect');
      if (connection !== null) {
        connection.outcome.channel?.shutdown();
        this.narration?.continued(this.tracer!.drain());
      }
      const earlier: TlsProbeOptions = connection === null ? {} : this.resumption(connection);
      const next: PeerConnection | OpenSslResult = this.attempt(destination, context, { ...options, ...earlier }, serverName, connection);
      if ('stderr' in next) return this.answered(next);
      connection = next;
      if (connection.outcome.completed !== true) return this.failed(connection, settings, attempt === 0);
      if (this.line.has('brief')) this.say(...briefReport(connection, context.style));
      this.print(...connectionReport(connection, settings, attempt === 0));
      if (tunnelled || this.line.has('starttls')) this.say(...this.lastClearLine(connection));
      this.keepSession(connection);
    }
    return this.conversed(connection!, settings);
  }

  private resumption({ outcome: { details, protocolVersion } }: PeerConnection): TlsProbeOptions {
    return details?.legacySession ? { versions: [protocolVersion as TlsProtocolVersion], legacySession: details.legacySession } : {};
  }

  private attempt(
    destination: Destination, context: Context, options: TlsProbeOptions, serverName: string | undefined, previous: PeerConnection | null,
  ): PeerConnection | OpenSslResult {
    const verifier = this.verifier(context);
    const notices: string[] = [];
    const saidBefore = this.messages.length;
    const outcome = this.host.tlsPeerCertificate!(destination.address, destination.port, { ...options, verifier });
    notices.push(...this.messages.splice(saidBefore));
    if (outcome.reason === 'connection refused') {
      const verdict = this.host.tcpConnect(destination.address, destination.port);
      return connectionRefused(this.host, verdict === 'open' ? 'ECONNREFUSED' : connectErrno(verdict));
    }
    this.print(`CONNECTED(0000000${FIRST_DESCRIPTOR + Number(this.line.has('keylogfile')) + Number(this.line.has('msgfile'))})`, ...(this.line.has('nbio') ? ['Turned on non blocking io'] : []));
    this.say(...(outcome.clearText?.notices ?? []));
    const answered = outcome.protocolVersion !== null && outcome.protocolVersion !== undefined && (outcome.certificate !== null || outcome.completed === true || outcome.details?.legacyMaster != null);
    const namelessness = answered && serverName === undefined && !this.line.has('noservername') ? [NAMELESS] : [];
    const showStaple = (): void => { if (this.line.has('status') && answered) this.printStaple(outcome.staple ?? null); };
    if (outcome.tracer === undefined) {
      this.say(...namelessness, ...notices);
      showStaple();
    } else this.narrate(outcome, options, { [outcome.protocolVersion === '1.3' ? HANDSHAKE_MESSAGE.encryptedExtensions : HANDSHAKE_MESSAGE.serverHello]: () => this.say(...namelessness),
      [HANDSHAKE_MESSAGE.certificate]: () => this.say(...notices), [outcome.protocolVersion === '1.3' ? HANDSHAKE_MESSAGE.finished : HANDSHAKE_MESSAGE.serverHelloDone]: () => { showStaple(); this.printPskLines(); } });
    const resumed = outcome.details?.resumed === true;
    const known: VerifyErrorCode = resumed ? (previous?.verification ?? this.storedVerification(options)) : verifier.error;
    return {
      outcome, verification: known, peerName: resumed ? null : verifier.peerName, daneMatch: resumed ? null : verifier.daneMatch, latestVersion: options.versions?.[options.versions.length - 1] ?? '1.3',
      now: this.host.now(), ...(serverName === undefined ? {} : { serverName }),
    };
  }

  private printPskLines(): void {
    if (this.line.has('debug')) this.print(...this.pskLines);
    this.pskLines = [];
  }

  private narrate(outcome: TlsProbeOutcome, options: TlsProbeOptions, steps: Readonly<Record<number, () => void>>): void {
    const latest = PROTOCOL_VERSION_WIRE[options.versions?.[options.versions.length - 1] ?? '1.3'];
    this.tracer = outcome.tracer!;
    this.narration = new HandshakeNarration(this.narrationSettings(), {
      output: (text) => { if (!this.quiet) this.tell(text); }, messages: (text) => this.recordMessage(text, (shown) => this.tell(shown)),
      notice: (text) => { if (this.followed === null) this.say(text); else this.followed.push({ notice: text }); },
    }, latest, outcome.protocolVersion ? PROTOCOL_VERSION_WIRE[outcome.protocolVersion as TlsProtocolVersion] : latest, keyExchangeName(outcome.cipherSuite));
    this.arrivals = this.narration.handshake(this.tracer.drain(), outcome.completed === true, outcome.peerAccepted === false, (message) => steps[message]?.());
  }

  private tell(text: string): void {
    if (this.followed === null) this.write(text);
    else if (text !== '') this.followed.push({ output: text });
  }

  private follow(ended: boolean): readonly Spoken[] {
    const followed: Spoken[] = [];
    this.followed = followed;
    const events = this.tracer!.drain();
    const farewell = ended ? events.findIndex((event) => event.kind === 'message' && event.sent && event.content === 'alert') : -1;
    const shown = farewell === -1 ? events.length : events.findIndex((event, index) => index > farewell && !event.sent);
    this.narration!.continued(shown === -1 ? events : events.slice(0, shown));
    if (shown !== -1) this.narration!.leave(events.slice(shown));
    if (ended) this.narration!.drained();
    this.followed = null;
    return followed;
  }

  private storedVerification({ resumptionTicket, legacySession }: TlsProbeOptions): VerifyErrorCode {
    return (resumptionTicket?.verifyResult ?? legacySession?.verifyResult ?? VERIFY_ERROR.OK) as VerifyErrorCode;
  }

  private printStaple(staple: Parameters<typeof ocspResponseText>[0] | null): void {
    if (staple === null) this.print('OCSP response: no response sent');
    else this.print('OCSP response: ', '======================================', ...ocspResponseText(staple), '======================================');
  }

  private lastClearLine({ outcome }: PeerConnection): readonly string[] {
    const reply = outcome.clearText?.lastReply.replace(/\r?\n$/, '') ?? '';
    return reply === '' ? [] : [reply];
  }

  private failed(connection: PeerConnection, settings: ReportSettings, full: boolean): OpenSslResult {
    this.narration?.leave(this.arrivals);
    const errors = this.selectionErrors.length > 0 ? this.selectionErrors : handshakeErrors(connection.outcome);
    if (errors.length > 0) this.say(printErrors(this.host, errors));
    this.print(...connectionReport(connection, settings, full));
    this.narration?.drained();
    return this.concluded(1);
  }

  private keepSession(connection: PeerConnection): void {
    const path = this.line.value('sess_out');
    const session = path === undefined ? null : sessionOf(connection);
    if (session === null) return;
    if (!this.host.writeFile(path!, sslSessionToPem(session))) this.say(`Error writing session file ${path}`);
  }

  private conversed(connection: PeerConnection, settings: ReportSettings): OpenSslResult {
    const { line, host } = this;
    const ignoresEnd = line.lastOf(['quiet', 'ign_eof', 'no_ign_eof']);
    const endsOnInput = ignoresEnd === undefined || ignoresEnd === 'no_ign_eof';
    const { outcome } = connection;
    const dialogue = new SClientDialogue(host, outcome.channel!, {
      version: outcome.protocolVersion ?? '1.3', convertsLineEnds: line.has('crlf'), renegotiates: !line.has('no_renegotiation'), renegotiationNotices: connection.serverName === undefined && !line.has('noservername') ? [NAMELESS] : [], readsCommands: endsOnInput && !line.has('nocommands'), quiet: !endsOnInput,
      ...(this.narration === null ? {} : { follow: (ended) => this.follow(ended) }),
    });
    if (this.interactive) {
      this.narration?.continued(this.arrivals);
      this.print(...ticketReport(connection));
      return this.concluded(0, { dialogue });
    }
    this.narration?.leave(this.arrivals);
    const status = dialogue.replay(host.stdin() ?? '', (spoken) => {
      if (spoken.output !== undefined) this.write(spoken.output);
      if (spoken.notice !== undefined) this.say(spoken.notice);
    });
    if (!endsOnInput) this.print('closed');
    if (line.has('prexit')) this.print(...connectionReport(connection, settings, true));
    return this.concluded(status ?? 0);
  }
}

export function runSClient(host: OpenSslHost, argv: readonly string[], interactive = false): OpenSslResult {
  const parsed = parseCommandLine(S_CLIENT_TABLE, argv, (path) => host.readErrno(path) === 'EISDIR');
  return parsed.ok === false ? parsed.result : resultOf(() => new ClientCommand(host, parsed.line, interactive).run());
}
