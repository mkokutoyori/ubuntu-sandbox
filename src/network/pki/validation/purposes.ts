import { EXTENDED_KEY_USAGE_OIDS } from '../der/X509Der';
import { trustOf } from '../CertificateTrust';
import { KEY_USAGE, lacksNetscapeType, lacksUsage, NETSCAPE_TYPE, type CertificateFacts } from './CertificateFacts';

export type TrustSetting = 'default' | 'compatible' | 'sslClient' | 'sslServer' | 'email' | 'timeStamping' | 'ocspSigning';
export type TrustVerdict = 'trusted' | 'rejected' | 'untrusted';

const GOVERNMENT_CRYPTO = ['1.3.6.1.4.1.311.10.3.3', '2.16.840.1.113730.4.1'] as const;
const { serverAuth, clientAuth, emailProtection, timeStamping, anyExtendedKeyUsage } = EXTENDED_KEY_USAGE_OIDS;

const KNOWN_USAGES: ReadonlySet<string> = new Set([
  serverAuth, clientAuth, emailProtection, EXTENDED_KEY_USAGE_OIDS.codeSigning, ...GOVERNMENT_CRYPTO, EXTENDED_KEY_USAGE_OIDS.OCSPSigning, timeStamping,
  '1.3.6.1.5.5.7.3.10', anyExtendedKeyUsage,
]);

const V1_ROOT = 3;
const KEY_USAGE_ONLY = 4;
const NETSCAPE_ONLY = 5;

export function authorityGrade(facts: CertificateFacts): number {
  if (facts.invalid || lacksUsage(facts, KEY_USAGE.keyCertSign)) return 0;
  if (facts.constrained) return facts.authority ? 1 : 0;
  if (facts.version === 1 && facts.selfSigned) return V1_ROOT;
  if (facts.keyUsage !== null) return KEY_USAGE_ONLY;
  return facts.netscapeType !== null && (facts.netscapeType & NETSCAPE_TYPE.anyCa) !== 0 ? NETSCAPE_ONLY : 0;
}

const lacksExtendedUsage = (facts: CertificateFacts, ...usages: readonly string[]): boolean =>
  facts.extendedKeyUsages !== null && !facts.extendedKeyUsages.some((usage) => usages.includes(usage));

function netscapeAuthority(facts: CertificateFacts, type: number): number {
  const grade = authorityGrade(facts);
  return grade === NETSCAPE_ONLY && ((facts.netscapeType ?? 0) & type) === 0 ? 0 : grade;
}

const sslAuthority = (facts: CertificateFacts): number => Math.min(1, netscapeAuthority(facts, NETSCAPE_TYPE.sslCa));

function sslClient(facts: CertificateFacts, authority: boolean): number {
  if (lacksExtendedUsage(facts, clientAuth)) return 0;
  if (authority) return sslAuthority(facts);
  return lacksUsage(facts, KEY_USAGE.digitalSignature | KEY_USAGE.keyAgreement) || lacksNetscapeType(facts, NETSCAPE_TYPE.sslClient) ? 0 : 1;
}

function sslServer(facts: CertificateFacts, authority: boolean): number {
  if (lacksExtendedUsage(facts, serverAuth, ...GOVERNMENT_CRYPTO)) return 0;
  if (authority) return sslAuthority(facts);
  const usages = KEY_USAGE.digitalSignature | KEY_USAGE.keyEncipherment | KEY_USAGE.keyAgreement;
  return lacksNetscapeType(facts, NETSCAPE_TYPE.sslServer) || lacksUsage(facts, usages) ? 0 : 1;
}

function smime(facts: CertificateFacts, authority: boolean, usages: number): number {
  if (lacksExtendedUsage(facts, emailProtection)) return 0;
  if (authority) return netscapeAuthority(facts, NETSCAPE_TYPE.smimeCa);
  const { netscapeType } = facts;
  const grade = netscapeType === null || (netscapeType & NETSCAPE_TYPE.smime) !== 0 ? 1 : (netscapeType & NETSCAPE_TYPE.sslClient) !== 0 ? 2 : 0;
  return grade === 0 || lacksUsage(facts, usages) ? 0 : grade;
}

