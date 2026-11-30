import type { X509Certificate } from '../../../pki/X509Certificate';
import { OcspClient, DEFAULT_OCSP_POLICY, type OcspWireDeps } from '../../../http/ocsp/OcspHttpClient';

export type OcspUnavailableAction = 'revoke' | 'ignore';
export type OcspStatusMode = 'disable' | 'enable' | 'mandatory';
export type OcspUrlSource = 'server' | 'certificate';

export interface OcspServerEntry {
  readonly name: string;
  readonly url: string;
  readonly secondaryUrl: string;
  readonly unavailableAction: OcspUnavailableAction;
}

export interface CertificateSettings {
  readonly status: OcspStatusMode;
  readonly defaultServer: string;
  readonly source: OcspUrlSource;
  readonly strict: boolean;
}

export type OcspVerdict =
  | { readonly accepted: true }
  | { readonly accepted: false; readonly reason: string };

export class OcspPolicyStore {
  private readonly servers = new Map<string, OcspServerEntry>();
  private settings: CertificateSettings = { status: 'disable', defaultServer: '', source: 'server', strict: false };

  setServer(entry: OcspServerEntry): void { this.servers.set(entry.name, entry); }
  removeServer(name: string): void { this.servers.delete(name); }
  server(name: string): OcspServerEntry | undefined { return this.servers.get(name); }
  setSettings(settings: CertificateSettings): void { this.settings = settings; }
  currentSettings(): CertificateSettings { return this.settings; }

  verdictFor(
    cert: X509Certificate, issuer: X509Certificate | undefined, trusted: readonly X509Certificate[],
    overrideServer: string, deps: OcspWireDeps,
  ): OcspVerdict {
    if (this.settings.status === 'disable') return { accepted: true };
    const chosen = overrideServer !== '' ? overrideServer : this.settings.source === 'server' ? this.settings.defaultServer : '';
    const entry = chosen === '' ? undefined : this.servers.get(chosen);
    const urls = entry === undefined ? [] : [entry.url, entry.secondaryUrl].filter((url) => url !== '');
    if (urls.length === 0 && this.settings.source === 'server' && chosen !== '') {
      return { accepted: false, reason: `OCSP server ${chosen} is not configured` };
    }
    const candidates = urls.length > 0 ? urls : [null];
    const anchors = issuer === undefined ? trusted : [issuer, ...trusted];
    let reachable = false;
    for (const url of candidates) {
      const client = new OcspClient(deps, {
        ...DEFAULT_OCSP_POLICY, responderUrl: url, overrideResponder: url !== null, trusted: anchors,
      });
      if (url === null && client.responderFor(cert) === null) continue;
      const lookup = client.lookup(cert, issuer);
      if (lookup.ok === false) continue;
      reachable = true;
      if (lookup.single.status === 'revoked') return { accepted: false, reason: 'certificate revoked by OCSP' };
      if (lookup.single.status === 'good') return { accepted: true };
    }
    if (!reachable && urls.length === 0 && candidates[0] === null) {
      return this.settings.status === 'mandatory' || this.settings.strict
        ? { accepted: false, reason: 'no OCSP responder known for the certificate' } : { accepted: true };
    }
    const action = entry?.unavailableAction ?? 'revoke';
    return action === 'ignore' && !this.settings.strict && this.settings.status !== 'mandatory'
      ? { accepted: true } : { accepted: false, reason: 'OCSP responder unavailable' };
  }
}
