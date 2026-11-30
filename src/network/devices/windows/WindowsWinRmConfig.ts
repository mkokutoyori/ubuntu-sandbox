import type { WindowsCertStore } from './CertStore';
import { certificateMatchesHostname } from '@/network/pki/CertificateVerifier';

export interface WinRmListener {
  transport: 'HTTP' | 'HTTPS';
  port: number;
  hostname?: string;
  certificateThumbprint?: string;
}

export const WINRM_HTTPS_PORT = 5986;

const NO_APPROPRIATE_CERTIFICATE = [
  'WSManFault',
  '    Message',
  '        ProviderFault',
  '            WSManFault',
  '                Message = Cannot create a WinRM listener on HTTPS because this machine does not have an appropriate certificate. To be used for SSL, a certificate must have a CN matching the hostname, be appropriate for Server Authentication, and not be expired, revoked, or self-signed.',
  '',
  'Error number:  -2144108267 0x80338115',
  'Cannot create a WinRM listener on HTTPS because this machine does not have an appropriate certificate. To be used for SSL, a certificate must have a CN matching the hostname, be appropriate for Server Authentication, and not be expired, revoked, or self-signed.',
].join('\n');

export class WindowsWinRmConfig {
  enabled = false;
  listeners: WinRmListener[] = [];
  credSSP = false;
  private readonly changeListeners: Array<() => void> = [];

  constructor(private readonly certificates?: WindowsCertStore) {}

  onChange(listener: () => void): void { this.changeListeners.push(listener); }

  private notify(): void { for (const listener of this.changeListeners) listener(); }

  httpsListener(): WinRmListener | undefined { return this.listeners.find(l => l.transport === 'HTTPS'); }

  addHttpsListener(hostname: string, thumbprint: string): string | null {
    const entry = this.certificates?.get(thumbprint) ?? null;
    if (entry === null || !certificateMatchesHostname(entry.cert, hostname)) return NO_APPROPRIATE_CERTIFICATE;
    if (this.httpsListener() !== undefined) {
      return 'WSManFault\n    Message = The WS-Management service cannot process the request. The listener already exists.';
    }
    this.listeners.push({ transport: 'HTTPS', port: WINRM_HTTPS_PORT, hostname, certificateThumbprint: thumbprint.toUpperCase() });
    this.enabled = true;
    this.notify();
    return null;
  }

  removeHttpsListener(): boolean {
    const before = this.listeners.length;
    this.listeners = this.listeners.filter(l => l.transport !== 'HTTPS');
    if (this.listeners.length === before) return false;
    this.notify();
    return true;
  }

  enable(): void {
    const wasEnabled = this.enabled;
    this.enabled = true;
    if (!this.listeners.some(l => l.transport === 'HTTP')) {
      this.listeners.push({ transport: 'HTTP', port: 5985 });
    }
    if (!wasEnabled) this.notify();
  }
}

/** `winrm quickconfig` / `winrm enumerate winrm/config/listener` — cmd-level native commands. */
export function cmdWinrm(config: WindowsWinRmConfig, args: string[]): string {
  const sub = (args[0] ?? '').toLowerCase();
  if (sub === 'quickconfig' || sub === 'qc') {
    if (config.enabled) {
      return 'WinRM service is already running on this machine.\nWinRM is already set up to receive requests on this machine.';
    }
    config.enable();
    return [
      'WinRM service is not running on this machine.',
      'WinRM service started.',
      'WinRM is not set up to allow remote access to this machine for management.',
      'The following changes must be made:',
      '',
      'Create a WinRM listener on HTTP://* to accept WS-Man requests to any IP on this machine.',
      '',
      'WinRM has been updated to receive requests.',
      'A listener has been created on this machine for the HTTP protocol using address * with port 5985.',
    ].join('\n');
  }
  if (sub === 'create' && (args[1] ?? '').toLowerCase().startsWith('winrm/config/listener?')) {
    const selector = args[1].toLowerCase();
    if (!selector.includes('transport=https')) return 'WinRM command not recognized.';
    const settings = args.slice(2).join(' ');
    const hostname = /hostname\s*=\s*"?([^";}]+)"?/i.exec(settings)?.[1]?.trim() ?? '';
    const thumbprint = /certificatethumbprint\s*=\s*"?([0-9a-f]+)"?/i.exec(settings)?.[1] ?? '';
    const refusal = config.addHttpsListener(hostname, thumbprint);
    return refusal ?? `ResourceCreated\n    Address = http://schemas.xmlsoap.org/ws/2004/08/addressing/role/anonymous\n    ReferenceParameters\n        ResourceURI = http://schemas.microsoft.com/wbem/wsman/1/config/listener\n        SelectorSet\n            Selector: Address = *, Transport = HTTPS`;
  }
  if (sub === 'delete' && (args[1] ?? '').toLowerCase().startsWith('winrm/config/listener?')) {
    if (!args[1].toLowerCase().includes('transport=https')) return 'WinRM command not recognized.';
    return config.removeHttpsListener() ? '' : 'WSManFault\n    Message = The WS-Management service cannot find the listener.';
  }
  if (sub === 'enumerate') {
    const target = (args[1] ?? '').toLowerCase();
    if (target === 'winrm/config/listener') {
      if (config.listeners.length === 0) {
        return 'WSManFault\n    Message = No listeners were found that are compatible with the request.';
      }
      return config.listeners.map(l => [
        'Listener',
        '    Address = *',
        `    Transport = ${l.transport}`,
        `    Port = ${l.port}`,
        l.hostname === undefined ? '    Hostname' : `    Hostname = ${l.hostname}`,
        '    Enabled = true',
        '    URLPrefix = wsman',
        l.certificateThumbprint === undefined ? '    CertificateThumbprint' : `    CertificateThumbprint = ${l.certificateThumbprint}`,
        '    ListeningOn = 0.0.0.0',
      ].join('\n')).join('\n\n');
    }
  }
  return 'WinRM command not recognized.';
}
