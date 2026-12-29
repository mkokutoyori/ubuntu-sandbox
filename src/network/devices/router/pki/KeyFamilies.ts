import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { materialToPrivateKey, privateKeyToMaterial } from '@/crypto/rsa';
import { routerRsaKey, type RouterRsaKey } from '../../../ipsec/RouterRsaKey';
import type { CiscoSecurityConfig, CryptoRsaKey } from '../security/CiscoSecurityConfig';
import { ecKeySizeOf, withEcKey } from './EcKeyPairs';
import type { ExportableKey, Refused } from './KeyPairPem';

export interface KeyStore {
  readonly security: CiscoSecurityConfig;
  readonly hostname: string;
}

export interface ImportedKeyPair {
  readonly label: string;
  readonly exportable: boolean;
  readonly generatedAtMs: number;
  readonly privateKey: PkiPrivateKey;
}

export interface KeyFamily {
  readonly usage: string;
  readonly fileSuffix: string;
  readonly importing: { readonly public: string; readonly private: string };
  find(store: KeyStore, label: string): ExportableKey | null;
  keep(store: KeyStore, imported: ImportedKeyPair): Refused | null;
}

export function rsaKeyOf(hostname: string, key: Pick<CryptoRsaKey, 'modulus' | 'material'>): RouterRsaKey | null {
  if (key.material === undefined) return routerRsaKey(hostname, key.modulus);
  const privateKey = materialToPrivateKey(key.material);
  return privateKey === null ? null : { privateKey, publicKey: { n: privateKey.n, e: privateKey.e } };
}

export const EC_KEYS: KeyFamily = {
  usage: 'Signature',
  fileSuffix: '-sign',
  importing: { public: '% Importing public Signature key or certificate PEM file...', private: '% Importing private Signature key PEM file...' },
  find: ({ security }, label) => security.ecKeys.find((key) => key.label === label) ?? null,
  keep: ({ security }, { label, exportable, generatedAtMs, privateKey }) => {
    const size = ecKeySizeOf(privateKey);
    if (size === null) return { error: '% The private key is not an EC key of 256, 384 or 521 bits' };
    security.ecKeys = withEcKey(security.ecKeys, { label, size, generatedAtMs, exportable, privateKey });
    return null;
  },
};

export const RSA_KEYS: KeyFamily = {
  usage: 'General Purpose',
  fileSuffix: '',
  importing: { public: '% Importing public key or certificate PEM file...', private: '% Importing private key PEM file...' },
  find: ({ security, hostname }, label) => {
    const record = security.cryptoKeys.find((key) => key.label === label);
    if (!record) return null;
    const key = rsaKeyOf(hostname, record);
    return { exportable: record.exportable === true, privateKey: key && { algorithm: 'rsa', material: privateKeyToMaterial(key.privateKey) } };
  },
  keep: ({ security }, { label, exportable, generatedAtMs, privateKey }) => {
    const key = privateKey.algorithm === 'rsa' ? materialToPrivateKey(privateKey.material) : null;
    if (key === null) return { error: '% The private key is not an RSA key' };
    const record: CryptoRsaKey = { label, modulus: key.n.toString(2).length, general: true, generatedAtMs, exportable, material: privateKey.material };
    security.cryptoKeys = [...security.cryptoKeys.filter((known) => known.label !== label), record];
    return null;
  },
};
