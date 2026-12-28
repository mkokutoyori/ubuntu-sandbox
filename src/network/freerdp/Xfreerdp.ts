import type { X509Certificate } from '@/network/pki/X509Certificate';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import type { WindowsLogonFailureCause } from '@/network/devices/windows/events';
import type { RdpClientConnection, RdpRemoteDesktop } from '@/network/devices/windows/server/rdp/RdpClient';
import {
  HYBRID_REQUIRED_BY_SERVER, PROTOCOL_HYBRID, PROTOCOL_RDP, PROTOCOL_SSL, SSL_NOT_ALLOWED_BY_SERVER, SSL_REQUIRED_BY_SERVER,
} from '@/network/devices/windows/server/rdp/RdpNegotiation';
import {
  ERRINFO_LOGOFF_BY_USER, ERRINFO_RPC_INITIATED_DISCONNECT_BY_USER, ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES,
} from '@/network/devices/windows/server/rdp/RdpMessages';
import { applyUserName, parseFreeRdpCommandLine, type FreeRdpCommandLine, type FreeRdpSettings } from './FreeRdpCommandLine';
import { FreeRdpCertificateCheck, type FreeRdpTrustStore } from './FreeRdpCertificate';
import { freeRdpHelp, freeRdpVersion } from './FreeRdpHelp';
import { FREERDP_ERRORS, FreeRdpLog, hexadecimal, type FreeRdpError, type FreeRdpTerminal } from './FreeRdpLog';

export interface XfreerdpHost {
  readonly processId: number;
  readonly loginName: string;
  readonly hostname: string;
  readonly trustStore: FreeRdpTrustStore;
  readonly trustAnchors: readonly X509Certificate[];
  display(): { readonly name: string; readonly opens: boolean };
  now(): Date;
  readFile(path: string): string | null;
  resolveHost(name: string): Promise<string | null>;
  dial(address: string, port: number): Promise<RdpClientConnection | null>;
}

export interface XfreerdpOutcome {
  readonly exitCode: number;
  readonly session?: { readonly desktop: RdpRemoteDesktop; readonly settings: FreeRdpSettings; closedByServer(errorInfo: number | null): number };
}

const X11 = 'freerdp.client.x11';
const CORE = 'freerdp.core';
const NEGOTIATION = 'freerdp.core.nego';
const EXIT_NO_CONTEXT = 1;
const EXIT_STATUS_MASK = 0xff;

const NEGOTIATION_FAILURES: Readonly<Record<number, string>> = {
  [SSL_REQUIRED_BY_SERVER]: 'SSL_REQUIRED_BY_SERVER',
  [SSL_NOT_ALLOWED_BY_SERVER]: 'SSL_NOT_ALLOWED_BY_SERVER',
  [HYBRID_REQUIRED_BY_SERVER]: 'HYBRID_REQUIRED_BY_SERVER',
};

interface NtStatus {
  readonly name: string;
  readonly code: number;
  readonly error: FreeRdpError;
}

const LOGON_FAILURE: NtStatus = { name: 'STATUS_LOGON_FAILURE', code: 0xc000006d, error: FREERDP_ERRORS.logonFailure };

const NT_STATUS: Readonly<Record<WindowsLogonFailureCause, NtStatus>> = {
  'unknown-user': LOGON_FAILURE,
  'bad-password': LOGON_FAILURE,
  disabled: { name: 'STATUS_ACCOUNT_DISABLED', code: 0xc0000072, error: FREERDP_ERRORS.accountDisabled },
  expired: { name: 'STATUS_ACCOUNT_EXPIRED', code: 0xc0000193, error: FREERDP_ERRORS.accountExpired },
  locked: { name: 'STATUS_ACCOUNT_LOCKED_OUT', code: 0xc0000234, error: FREERDP_ERRORS.accountLockedOut },
  'logon-hours': { name: 'STATUS_INVALID_LOGON_HOURS', code: 0xc000006f, error: FREERDP_ERRORS.authenticationFailed },
  workstation: { name: 'STATUS_INVALID_WORKSTATION', code: 0xc0000070, error: FREERDP_ERRORS.authenticationFailed },
  'password-expired': { name: 'STATUS_PASSWORD_EXPIRED', code: 0xc0000071, error: FREERDP_ERRORS.passwordExpired },
  'logon-type': { name: 'STATUS_LOGON_TYPE_NOT_GRANTED', code: 0xc000015b, error: FREERDP_ERRORS.logonTypeNotGranted },
  'no-logon-servers': { name: 'STATUS_NO_LOGON_SERVERS', code: 0xc000005e, error: FREERDP_ERRORS.logonFailure },
};

