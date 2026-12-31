import { belongsTo } from '@/network/devices/deviceFamilies';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { Router } from '@/network/devices/Router';
import type { Switch } from '@/network/devices/Switch';
import type { CryptoEcKey, CryptoEdKey } from '@/network/devices/router/pki/EcKeyPairs';
import { installTrustpointIdentities } from '@/network/devices/router/pki/TrustpointIdentity';
import type { CryptoRsaKey, PkiTrustpoint, PkiTrustpool, RsaKeyUsage } from '@/network/devices/router/security/CiscoSecurityConfig';
import { getSecurityConfig } from '@/network/devices/shells/cisco/CiscoSecurityCommands';
import { certToPem, crlToPem, pemToCert, pemToCrl, pemToPrivateKey, privateKeyToPem } from '@/network/pki/pem';
import { reserveCertificateSerial } from '@/network/pki/serialReservation';

interface SavedTrustpoint {
  name: string;
  authority?: string;
  certificate?: string;
  privateKey?: string;
  keyExportable?: boolean;
  crl?: string;
  crlOrigin?: string;
}

type SavedEcKey = Omit<CryptoEcKey, 'privateKey'> & { privateKey: string };

type SavedEdKey = Omit<CryptoEdKey, 'privateKey'> & { privateKey: string };

type SavedRsaKey = Omit<CryptoRsaKey, 'usage'> & { readonly usage?: RsaKeyUsage; readonly general?: boolean };

export interface CiscoPkiState {
  rsaKeys?: SavedRsaKey[];
  ecKeys?: SavedEcKey[];
  edKeys?: SavedEdKey[];
  trustpoints?: SavedTrustpoint[];
  trustpool?: string[];
  masterKey?: string;
}

const savedTrustpoint = (trustpoint: PkiTrustpoint): SavedTrustpoint => ({
  name: trustpoint.name,
  ...(trustpoint.caCert ? { authority: certToPem(trustpoint.caCert) } : {}),
  ...(trustpoint.localCert ? { certificate: certToPem(trustpoint.localCert) } : {}),
  ...(trustpoint.localKey ? { privateKey: privateKeyToPem(trustpoint.localKey) } : {}),
  ...(trustpoint.keyExportable ? { keyExportable: true } : {}),
  ...(trustpoint.crl ? { crl: crlToPem(trustpoint.crl) } : {}),
  ...(trustpoint.crlOrigin ? { crlOrigin: trustpoint.crlOrigin } : {}),
});

export function captureCiscoPki(device: Router | Switch): CiscoPkiState | undefined {
  if (!device.getOSType().startsWith('cisco')) return undefined;
  const security = getSecurityConfig(device);
  const masterKey = security.secrets.storedMasterKey;
  const state: CiscoPkiState = { ...(masterKey === null ? {} : { masterKey }), ...pkiStateOf(security) };
  return Object.keys(state).length > 0 ? state : undefined;
}

export interface PkiHolder {
  readonly pkiTrustpoints: ReadonlyMap<string, PkiTrustpoint>;
  cryptoKeys: CryptoRsaKey[];
  ecKeys: CryptoEcKey[];
  edKeys?: CryptoEdKey[];
  ensurePkiTrustpoint(name: string): PkiTrustpoint;
  readonly trustpool?: PkiTrustpool;
}

const savedKey = <Key extends CryptoEdKey>(key: Key): Omit<Key, 'privateKey'> & { privateKey: string } => ({ ...key, privateKey: privateKeyToPem(key.privateKey) });

const restoredKeys = <Key extends SavedEdKey>(saved: readonly Key[] | undefined) => (saved ?? []).flatMap((key) => {
  const privateKey = pemToPrivateKey(key.privateKey);
  return privateKey ? [{ ...key, privateKey }] : [];
});

export function pkiStateOf(security: PkiHolder): CiscoPkiState {
  const trustpoints = [...security.pkiTrustpoints.values()].filter((trustpoint) => trustpoint.caCert ?? trustpoint.localCert).map(savedTrustpoint);
  return {
    ...(security.cryptoKeys.length > 0 ? { rsaKeys: security.cryptoKeys.map((key) => ({ ...key })) } : {}),
    ...(security.ecKeys.length > 0 ? { ecKeys: security.ecKeys.map(savedKey) } : {}),
    ...(security.edKeys !== undefined && security.edKeys.length > 0 ? { edKeys: security.edKeys.map(savedKey) } : {}),
    ...(trustpoints.length > 0 ? { trustpoints } : {}),
    ...(security.trustpool !== undefined && security.trustpool.certificates.length > 0 ? { trustpool: security.trustpool.certificates.map(certToPem) } : {}),
  };
}

export function restoreCiscoKeyPairs(device: Router | Switch, saved: CiscoPkiState): void {
  const security = getSecurityConfig(device);
  if (saved.masterKey !== undefined) security.secrets.changeMasterKey(saved.masterKey, false);
  restoreKeyPairs(security, saved);
  if (saved.rsaKeys) device._refreshSshAvailability();
}

export function restoreKeyPairs(security: PkiHolder, saved: CiscoPkiState): void {
  security.ecKeys = restoredKeys(saved.ecKeys);
  if (saved.edKeys !== undefined) security.edKeys = restoredKeys(saved.edKeys);
  if (!saved.rsaKeys) return;
  security.cryptoKeys = saved.rsaKeys.map(({ general, ...key }) => ({ ...key, usage: key.usage ?? (general === false ? 'signature' : 'general') }));
}

export function restoreCiscoTrustpoints(device: Router | Switch, saved: CiscoPkiState): void {
  restoreTrustpoints(getSecurityConfig(device), saved);
  if (belongsTo('CiscoRouter', device)) installTrustpointIdentities(device);
}

export function restoreTrustpoints(security: PkiHolder, saved: CiscoPkiState): void {
  if (security.trustpool !== undefined && saved.trustpool !== undefined) security.trustpool.certificates = saved.trustpool.flatMap((pem) => pemToCert(pem) ?? []);
  for (const entry of saved.trustpoints ?? []) {
    const trustpoint = security.ensurePkiTrustpoint(entry.name);
    trustpoint.caCert = (entry.authority && pemToCert(entry.authority)) || undefined;
    trustpoint.localCert = (entry.certificate && pemToCert(entry.certificate)) || undefined;
    trustpoint.localKey = (entry.privateKey && pemToPrivateKey(entry.privateKey)) || undefined;
    trustpoint.keyExportable = entry.keyExportable;
    trustpoint.crl = (entry.crl && pemToCrl(entry.crl)) || undefined;
    trustpoint.crlOrigin = entry.crlOrigin;
    for (const certificate of [trustpoint.caCert, trustpoint.localCert]) if (certificate) reserveCertificateSerial(certificate.serialNumber);
  }
}
