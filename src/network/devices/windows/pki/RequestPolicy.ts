import type { X509CertificateFields } from '@/network/pki/X509Certificate';
import type { SignatureDigest } from '@/network/pki/signatureAlgorithms';
import { sectionsOfInf, type InfEntry } from './InfFile';

type KeyUsage = NonNullable<NonNullable<X509CertificateFields['extensions']>['keyUsage']>[number];

export interface RequestPolicy {
  readonly subject: string;
  readonly algorithm: 'rsa' | 'ecdsa';
  readonly keyLength: number;
  readonly digest: SignatureDigest;
  readonly keyUsage: readonly KeyUsage[];
  readonly extKeyUsage: readonly string[];
  readonly subjectAltNames: readonly string[];
  readonly exportable: boolean;
  readonly template: string | null;
}

export type PolicyReading = { readonly policy: RequestPolicy } | { readonly refused: string };

const USAGE_BITS: readonly (readonly [number, string, KeyUsage])[] = [
  [0x80, 'CERT_DIGITAL_SIGNATURE_KEY_USAGE', 'digitalSignature'],
  [0x40, 'CERT_NON_REPUDIATION_KEY_USAGE', 'nonRepudiation'],
  [0x20, 'CERT_KEY_ENCIPHERMENT_KEY_USAGE', 'keyEncipherment'],
  [0x10, 'CERT_DATA_ENCIPHERMENT_KEY_USAGE', 'dataEncipherment'],
  [0x08, 'CERT_KEY_AGREEMENT_KEY_USAGE', 'keyAgreement'],
  [0x04, 'CERT_KEY_CERT_SIGN_KEY_USAGE', 'keyCertSign'],
  [0x02, 'CERT_CRL_SIGN_KEY_USAGE', 'cRLSign'],
];

const PURPOSES: Readonly<Record<string, string>> = {
  '1.3.6.1.5.5.7.3.1': 'serverAuth', '1.3.6.1.5.5.7.3.2': 'clientAuth',
  '1.3.6.1.5.5.7.3.3': 'codeSigning', '1.3.6.1.5.5.7.3.4': 'emailProtection',
};

const DIGESTS: readonly SignatureDigest[] = ['sha256', 'sha384', 'sha512', 'sha1'];
const WITHOUT_EFFECT = new Set(['keyspec', 'providername', 'providertype', 'silent', 'friendlyname', 'keyusageproperty']);
const SUBJECT_ALT_NAME = '2.5.29.17';

const flag = (value: string): boolean => /^true$/i.test(value);

function usagesOf(value: string): readonly KeyUsage[] | null {
  const words = value.split('|').map((word) => word.trim()).filter((word) => word !== '');
  const mask = words.reduce<number | null>((sum, word) => {
    const bit = /^(0x)?[0-9a-f]+$/i.test(word) ? Number.parseInt(word.replace(/^0x/i, ''), word.toLowerCase().startsWith('0x') ? 16 : 10)
      : USAGE_BITS.find(([, name]) => name === word.toUpperCase())?.[0];
    return sum === null || bit === undefined ? null : sum | bit;
  }, 0);
  return mask === null ? null : USAGE_BITS.filter(([bit]) => (mask & bit) !== 0).map(([, , name]) => name);
}

function keyOf(algorithm: string | undefined, length: string | undefined): Pick<RequestPolicy, 'algorithm' | 'keyLength'> | null {
  const curve = /^ECDSA_P(256|384|521)$/i.exec(algorithm ?? '');
  if (curve !== null) return { algorithm: 'ecdsa', keyLength: Number(curve[1]) };
  if (algorithm !== undefined && !/^RSA$/i.test(algorithm)) return null;
  const bits = Number(length ?? '2048');
  return Number.isInteger(bits) && bits >= 512 && bits <= 16384 ? { algorithm: 'rsa', keyLength: bits } : null;
}

function namesOf(extensions: readonly InfEntry[]): readonly string[] | null {
  const text = extensions.map(({ value }) => value.replace(/^\{text\}/i, '')).join('');
  const names: string[] = [];
  for (const part of text.split('&').map((piece) => piece.trim()).filter((piece) => piece !== '')) {
    const [, kind, value] = /^(dns|ipaddress|email|url|upn)=(.+)$/i.exec(part) ?? [];
    const prefix = { dns: 'DNS', ipaddress: 'IP', email: 'email', url: 'URI' }[(kind ?? '').toLowerCase()];
    if (prefix === undefined) return null;
    names.push(`${prefix}:${value}`);
  }
  return names;
}

export function readRequestPolicy(text: string): PolicyReading {
  const sections = sectionsOfInf(text);
  const request = new Map((sections.get('newrequest') ?? []).map(({ key, value }) => [key.toLowerCase(), value]));
  if (request.size === 0) return { refused: 'NewRequest' };
  const known = new Set(['subject', 'keyalgorithm', 'keylength', 'hashalgorithm', 'keyusage', 'exportable', 'machinekeyset', 'requesttype', ...WITHOUT_EFFECT]);
  const foreign = [...request.keys()].find((key) => !known.has(key));
  if (foreign !== undefined) return { refused: foreign };
  if (!flag(request.get('machinekeyset') ?? 'false')) return { refused: 'MachineKeySet' };
  if (!/^(pkcs10|1)$/i.test(request.get('requesttype') ?? 'pkcs10')) return { refused: 'RequestType' };
  const key = keyOf(request.get('keyalgorithm'), request.get('keylength'));
  if (key === null) return { refused: 'KeyAlgorithm' };
  const digest = DIGESTS.find((name) => name === (request.get('hashalgorithm') ?? 'sha256').toLowerCase());
  if (digest === undefined) return { refused: 'HashAlgorithm' };
  const keyUsage = usagesOf(request.get('keyusage') ?? '');
  if (keyUsage === null) return { refused: 'KeyUsage' };
  const purposes = (sections.get('enhancedkeyusageextension') ?? []).map(({ value }) => PURPOSES[value]);
  if (purposes.some((purpose) => purpose === undefined)) return { refused: 'OID' };
  const extensions = sections.get('extensions') ?? [];
  if (extensions.some(({ key: name }) => name !== SUBJECT_ALT_NAME && name.toLowerCase() !== '_continue_')) return { refused: 'Extensions' };
  const subjectAltNames = namesOf(extensions);
  if (subjectAltNames === null) return { refused: SUBJECT_ALT_NAME };
  const template = (sections.get('requestattributes') ?? []).find((entry) => entry.key.toLowerCase() === 'certificatetemplate')?.value ?? null;
  return {
    policy: {
      subject: request.get('subject') ?? '', ...key, digest, keyUsage, extKeyUsage: purposes,
      subjectAltNames, exportable: flag(request.get('exportable') ?? 'false'), template,
    },
  };
}