const PIXEL_FORMATS: Readonly<Record<number, string>> = {
  32: 'PIXEL_FORMAT_BGRA32', 24: 'PIXEL_FORMAT_BGR24', 16: 'PIXEL_FORMAT_RGB16', 15: 'PIXEL_FORMAT_RGB15', 8: 'PIXEL_FORMAT_RGB8',
};

const ERROR_INFO: Readonly<Record<number, { readonly name: string; readonly text: string }>> = {
  [ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES]: {
    name: 'ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES', text: 'The user cannot connect to the server due to insufficient access privileges.',
  },
  [ERRINFO_RPC_INITIATED_DISCONNECT_BY_USER]: {
    name: 'ERRINFO_RPC_INITIATED_DISCONNECT_BY_USER',
    text: "The disconnection was initiated by an administrative tool on the server running in the user's session.",
  },
  [ERRINFO_LOGOFF_BY_USER]: {
    name: 'ERRINFO_LOGOFF_BY_USER', text: 'The disconnection was initiated by the user logging off their session on the server.',
  },
};

type Negotiated = { readonly connection: RdpClientConnection; readonly protocol: number };

class Xfreerdp {
  private lastError: FreeRdpError | null = null;

  constructor(
    private readonly host: XfreerdpHost,
    private readonly terminal: FreeRdpTerminal,
    private readonly log: FreeRdpLog,
    private readonly settings: FreeRdpSettings,
  ) {}

  async run(): Promise<XfreerdpOutcome> {
    const { settings } = this;
    if (settings.promptBeforeConnection && settings.password === null) {
      settings.password = await this.terminal.readSecret('Password: ');
      if (settings.password === null) return { exitCode: -1000 & EXIT_STATUS_MASK };
    }
    this.log.enterClientThread();
    if (!this.preConnect()) {
      this.fail('freerdp_connect', FREERDP_ERRORS.preConnectFailed);
      this.log.error(CORE, 'freerdp_pre_connect failed');
      return this.failed();
    }
    const connected = await this.connect();
    if (settings.authenticationOnly) this.log.error(CORE, `Authentication only, exit status ${connected === null ? 1 : 0}`);
    if (connected === null) return this.failed();
    const { connection, privileged } = connected;
    if (settings.authenticationOnly) {
      this.log.error(X11, 'Authentication only, exit status 0');
      connection.close();
      return { exitCode: 0 };
    }
    this.log.info('freerdp.gdi', 'Local framebuffer format  PIXEL_FORMAT_BGRX32');
    this.log.info('freerdp.gdi', `Remote framebuffer format ${PIXEL_FORMATS[settings.colorDepth] ?? PIXEL_FORMATS[16]}`);
    if (!privileged) {
      this.fail('freerdp_connect', FREERDP_ERRORS.insufficientPrivileges);
      connection.close();
      return { exitCode: ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES };
    }
    return {
      exitCode: 0,
      session: { desktop: connection.remoteDesktop(), settings, closedByServer: (errorInfo) => this.closedByServer(errorInfo) },
    };
  }

  private closedByServer(errorInfo: number | null): number {
    if (errorInfo === null) return 0;
    this.reportErrorInfo(errorInfo);
    return errorInfo;
  }

  private reportErrorInfo(code: number): void {
    const known = ERROR_INFO[code];
    if (known !== undefined) this.log.info(CORE, `${known.name} (0x${hexadecimal(code)}):${known.text}`);
  }

  private preConnect(): boolean {
    const { settings } = this;
    if (settings.username === null && !settings.credentialsFromStdin) {
      settings.username = this.host.loginName;
      this.log.info(X11, `No user name set. - Using login name: ${settings.username}`);
    }
    if (!settings.authenticationOnly) return true;
    if (settings.password === null) {
      this.log.info(X11, 'auth-only, but no password set. Please provide one.');
      return false;
    }
    this.log.info(X11, "Authentication only. Don't connect to X.");
    return true;
  }

