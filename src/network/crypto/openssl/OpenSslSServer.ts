import { bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { MAX_PORT } from '@/network/core/ports/PortNumber';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { pemToCertChain } from '@/network/pki/pem';
import type { PathParameters } from '@/network/pki/validation/PathValidation';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { OPENSSL_DEFAULT_GROUPS } from '@/network/tls/keyExchange';
import { securityLevelOf } from '@/network/tls/legacy/cipherString';
import type { LegacyPskServer } from '@/network/tls/legacy/LegacyHandshake';
import { LegacySessionStore } from '@/network/tls/legacy/legacySessions';
import { PROTOCOL_VERSION_WIRE } from '@/network/tls/legacy/legacyCipherSuites';
import { ffcSecurityBits, minimumBits } from '@/network/tls/legacy/securityPolicy';
import type { SslConfState } from '@/network/tls/legacy/sslConf';
import { SessionTicketStore, type ExternalPsk } from '@/network/tls/sessionTickets';
import type { TlsServerConfig, TlsServerCredential } from '@/network/tls/TlsServerSession';
import { resultOf } from './CommandSession';
import { extendedCertificates, servedSuitabilityLines, type ExtendedCertificate } from './ExtendedCertificates';
import { loadKeyParameters } from './KeyParameters';
import { systemFailure, withErrors, keyMismatchErrors, printErrors } from './OpenSslErrorQueue';
import type { Errno } from '@/network/core/Errno';
import type { OpenSslHost, OpenSslResult } from './OpenSslHost';
import { loadCertificate, loadCertificates, loadPrivateKey } from './OpenSslKeys';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import type { TrustStore } from './OpenSslTrust';
import { pathParametersFrom } from './OpenSslVerificationOptions';
import { parsedHostAndService } from './OpenSslTarget';
import { ReportingVerifier } from './PeerVerification';
import { sslError } from './OpenSslSClientReport';
import { stapledResponse } from './ServerStaple';
import { SServerConsole, type ConnectionMode, type ServingSettings } from './SServerConsole';
import { NO_CONNECTION, statisticsLines, type ServerReportSettings } from './ServerReport';
import { computedSchemes, encodedFormat, protocolNames, TlsCommand, VERSION_OPTIONS } from './TlsCommand';
import { builtChain, chainFromStore, configuredTls, type Credential } from './TlsContextOptions';
import { S_SERVER_TABLE } from './TlsOptionTables';

const DEFAULT_PORT = '4433';
const DEFAULT_CERTIFICATE = 'server.pem';
const DEFAULT_SECOND_CERTIFICATE = 'server2.pem';
const DATAGRAM_OPTIONS: ReadonlySet<string> = new Set(['dtls', 'dtls1', 'dtls1_2']);
const DEFAULT_TICKETS = 2;
const OWN_CACHE_SIZE = 128;
const DEFAULT_CACHE_SIZE = 20480;
const LARGEST_SESSION_ID = 32;
const TICKET_KEY_BYTES = 32;
const EARLY_DATA_LIMIT = 16384;
const DEFAULT_EXPORT_LENGTH = 20;
const SESSION_TIMEOUT_SECONDS = 7200;

export interface ServerRunOptions { readonly interactive?: boolean; readonly print?: (line: string) => void }

interface Endpoint { readonly address: string | null; readonly port: number }

class ServerCommand extends TlsCommand {
  private readonly announcements: string[] = [];
  private transcript = '';
  private saidBefore = 0;
  private extended: readonly ExtendedCertificate[] = [];

  constructor(host: OpenSslHost, line: CommandLine, private readonly argv: readonly string[], private readonly options: ServerRunOptions) { super(host, line, 's_server'); }

  run(): OpenSslResult {
    const { line, host } = this;
    this.readOptions();
    if (line.rest.length > 0) this.usage();
    this.refuseContradictions();
    const parameters = this.obtained(pathParametersFrom(line, host.now()));
    const [passPhrase, secondPassPhrase] = [this.secret('pass', 'Error getting password'), this.secret('dpass', 'Error getting password')];
    this.extended = this.obtained(extendedCertificates(host, line));
    const own = line.has('nocert') ? null : this.ownCredential(passPhrase);
    const named = line.has('servername') && own !== null ? this.namedCredential(passPhrase) : null;
    const alpn = line.has('alpn') ? protocolNames(line.value('alpn')!) ?? this.refuse() : null;
    if (line.has('nextprotoneg') && protocolNames(line.value('nextprotoneg')!) === null) this.refuse();
    const lists = this.revocationLists();
    const second = line.has('dcert') ? this.secondCredential(secondPassPhrase) : null;
    const configuration = this.obtained(configuredTls(host, line, true));
    this.announcePrefix();
    this.refuseSizes();
    this.refuseProfiles();
    const store = this.trustStore();
    const verificationStore = this.storeNamed('verifyCA', 'Error loading store locations') ?? store;
    const chainStore = this.storeNamed('chainCA', 'Error loading store locations') ?? store;
    if (named !== null) {
      this.announce('Setting secondary ctx parameters');
      this.announcePrefix();
    }
    const dhParameters = this.ephemeralParameters(configuration);
    const credential = own === null ? null : this.chained(own, chainStore);
    const alternatives = [...(second === null ? [] : [this.chained(second, chainStore)]), ...this.extended.map(({ chain, privateKey }) => ({ chain, privateKey }))];
    if (line.has('psk') && line.has('debug')) this.announce('PSK key given, setting server callback');
    if (line.has('psk_hint') && line.has('tls1_3')) this.announce('PSK warning: there is NO identity hint in TLSv1.3');
    const externalPsk = this.externalPsk();
    this.refuseVerifierFile();
    const endpoint = this.endpoint();
    if (line.has('keylogfile')) this.openKeyLog(line.value('keylogfile')!);
    const verifying = { store: { certificates: verificationStore.certificates, lists: [...verificationStore.lists, ...lists] }, parameters };
    const config = this.serverConfig(configuration, credential, alternatives, named === null ? null : this.chained(named, chainStore), alpn, dhParameters, verificationStore, externalPsk);
    return this.listening(endpoint, config, this.reportSettings(configuration), verifying);
  }

  private get quiet(): boolean { return (this.line.has('quiet') || this.line.has('brief')) && !this.line.has('debug'); }

  get announced(): string { return this.announcements.map((text) => `${text}\n`).join(''); }

  private announce(...lines: readonly string[]): void {
    if (this.quiet) return;
    this.syncNotices();
    this.announcements.push(...lines);
    this.transcript += lines.map((text) => `${text}\n`).join('');
  }

  private syncNotices(): void {
    this.transcript += this.messages.slice(this.saidBefore).map((text) => `${text}\n`).join('');
    this.saidBefore = this.messages.length;
  }

  private usage(...texts: readonly string[]): never {
    return this.refuse(...texts, 's_server: Use -help for summary.');
  }

  private readOptions(): void {
    const { line } = this;
    let quiet = false;
    let [protocols, exclusions] = [0, 0];
    for (const [name, value] of line.inOrder()) {
      if ((name in VERSION_OPTIONS || DATAGRAM_OPTIONS.has(name)) && ++protocols > 1) this.refuse('Cannot supply multiple protocol flags');
      if (/^no_(ssl3|tls1(_[123])?)$/.test(name)) exclusions++;
      if (protocols === 1 && exclusions > 0) this.refuse("Cannot supply both a protocol flag and '-no_<prot>'");
      if (name === 'quiet' || name === 'brief') quiet = true;
      if (name === 'verify' && !quiet) this.say(`verify depth is ${Number(value)}`);
      if (name === 'Verify' && !quiet) this.say(`verify depth is ${Number(value)}, must return a certificate`);
      if (name === 'accept' && parsedHostAndService(value) === null && !/^\d+$/.test(value)) this.refuse('<NULL>: -accept argument malformed or ambiguous');
      if (name === 'nameopt') this.nameStyle();
      if (name === 'msgfile') this.openMessageFile(value);
      if (name === 'psk' && !/^[0-9A-Fa-f]*$/.test(value)) this.refuse(`Not a hex number '${value}'`);
      if (name === 'status_url' && !/^(https?:\/\/)?[^/:]+(:\d+)?(\/.*)?$/.test(value)) this.refuse('Error parsing -status_url argument');
      if ((name === 'max_early_data' || name === 'recv_max_early_data') && Number(value) < 0) this.refuse(`Invalid value for ${name}`);
    }
  }

  private refuseContradictions(): void {
    const { line } = this;
    const datagram = [...DATAGRAM_OPTIONS].some((name) => line.has(name));
    const web = this.mode !== 'conversation';
    if (line.has('tls1_3') && line.has('nextprotoneg')) this.usage('Cannot supply -nextprotoneg with TLSv1.3');
    if (web && this.mode !== 'reversed' && datagram) this.refuse("Can't use -HTTP, -www or -WWW with DTLS");
    if (line.has('listen') && !datagram) this.refuse('Can only use -listen with DTLS');
    if (line.has('stateless') && datagram) this.refuse('Can only use --stateless with TLS');
    if (line.has('unix') && datagram) this.refuse("Can't use unix sockets and datagrams together");
    if (line.has('early_data') && web) this.refuse("Can't use -early_data in combination with -www, -WWW, -HTTP, or -rev");
    if (line.has('sendfile') && this.mode !== 'files' && this.mode !== 'raw-files') this.refuse("Can't use -sendfile without -WWW or -HTTP");
  }

  private get cacheSize(): number {
    return this.line.has('no_cache') || this.line.has('ext_cache') ? DEFAULT_CACHE_SIZE : OWN_CACHE_SIZE;
  }

  private get mode(): ConnectionMode {
    if (this.line.has('rev')) return 'reversed';
    const web = this.line.lastOf(['www', 'WWW', 'HTTP']);
    return web === undefined ? 'conversation' : web === 'www' ? 'status-page' : web === 'WWW' ? 'files' : 'raw-files';
  }

  private ownCredential(passPhrase: string | null): Credential {
    const { line } = this;
    const path = line.value('cert') ?? DEFAULT_CERTIFICATE;
    const credential = this.loadedCredential(path, line.value('key') ?? path, passPhrase, 'cert', 'key', ['server certificate private key', 'server certificate']);
    if (!line.has('cert_chain')) return credential;
    return { ...credential, chain: [...credential.chain, ...this.obtained(loadCertificates(this.host, line.value('cert_chain'), 'server certificate chain'))] };
  }

  private namedCredential(passPhrase: string | null): Credential {
    const path = this.line.value('cert2') ?? DEFAULT_SECOND_CERTIFICATE;
    return this.loadedCredential(path, this.line.value('key2') ?? path, passPhrase, 'cert', 'key', ['second server certificate private key', 'second server certificate']);
  }

  private secondCredential(passPhrase: string | null): Credential {
    const { line } = this;
    const path = line.value('dcert')!;
    const credential = this.loadedCredential(path, line.value('dkey') ?? path, passPhrase, 'dcert', 'dkey', ['second certificate private key', 'second server certificate']);
    if (!line.has('dcert_chain')) return credential;
    return { ...credential, chain: [...credential.chain, ...this.obtained(loadCertificates(this.host, line.value('dcert_chain'), 'second server certificate chain'))] };
  }

  private loadedCredential(
    certificatePath: string, keyPath: string, passPhrase: string | null, certificateOption: string, keyOption: string, descriptions: readonly [string, string],
  ): Credential {
    const { host, line } = this;
    const privateKey = this.obtained(loadPrivateKey(host, keyPath, passPhrase, descriptions[0], encodedFormat(line.value(`${keyOption}form`))));
    const leaf = this.obtained(loadCertificate(host, certificatePath, descriptions[1], encodedFormat(line.value(`${certificateOption}form`))));
    return { chain: [leaf], privateKey };
  }

  private chained({ chain: [leaf, ...given], privateKey }: Credential, store: TrustStore): Credential {
    if (publicKeyOf(privateKey).material !== leaf.publicKey.material) {
      this.refuse(withErrors(this.host, 'error setting private key', keyMismatchErrors(leaf.publicKey, privateKey)));
    }
    if (this.line.has('build_chain')) {
      const candidates = given.length === 0 ? store.certificates : [...given, leaf];
      return { chain: [leaf, ...this.obtained(builtChain(this.host, leaf, candidates))], privateKey };
    }
    return { chain: [leaf, ...(given.length === 0 ? chainFromStore(this.host, leaf, store) : given)], privateKey };
  }

  private announcePrefix(): void {
    const prefix = this.line.value('id_prefix');
    if (prefix === undefined) return;
    if (prefix.length >= LARGEST_SESSION_ID) this.say('warning: id_prefix is too long, only one new session will be possible');
    this.say(`id_prefix '${prefix}' set.`);
  }

  private refuseWeakParameters(bits: number, { cipherString }: SslConfState): void {
    const level = securityLevelOf(cipherString);
    if (ffcSecurityBits(bits) >= minimumBits(level)) return;
    this.refuse(withErrors(this.host, 'Error setting temp DH parameters', [sslError(0x18a, 'SSL_CTX_set0_tmp_dh_pkey', 'dh key too small', 'ssl_lib.c', 4544)]));
  }

  private refuseVerifierFile(): void {
    const path = this.line.value('srpvfile');
    if (path !== undefined && this.host.readErrno(path) !== null) this.refuse(`Cannot initialize SRP verifier file "${path}":ret=3`);
  }

  private ephemeralParameters(configuration: SslConfState): TlsServerConfig['dhParameters'] | null {
    const { line, host } = this;
    if (line.has('no_dhe')) return null;
    const file = line.value('dhparam');
    if (file !== undefined) {
      const loaded = loadKeyParameters(host, file, 'DH');
      if (loaded.ok !== false) {
        this.announce('Setting temp DH parameters');
        this.refuseWeakParameters(loaded.value.parameters.prime.toString(2).length, configuration);
        return loaded.value.parameters;
      }
      this.say(loaded.error);
    }
    this.announce('Using default temp DH parameters');
    return null;
  }

  private endpoint(): Endpoint | string {
    const { line, host } = this;
    const option = line.lastOf(['accept', 'port']);
    const text = option === undefined ? DEFAULT_PORT : line.value(option)!;
    const parsed = /^\d+$/.test(text) ? { host: null, service: text } : parsedHostAndService(text)!;
    const service = parsed.service ?? DEFAULT_PORT;
    const port = /^\d+$/.test(service) ? Number(service) : host.servicePort?.(service) ?? null;
    if (port === null || port > MAX_PORT) return 'Servname not supported for ai_socktype';
    const name = parsed.host === '*' ? null : parsed.host;
    const address = name === null ? null : IPAddress.tryParse(name) !== null || IPv6Address.tryParse(name) !== null ? name : host.resolveHost(name);
    return name !== null && address === null ? host.lookupFailure?.(name) ?? 'Name or service not known' : { address, port };
  }

  private lookupRefused(reason: string): OpenSslResult {
    return this.unserved([{ code: 0x10080002, library: 'BIO routines', routine: 'BIO_lookup_ex', reason: 'system lib', file: '../crypto/bio/bio_addr.c', line: 738, data: reason }]);
  }

  private bindingRefused(errno: Errno): OpenSslResult {
    return this.unserved([
      systemFailure(errno, 'BIO_bind', '../crypto/bio/bio_sock2.c', 176, 'calling bind()'),
      { code: 0x10000075, library: 'BIO routines', routine: 'BIO_bind', reason: 'unable to bind socket', file: '../crypto/bio/bio_sock2.c', line: 178 },
    ]);
  }

  private unserved(errors: Parameters<typeof printErrors>[1]): OpenSslResult {
    this.say(printErrors(this.host, errors));
    this.announce(...statisticsLines({ ...NO_CONNECTION, cacheSize: this.cacheSize }));
    return this.finished(0);
  }

  private finished(exitCode: number, extra: Partial<OpenSslResult> = {}): OpenSslResult {
    this.syncNotices();
    return { interleaved: this.transcript.replace(/\n$/, ''), output: this.announced, stderr: this.messages.join('\n'), exitCode, ...extra };
  }

  private refusesReplays({ antiReplay }: SslConfState): boolean {
    const option = this.line.lastOf(['anti_replay', 'no_anti_replay']);
    return option === undefined ? antiReplay : option === 'anti_replay';
  }

  private earlyDataSize(): number {
    const size = this.numberOf('max_early_data');
    return size ?? (this.line.has('early_data') ? EARLY_DATA_LIMIT : 0);
  }

  private sniCredentials(named: Credential | null): readonly TlsServerCredential[] {
    if (named === null) return [];
    const expected = this.line.value('servername')!.toLowerCase();
    const [cert, ...chain] = named.chain;
    const credential = { cert, chain, privateKey: named.privateKey };
    return [
      { ...credential, matches: (name) => name.toLowerCase() === expected },
      ...(this.line.has('servername_fatal') ? [{ ...credential, matches: () => true, rejectHandshake: true }] : []),
    ];
  }

  private serverConfig(
    configuration: SslConfState, own: Credential | null, alternatives: readonly Credential[], named: Credential | null, alpn: readonly string[] | null,
    dhParameters: TlsServerConfig['dhParameters'] | null, store: TrustStore, externalPsk: ExternalPsk | null,
  ): () => TlsServerConfig {
    const { line, host } = this;
    const [serverCert = null, ...serverChain] = own?.chain ?? [];
    const caches = !line.has('no_cache');
    const tickets = this.numberOf('num_tickets') ?? DEFAULT_TICKETS;
    const earlySize = this.earlyDataSize();
    const authorities = line.has('CAfile') && !line.has('no_ca_names') ? this.namesOf(line.value('CAfile')!) : [];
    const ticketKey = configuration.sessionTicket === false ? null : host.randomBytes(TICKET_KEY_BYTES);
    const shared = {
      serverCert, serverChain, serverPrivateKey: own?.privateKey ?? null, sniCredentials: this.sniCredentials(named),
      alternativeCredentials: alternatives.map(({ chain: [cert, ...chain], privateKey }) => ({ cert, chain, privateKey })),
      protocols: this.versions(configuration), preferServerCiphers: configuration.serverPreference === true, supportedGroups: configuration.groups ?? OPENSSL_DEFAULT_GROUPS,
      ...(configuration.cipherString === null && !line.has('no_dhe') ? {} : { cipherList: `${configuration.cipherString ?? 'DEFAULT'}${line.has('no_dhe') ? ':!DHE' : ''}` }),
      ...(configuration.tls13Ciphersuites === null ? {} : { tls13Ciphersuites: configuration.tls13Ciphersuites }),
      signatureSchemes: configuration.signatureSchemes ?? computedSchemes(configuration.cipherString),
      ...(configuration.clientSignatureSchemes === null ? {} : { clientSignatureSchemes: configuration.clientSignatureSchemes }),
      ...(alpn === null ? {} : { alpnProtocols: alpn }), ...(dhParameters === null ? {} : { dhParameters }), automaticDhParameters: true, encryptThenMac: configuration.encryptThenMac,
      ...(externalPsk === null ? {} : { externalPsk: (identity: string) => (identity === externalPsk.identity ? externalPsk : null) }),
      acceptMaxFragmentLength: true, sessionTicketStore: new SessionTicketStore(earlySize > 0 && this.refusesReplays(configuration)), ticketCount: tickets, ticketLifetimeSeconds: SESSION_TIMEOUT_SECONDS,
      earlyData: earlySize > 0, ...(earlySize > 0 ? { maxEarlyDataSize: earlySize } : {}), sessionTimeoutSeconds: SESSION_TIMEOUT_SECONDS,
      ...(caches ? { legacySessionStore: new LegacySessionStore(SESSION_TIMEOUT_SECONDS, () => host.now()) } : {}), ...(ticketKey === null ? {} : { sessionTicketKey: ticketKey }),
      ...(line.has('id_prefix') ? { sessionIdPrefix: bytesToHex(utf8ToBytes(line.value('id_prefix')!)) } : {}),
      ...(line.has('keylogfile') ? { keyLog: (entry: string) => this.logKey(entry) } : {}), certificateAuthorities: authorities,
      ...(this.numberOf('max_send_frag') === null ? {} : { sendBufferSize: this.numberOf('max_send_frag')! }),
      allowRenegotiation: configuration.renegotiation, allowClientRenegotiation: configuration.clientRenegotiation, prioritizeChacha: configuration.prioritizeChacha,
      allowPskWithoutDhe: configuration.pskWithoutDhe, ...(this.numberOf('recv_max_early_data') === null ? {} : { receivableEarlyData: this.numberOf('recv_max_early_data')! }),
    } satisfies TlsServerConfig;
    return () => ({ ...shared, ...this.stapling(store) });
  }

  private namesOf(path: string): readonly string[] {
    return pemToCertChain(this.host.readFile(path) ?? '').map(({ subject }) => subject);
  }

  private stapling(store: TrustStore): Pick<TlsServerConfig, 'ocspStaple'> {
    if (!['status', 'status_verbose', 'status_timeout', 'status_url', 'status_file'].some((name) => this.line.has(name))) return {};
    return { ocspStaple: (certificate: X509Certificate) => stapledResponse(this.host, this.line, certificate, store, (...lines) => this.console?.notice(...lines)) };
  }

  private console: SServerConsole | null = null;

  private reportSettings(configuration: SslConfState): ServerReportSettings {
    const label = this.line.value('keymatexport');
    return {
      style: this.nameStyle(), cipherString: configuration.cipherString, tls13Ciphersuites: configuration.tls13Ciphersuites, groups: configuration.groups ?? OPENSSL_DEFAULT_GROUPS,
      signatureSchemes: configuration.signatureSchemes, prefersOwnOrder: configuration.serverPreference === true,
      exporter: label === undefined ? null : { label, length: this.numberOf('keymatexportlen') ?? DEFAULT_EXPORT_LENGTH },
    };
  }

  private legacyPsk(say: (...lines: readonly string[]) => void): LegacyPskServer {
    const debugs = this.line.has('debug');
    return {
      hint: this.line.value('psk_hint') ?? null,
      keyFor: (identity) => {
        const [expected, key] = [this.pskIdentity, this.pskKeyHex];
        if (debugs) say('psk_server_cb', `identity_len=${utf8ToBytes(identity).length} identity=${identity}`);
        if (identity !== expected) say(`PSK warning: client identity not what we expected (got '${identity}' expected '${expected}')`);
        else if (debugs) say('PSK client identity found');
        if (debugs) say(`fetched PSK len=${key.length / 2}`);
        return key;
      },
    };
  }

  private servingSettings(report: ServerReportSettings, config: () => TlsServerConfig, verifying: { store: TrustStore; parameters: PathParameters }): ServingSettings {
    const { line } = this;
    const depthOption = line.lastOf(['verify', 'Verify']);
    const depth = depthOption === undefined ? null : Number(line.value(depthOption));
    const protocols = config().protocols!;
    return {
      mode: this.mode, report, argv: this.argv, quiet: this.quiet, silent: line.has('quiet') || line.has('brief'), brief: line.has('brief'), convertsLineEnds: line.has('crlf'),
      ignoresEnd: line.lastOf(['ign_eof', 'no_ign_eof']) === 'ign_eof', readsEarlyData: line.has('early_data'), nonBlocking: line.has('nbio') || line.has('nbio_test'),
      showsNames: line.has('servername'), alpn: line.has('alpn'), connections: this.numberOf('naccept') ?? null, narration: this.traces ? this.narrationSettings() : null,
      latest: PROTOCOL_VERSION_WIRE[protocols[protocols.length - 1] ?? '1.3'], cacheSize: this.cacheSize,
      suitability: (schemes, tls13) => servedSuitabilityLines(this.extended, schemes, tls13, report.style),
      recordMessage: (text, otherwise) => this.recordMessage(text, otherwise),
      configuration: (say, sayPsk) => {
        const verifier = depth === null ? null : new ReportingVerifier(verifying.store, this.listsFor(verifying.store), verifying.parameters, {
          quiet: line.has('verify_quiet') || line.has('brief'), depth, stopsOnError: line.has('verify_return_error'), style: report.style, say,
        });
        return {
          verifier,
          config: { ...config(), ...(line.has('psk') ? { legacyPsk: this.legacyPsk(sayPsk) } : {}), ...(verifier === null ? {} : { verifier, requestClientCert: true, clientCertPolicy: depthOption === 'Verify' ? 'strict' : 'optional' }) },
        };
      },
    };
  }

  private listening(
    endpoint: Endpoint | string, config: () => TlsServerConfig, report: ServerReportSettings, verifying: { store: TrustStore; parameters: PathParameters },
  ): OpenSslResult {
    const { host, line } = this;
    if (typeof endpoint === 'string') return this.lookupRefused(endpoint);
    if (endpoint.address !== null && host.ownsAddress?.(endpoint.address) === false) return this.bindingRefused('EADDRNOTAVAIL');
    if (line.has('unix') || [...DATAGRAM_OPTIONS].some((name) => line.has(name))) {
      return this.refuse(`s_server: ${line.has('unix') ? 'unix domain sockets' : 'DTLS'} cannot be served by this machine`);
    }
    const serving = this.servingSettings(report, config, verifying);
    const { print } = this.options;
    const console = new SServerConsole(host, serving, print ?? (() => undefined));
    const listener = host.listenTcp?.(endpoint.port, endpoint.address, (socket) => console.accept(socket)) ?? 'EACCES';
    if (typeof listener === 'string') return this.bindingRefused(listener);
    console.attach(listener);
    this.console = console;
    this.announce(endpoint.port === 0 ? `ACCEPT ${endpoint.address ?? '0.0.0.0'}:${listener.port}` : 'ACCEPT');
    return this.finished(0, this.options.interactive === true ? { console } : {});
  }
}

export function runSServer(host: OpenSslHost, argv: readonly string[], options: ServerRunOptions = {}): OpenSslResult {
  const parsed = parseCommandLine(S_SERVER_TABLE, argv, (path) => host.readErrno(path) === 'EISDIR');
  if (parsed.ok === false) return parsed.result;
  const command = new ServerCommand(host, parsed.line, argv, options);
  const result = resultOf(() => command.run());
  return result.output === '' ? { ...result, output: command.announced } : result;
}