function timeStamp(facts: CertificateFacts, authority: boolean): number {
  if (authority) return authorityGrade(facts);
  const signing = KEY_USAGE.nonRepudiation | KEY_USAGE.digitalSignature;
  if (facts.keyUsage !== null && ((facts.keyUsage & ~signing) !== 0 || (facts.keyUsage & signing) === 0)) return 0;
  const usages = facts.extendedKeyUsages?.filter((usage) => KNOWN_USAGES.has(usage)) ?? [];
  return usages.length > 0 && usages.every((usage) => usage === timeStamping) && facts.extendedKeyUsageCritical ? 1 : 0;
}

export interface PurposeDefinition {
  readonly name: string;
  readonly title: string;
  readonly trust: TrustSetting;
  readonly check: (facts: CertificateFacts, authority: boolean) => number;
}

export const PURPOSES: readonly PurposeDefinition[] = [
  { name: 'sslclient', title: 'SSL client', trust: 'sslClient', check: sslClient },
  { name: 'sslserver', title: 'SSL server', trust: 'sslServer', check: sslServer },
  {
    name: 'nssslserver', title: 'Netscape SSL server', trust: 'sslServer',
    check: (facts, authority) => (sslServer(facts, authority) === 0 || (!authority && lacksUsage(facts, KEY_USAGE.keyEncipherment)) ? 0 : 1),
  },
  { name: 'smimesign', title: 'S/MIME signing', trust: 'email', check: (facts, authority) => smime(facts, authority, KEY_USAGE.digitalSignature | KEY_USAGE.nonRepudiation) },
  { name: 'smimeencrypt', title: 'S/MIME encryption', trust: 'email', check: (facts, authority) => smime(facts, authority, KEY_USAGE.keyEncipherment) },
  { name: 'crlsign', title: 'CRL signing', trust: 'compatible', check: (facts, authority) => (authority ? authorityGrade(facts) : lacksUsage(facts, KEY_USAGE.crlSign) ? 0 : 1) },
  { name: 'any', title: 'Any Purpose', trust: 'default', check: () => 1 },
  { name: 'ocsphelper', title: 'OCSP helper', trust: 'compatible', check: (facts, authority) => (authority ? authorityGrade(facts) : 1) },
  { name: 'timestampsign', title: 'Time Stamp signing', trust: 'timeStamping', check: timeStamp },
];

export type PurposeName = 'sslclient' | 'sslserver' | 'nssslserver' | 'smimesign' | 'smimeencrypt' | 'crlsign' | 'any' | 'ocsphelper' | 'timestampsign';

export function purposeNamed(name: PurposeName): PurposeDefinition {
  return PURPOSES.find((purpose) => purpose.name === name)!;
}

export function purposeGrade(name: PurposeName, facts: CertificateFacts, authority: boolean): number {
  return facts.invalid ? -1 : purposeNamed(name).check(facts, authority);
}

const TRUST_USAGES: Readonly<Record<Exclude<TrustSetting, 'compatible'>, string>> = {
  default: anyExtendedKeyUsage, sslClient: clientAuth, sslServer: serverAuth, email: emailProtection, timeStamping, ocspSigning: EXTENDED_KEY_USAGE_OIDS.OCSPSigning,
};

export function trustVerdict(facts: CertificateFacts, setting: TrustSetting, acceptsSelfSigned: boolean): TrustVerdict {
  const compatible = (): TrustVerdict => (!facts.invalid && acceptsSelfSigned && facts.selfSigned ? 'trusted' : 'untrusted');
  if (setting === 'compatible') return compatible();
  const exact = setting === 'default' || setting === 'ocspSigning';
  const names = (usages: readonly string[]): boolean =>
    usages.some((usage) => usage === TRUST_USAGES[setting] || (usage === anyExtendedKeyUsage && !exact));
  const { trusted, rejected } = trustOf(facts.certificate) ?? {};
  if (rejected !== undefined && names(rejected)) return 'rejected';
  if (trusted !== undefined) return names(trusted) ? 'trusted' : 'rejected';
  return setting === 'ocspSigning' ? 'untrusted' : compatible();
}