  private async connect(): Promise<{ connection: RdpClientConnection; privileged: boolean } | null> {
    const negotiated = await this.negotiate();
    if (negotiated === null) {
      if (this.lastError === null) {
        this.fail('rdp_client_connect', FREERDP_ERRORS.securityNegotiationFailed);
        this.log.error('freerdp.core.connection', 'Error: protocol security negotiation or connection failure');
      }
      return null;
    }
    const { connection, protocol } = negotiated;
    if (!await this.secure(connection, protocol)) {
      connection.close();
      return null;
    }
    const { password } = this.settings;
    const username = this.accountName();
    const answer = connection.logon(username === null || password === null ? {} : { username, password });
    if (answer === null) {
      this.fail('rdp_client_connect', FREERDP_ERRORS.transportFailed);
      connection.close();
      return null;
    }
    if (answer.kind === 'error-info') this.reportErrorInfo(answer.code);
    return { connection, privileged: answer.kind === 'session' };
  }

  private async negotiate(): Promise<Negotiated | null> {
    const { settings } = this;
    const attempts = [
      ...(settings.nla ? [PROTOCOL_HYBRID | PROTOCOL_SSL] : []),
      ...(settings.tls ? [PROTOCOL_SSL] : []),
      ...(settings.rdp ? [PROTOCOL_RDP] : []),
    ];
    if (attempts.length === 0) {
      this.log.error(NEGOTIATION, 'No security protocol is enabled');
      return null;
    }
    for (const requested of attempts) {
      const connection = await this.dial();
      if (connection === null) return null;
      const answer = connection.negotiate(requested, settings.username ?? undefined);
      if (answer?.kind === 'selected') return { connection, protocol: answer.protocol };
      connection.close();
      if (answer === null) break;
      this.log.warn(NEGOTIATION, `Error: ${NEGOTIATION_FAILURES[answer.code] ?? `Unknown protocol security error ${answer.code}`}`);
    }
    this.log.error(NEGOTIATION, 'Protocol Security Negotiation Failure');
    return null;
  }

  private async dial(): Promise<RdpClientConnection | null> {
    const { host, port } = this.settings;
    if (host === null) {
      this.fail('freerdp_tcp_connect', FREERDP_ERRORS.connectFailed);
      return null;
    }
    const address = await this.host.resolveHost(host);
    if (address === null) {
      this.fail('freerdp_tcp_is_hostname_resolvable', FREERDP_ERRORS.dnsNameNotFound);
      return null;
    }
    const connection = await this.host.dial(address, port);
    if (connection === null) {
      this.fail('freerdp_tcp_connect', FREERDP_ERRORS.connectFailed);
      this.log.error(CORE, `failed to connect to ${host}`);
    }
    return connection;
  }

  private async secure(connection: RdpClientConnection, protocol: number): Promise<boolean> {
    if (protocol === PROTOCOL_RDP) return connection.startStandardSecurity();
    const certificate = connection.startTls({ verifier: new CertificateVerifier({ trustAnchors: [] }), allowUntrustedPeer: true });
    if (certificate === null) {
      this.fail('transport_connect_tls', FREERDP_ERRORS.tlsConnectFailed);
      return false;
    }
    const check = new FreeRdpCertificateCheck(this.settings, this.terminal, this.log, this.host.trustStore, this.host.trustAnchors);
    if (!await check.accepts(certificate)) {
      this.fail('transport_connect_tls', FREERDP_ERRORS.connectCancelled);
      return false;
    }
    return protocol !== PROTOCOL_HYBRID || this.authenticate(connection);
  }

