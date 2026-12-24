import { arrayParam, numberParam, stringParam, type ParamDescriptor, type ParamValues } from '../config/Params';
import { permittedPeerMatches, type PeerCertificateView } from '../engine/PeerAuth';
import { RS_RET } from '../engine/Log';
import type { ModuleContext } from '../engine/Modules';
import type { StreamTlsOptions, TlsLibraryPolicy } from '../engine/StreamDriver';

export const RELP_TLS_PARAMS: readonly ParamDescriptor[] = [
  { name: 'tls', type: 'binary' }, { name: 'tls.compression', type: 'binary' }, { name: 'tls.prioritystring', type: 'string' },
  { name: 'tls.cacert', type: 'string' }, { name: 'tls.mycert', type: 'string' }, { name: 'tls.myprivkey', type: 'string' },
  { name: 'tls.authmode', type: 'string' }, { name: 'tls.tlscfgcmd', type: 'string' }, { name: 'tls.permittedpeer', type: 'array' },
];

export type RelpAuthMode = 'none' | 'fingerprint' | 'name' | 'certvalid';

export interface RelpTlsSettings {
  readonly enabled: boolean;
  readonly authMode: string | null;
  readonly caFile: string | null;
  readonly certFile: string | null;
  readonly keyFile: string | null;
  readonly priorityString: string | null;
  readonly permittedPeers: readonly string[];
}

export interface RelpTlsEvents {
  onError(message: string): void;
  onAuthError(peer: string, message: string): void;
}

const MISSING_FILE_PARAMS = ['tls.cacert', 'tls.mycert', 'tls.myprivkey'] as const;

const GNUTLS_ERRORS = {
  file: '[gnutls error -64: Error while reading file.]',
  certificate: '[gnutls error -43: Error in the certificate.]',
  packet: '[gnutls error -15: An unexpected TLS packet was received.]',
} as const;

export const NO_RELP_TLS: RelpTlsSettings = {
  enabled: false, authMode: null, caFile: null, certFile: null, keyFile: null, priorityString: null, permittedPeers: [],
};

export function readRelpTls(values: ParamValues, context: ModuleContext): RelpTlsSettings {
  for (const name of MISSING_FILE_PARAMS) {
    const path = stringParam(values, name);
    if (path !== undefined && context.host.files.read(path) === null) {
      context.runtime.error(`error: certificate file ${path} couldn't be accessed`, RS_RET.NO_FILE_ACCESS, context.host.files.exists(path) ? 'EACCES' : 'ENOENT');
    }
  }
  return {
    enabled: (numberParam(values, 'tls') ?? 0) !== 0,
    authMode: stringParam(values, 'tls.authmode') ?? null,
    caFile: stringParam(values, 'tls.cacert') ?? null,
    certFile: stringParam(values, 'tls.mycert') ?? null,
    keyFile: stringParam(values, 'tls.myprivkey') ?? null,
    priorityString: stringParam(values, 'tls.prioritystring') ?? null,
    permittedPeers: arrayParam(values, 'tls.permittedpeer') ?? [],
  };
}

export function parseRelpAuthMode(text: string | null): RelpAuthMode | null {
  if (text === null) return 'none';
  const lower = text.toLowerCase();
  return lower === 'fingerprint' || lower === 'name' || lower === 'certvalid' ? lower : null;
}

class RelpPeerPolicy implements TlsLibraryPolicy {
  constructor(
    private readonly settings: RelpTlsSettings, private readonly authMode: RelpAuthMode, private readonly role: 'client' | 'server', private readonly events: RelpTlsEvents,
  ) {}

  unusableMaterial(which: 'trust' | 'identity'): void {
    const plural = this.role === 'server' ? 's' : '';
    this.events.onError(`Failed to set certificate ${which === 'trust' ? 'trust' : 'key'} file${plural} ${GNUTLS_ERRORS.file}`);
  }

  handshakeFailed(cause: 'packet' | 'certificate'): void {
    this.events.onError(`TLS handshake failed ${GNUTLS_ERRORS[cause]}`);
  }

  authorize(certificate: PeerCertificateView | null): boolean {
    if (this.settings.certFile === null) return true;
    if (certificate === null) {
      this.events.onAuthError('', 'peer did not provide a certificate');
      return false;
    }
    switch (this.authMode) {
      case 'certvalid': return true;
      case 'name': return this.nameAuthorized(certificate);
      default: return this.fingerprintAuthorized(certificate);
    }
  }

  private fingerprintAuthorized(certificate: PeerCertificateView): boolean {
    let last = '';
    for (const digest of new Set(this.settings.permittedPeers.map((peer) => peer.split(':')[0].toUpperCase()))) {
      const candidate = [certificate.fingerprintSha1, certificate.fingerprintSha256].find((text) => text.startsWith(`${digest}:`));
      if (candidate === undefined) continue;
      if (this.settings.permittedPeers.includes(candidate)) return true;
      last = candidate;
    }
    this.events.onAuthError(last, 'non-permited fingerprint');
    return false;
  }

  private nameAuthorized(certificate: PeerCertificateView): boolean {
    if (certificate.chain !== 'valid') {
      this.events.onAuthError('', 'certificate validation failed');
      return false;
    }
    let seen = '';
    for (const name of [...certificate.dnsNames, ...(certificate.commonName === null ? [] : [certificate.commonName])]) {
      seen += `DNSname: ${name}; `;
      if (this.settings.permittedPeers.some((peer) => permittedPeerMatches(peer, name))) return true;
    }
    this.events.onAuthError(seen, 'no permited name found');
    return false;
  }
}

export function relpTlsOptions(
  settings: RelpTlsSettings, authMode: RelpAuthMode, role: 'client' | 'server', context: ModuleContext, events: RelpTlsEvents,
): StreamTlsOptions | undefined {
  if (!settings.enabled) return undefined;
  return {
    library: new RelpPeerPolicy(settings, authMode, role, events),
    driver: 'gtls', role, authMode: settings.certFile === null ? 'anon' : 'x509/fingerprint', permitExpired: 'off', permittedPeers: settings.permittedPeers,
    checkExtendedKeyPurpose: false, prioritizeSan: false, verifyDepth: null, revocationCheck: false, caFile: settings.caFile, caExtraFiles: null, crlFile: null,
    certFile: settings.certFile, keyFile: settings.keyFile, remoteSni: null, priorityString: settings.priorityString, connectHost: null, runtime: context.runtime,
  };
}

const TLS_LIBRARIES: readonly string[] = ['gnutls', 'openssl'];

export function checkTlsLibrary(name: string | null, reportGeneric: (message: string) => void, warn: (message: string) => void): void {
  if (name === null || TLS_LIBRARIES.includes(name.toLowerCase())) return;
  reportGeneric(`invalid tls lib '${name}' requested; this version of librelp only supports 'gnutls', 'openssl'`);
  warn(`tlslib '${name}' not accepted as valid by librelp - using default`);
}
