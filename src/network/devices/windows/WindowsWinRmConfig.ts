import type { WindowsCertStore } from './CertStore';
import { certificateMatchesHostname } from '@/network/pki/CertificateVerifier';
import type { WinRmMechanism } from './server/winrm/WinRmServer';
import type { PSRegistryProvider, RegistryAddress } from './PSRegistryProvider';

export type WinRmTransport = 'HTTP' | 'HTTPS';

export interface WinRmListener {
  readonly transport: WinRmTransport;
  readonly port: number;
  readonly hostname?: string;
  readonly certificateThumbprint?: string;
}

export interface WinRmService {
  isRunning(): boolean;
  start(): void;
  startAutomatically(): void;
  hostname(): string;
}

export interface WinRmListenerSettings {
  readonly hostname?: string;
  readonly thumbprint?: string;
  readonly port?: number;
}

export const WINRM_HTTP_PORT = 5985;
export const WINRM_HTTPS_PORT = 5986;
const DEFAULT_LISTENER_PORTS: Readonly<Record<WinRmTransport, number>> = { HTTP: WINRM_HTTP_PORT, HTTPS: WINRM_HTTPS_PORT };
export const WINRM_FIREWALL_RULES: readonly string[] = ['WINRM-HTTP-In-TCP', 'WINRM-HTTP-In-TCP-PUBLIC'];

const WSMAN_SEGMENTS = ['SOFTWARE', 'Microsoft', 'Windows', 'CurrentVersion', 'WSMAN'];

const NO_APPROPRIATE_CERTIFICATE = 'Cannot create a WinRM listener on HTTPS because this machine does not have an appropriate certificate. '
  + 'To be used for SSL, a certificate must have a CN matching the hostname, be appropriate for Server Authentication, '
  + 'and not be expired, revoked, or self-signed.';

const LISTENER_EXISTS = 'The WS-Management service cannot create the resource because it already exists.';

function wsmanKey(...segments: string[]): RegistryAddress {
  return { root: 'HKLM', segments: [...WSMAN_SEGMENTS, ...segments], machine: null };
}

function wsmanPath(...segments: string[]): string {
  return `HKLM:\\${[...WSMAN_SEGMENTS, ...segments].join('\\')}`;
}

function trustedHostPattern(entry: string): RegExp {
  return new RegExp(`^${entry.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
}

export class WindowsWinRmConfig {
  constructor(
    private readonly registry: PSRegistryProvider,
    private readonly service: WinRmService,
    private readonly certificates?: WindowsCertStore,
  ) {}

  get serviceRunning(): boolean { return this.service.isRunning(); }

  startService(): void { this.service.start(); }

  get enabled(): boolean { return this.serviceRunning && this.listeners.length > 0; }

  get credSSP(): boolean { return this.setting(['Client', 'Auth'], 'CredSSP') === 'true'; }

  get allowsRemoteShell(): boolean { return this.setting(['Winrs'], 'AllowRemoteShellAccess') !== 'false'; }

  get serviceMechanisms(): readonly WinRmMechanism[] {
    const offers = (name: WinRmMechanism, fallback: boolean): boolean => (this.setting(['Service', 'Auth'], name) ?? String(fallback)) === 'true';
    return [
      ...(offers('Negotiate', true) ? ['Negotiate' as const] : []),
      ...(offers('Kerberos', true) ? ['Kerberos' as const] : []),
      ...(offers('Basic', false) ? ['Basic' as const] : []),
    ];
  }

  setting(section: readonly string[], name: string): string | null {
    const stored = this.registry.getItemPropertyValues(wsmanPath(...section))?.[name];
    return stored === undefined ? null : String(stored);
  }

  writeSetting(section: readonly string[], name: string, value: string): void {
    this.registry.setValue(wsmanKey(...section), name, 'String', value);
  }

  get listeners(): readonly WinRmListener[] {
    return this.registry.listSubkeyNames(wsmanPath('Listener')).map((name): WinRmListener => {
      const values = this.registry.getItemPropertyValues(wsmanPath('Listener', name)) ?? {};
      const transport: WinRmTransport = name.toUpperCase().endsWith('+HTTPS') ? 'HTTPS' : 'HTTP';
      return {
        transport,
        port: Number(values.Port),
        ...(values.hostname === undefined || values.hostname === '' ? {} : { hostname: String(values.hostname) }),
        ...(values.certThumbprint === undefined || values.certThumbprint === '' ? {} : { certificateThumbprint: String(values.certThumbprint) }),
      };
    });
  }

  httpListener(): WinRmListener | undefined { return this.listeners.find(l => l.transport === 'HTTP'); }

  httpsListener(): WinRmListener | undefined { return this.listeners.find(l => l.transport === 'HTTPS'); }

  addListener(transport: WinRmTransport, settings: WinRmListenerSettings = {}): string | null {
    const { hostname = '', thumbprint = '' } = settings;
    if (transport === 'HTTPS') {
      const entry = this.certificates?.get(thumbprint) ?? null;
      if (entry === null || !certificateMatchesHostname(entry.cert, hostname === '' ? this.service.hostname() : hostname)) return NO_APPROPRIATE_CERTIFICATE;
    }
    if (this.listeners.some(listener => listener.transport === transport)) return LISTENER_EXISTS;
    this.writeListener(transport, settings.port ?? DEFAULT_LISTENER_PORTS[transport], hostname, thumbprint.toUpperCase());
    return null;
  }

  setListenerPort(transport: WinRmTransport, port: number): void {
    this.registry.setValue(wsmanKey('Listener', `*+${transport}`), 'Port', 'DWord', port);
  }

  removeListener(transport: WinRmTransport): boolean {
    return this.registry.deleteKey(wsmanKey('Listener', `*+${transport}`));
  }

  enable(): void {
    this.addListener('HTTP');
    this.service.startAutomatically();
  }

  get trustedHosts(): string {
    return String(this.registry.getItemPropertyValues(wsmanPath('Client'))?.trusted_hosts ?? '');
  }

  set trustedHosts(value: string) {
    this.registry.setValue(wsmanKey('Client'), 'trusted_hosts', 'String', value);
  }

  trusts(host: string): boolean {
    return this.trustedHosts.split(',').map(entry => entry.trim()).filter(entry => entry !== '')
      .some(entry => (entry.toLowerCase() === '<local>' ? !host.includes('.') : trustedHostPattern(entry).test(host)));
  }

  private writeListener(transport: WinRmTransport, port: number, hostname: string, thumbprint: string): void {
    const key = wsmanKey('Listener', `*+${transport}`);
    this.registry.setValue(key, 'Port', 'DWord', port);
    this.registry.setValue(key, 'uriprefix', 'String', 'wsman');
    this.registry.setValue(key, 'hostname', 'String', hostname);
    this.registry.setValue(key, 'certThumbprint', 'String', thumbprint);
    this.registry.setValue(key, 'enabled', 'DWord', 1);
  }
}