  private async authenticate(connection: RdpClientConnection): Promise<boolean> {
    if (!await this.promptCredentials()) {
      this.fail('nla_client_init', FREERDP_ERRORS.noOrMissingCredentials);
      this.log.error('freerdp.core.transport', 'NLA begin failed');
      return false;
    }
    const verdict = connection.authenticate({ username: this.accountName()!, password: this.settings.password! }, this.host.hostname);
    if (verdict?.ok === true) return true;
    if (verdict?.failure === undefined) {
      this.fail('rdp_client_connect', FREERDP_ERRORS.transportFailed);
      return false;
    }
    const status = NT_STATUS[verdict.failure];
    const shown = `${status.name} [0x${hexadecimal(status.code)}]`;
    this.log.warn('freerdp.core.nla', `SPNEGO received NTSTATUS: ${shown} from server`);
    if (status.error === FREERDP_ERRORS.authenticationFailed) this.log.error('freerdp.core.nla', `SPNEGO failed with NTSTATUS: ${shown}`);
    this.fail('nla_recv_pdu', status.error);
    this.log.error('freerdp.core.rdp', 'rdp_recv_callback: CONNECTION_STATE_NLA - nla_recv_pdu() fail');
    this.log.error('freerdp.core.transport', 'transport_check_fds: transport->ReceiveCallback() - -1');
    return false;
  }

  private async promptCredentials(): Promise<boolean> {
    const { settings, terminal } = this;
    if (settings.username !== null && settings.username !== '' && settings.password !== null && settings.password !== '') return true;
    if (settings.username === null) {
      const typed = await terminal.readLine('Username: ');
      if (typed === null) return false;
      if (settings.domain === null) settings.username = typed;
      else applyUserName(settings, typed);
    }
    settings.domain ??= await terminal.readLine('Domain:   ');
    settings.password ??= await terminal.readSecret('Password: ');
    return settings.domain !== null && settings.password !== null;
  }

  private accountName(): string | null {
    const { username, domain } = this.settings;
    if (username === null) return null;
    return domain === null || domain === '' ? username : `${domain}\\${username}`;
  }

  private fail(reporter: string, error: FreeRdpError): void {
    this.lastError ??= this.log.lastError(reporter, error);
  }

  private failed(): XfreerdpOutcome {
    return { exitCode: this.lastError?.exit ?? FREERDP_ERRORS.securityNegotiationFailed.exit };
  }
}

function readConnectionFile(host: XfreerdpHost, settings: FreeRdpSettings): boolean {
  if (settings.connectionFile === null) return true;
  const content = host.readFile(settings.connectionFile);
  if (content === null) return false;
  for (const line of content.split(/\r?\n/)) {
    const [, name, value] = /^([^:]+):[sib]:(.*)$/.exec(line) ?? [];
    switch (name?.toLowerCase()) {
      case 'full address': settings.host ??= value; break;
      case 'server port': settings.port = Number(value); break;
      case 'username': if (settings.username === null) applyUserName(settings, value); break;
      case 'domain': if (settings.domain === null || settings.domain === '') settings.domain = value; break;
    }
  }
  return true;
}

function answerWithoutConnection(parsed: Exclude<FreeRdpCommandLine, { kind: 'settings' }>, terminal: FreeRdpTerminal, log: FreeRdpLog): XfreerdpOutcome {
  if (parsed.kind === 'error') {
    if (parsed.message !== null) log.error('winpr.commandline', parsed.message);
    terminal.write(1, freeRdpHelp('xfreerdp'));
    return { exitCode: parsed.status & EXIT_STATUS_MASK };
  }
  if (parsed.report === 'help') terminal.write(1, freeRdpHelp('xfreerdp'));
  else if (parsed.report !== 'list') terminal.write(1, freeRdpVersion());
  return { exitCode: 0 };
}

export async function runXfreerdp(host: XfreerdpHost, args: readonly string[], terminal: FreeRdpTerminal): Promise<XfreerdpOutcome> {
  const log = new FreeRdpLog(terminal, host.processId, () => host.now());
  const display = host.display();
  if (!display.opens) {
    log.error(X11, `failed to open display: ${display.name}`);
    log.error(X11, 'Please check that the $DISPLAY environment variable is properly set.');
    return { exitCode: EXIT_NO_CONTEXT };
  }
  const parsed = parseFreeRdpCommandLine(args);
  if (parsed.kind !== 'settings') return answerWithoutConnection(parsed, terminal, log);
  if (!readConnectionFile(host, parsed.settings)) {
    return answerWithoutConnection({ kind: 'error', status: -1002, message: null }, terminal, log);
  }
  if (parsed.unknownSecurity !== undefined) log.error('freerdp.client.common.cmdline', `unknown protocol security: ${parsed.unknownSecurity}`);
  return new Xfreerdp(host, terminal, log, parsed.settings).run();
}
