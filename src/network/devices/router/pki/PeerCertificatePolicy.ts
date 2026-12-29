import type { X509Certificate } from '@/network/pki/X509Certificate';
import { splitDistinguishedName } from '@/network/pki/der/DistinguishedName';
import type { PeerAuthorization } from '@/network/ipsec/IkeCertAuthConfig';
import type { PkiTrustpoint } from '../security/CiscoSecurityConfig';
import { displayedSerial } from './CertificateDisplay';
import { parseMapDate } from './CertificateMap';

export const CERTIFICATE_LENIENCIES = ['allow expired-certificate', 'skip revocation-check', 'skip authorization-check'] as const;
export type CertificateLeniency = (typeof CERTIFICATE_LENIENCIES)[number];

export interface CertificateMatch {
  readonly label: string;
  readonly leniency?: CertificateLeniency;
}

export const certificateMatchLine = ({ label, leniency }: CertificateMatch): string =>
  `match certificate ${label}${leniency === undefined ? '' : ` ${leniency}`}`;

type MapPermits = (label: string, certificate: X509Certificate) => boolean;

export function certificateIsLenient(
  matches: readonly CertificateMatch[] | undefined, leniency: CertificateLeniency, certificate: X509Certificate, permits: MapPermits,
): boolean {
  return (matches ?? []).some((match) => match.leniency === leniency && permits(match.label, certificate));
}

export function certificateIsAcceptable(matches: readonly CertificateMatch[] | undefined, certificate: X509Certificate, permits: MapPermits): boolean {
  if (!matches?.some(({ leniency }) => leniency === undefined)) return true;
  return matches.some(({ label }) => permits(label, certificate));
}

export const AAA_USERNAME_FIELDS = {
  all: 'Entire distinguished name of the certificate',
  commonname: 'Certificate common name',
  country: 'Certificate country',
  email: 'Certificate email',
  ipaddress: 'Certificate ipaddress',
  locality: 'Certificate locality',
  organization: 'Certificate organization',
  organizationalunit: 'Certificate organizational unit',
  postalcode: 'Certificate postal code',
  serialnumber: 'Certificate serial number',
  state: 'Certificate state field',
  streetaddress: 'Certificate street address',
  title: 'Certificate title',
  unstructuredname: 'Certificate unstructured name',
} as const;
export type AaaUsernameField = keyof typeof AAA_USERNAME_FIELDS;

const NAME_TYPES: Readonly<Record<Exclude<AaaUsernameField, 'all'>, string>> = {
  commonname: 'CN', country: 'C', email: 'emailAddress', ipaddress: 'unstructuredAddress', locality: 'L', organization: 'O', organizationalunit: 'OU',
  postalcode: 'postalCode', serialnumber: 'serialNumber', state: 'ST', streetaddress: 'street', title: 'title', unstructuredname: 'unstructuredName',
};

export function aaaUsernameOf({ subject }: X509Certificate, field: AaaUsernameField = 'unstructuredname'): string | null {
  if (field === 'all') return subject;
  return splitDistinguishedName(subject).find(({ type }) => type === NAME_TYPES[field])?.value ?? null;
}

export const PKI_AAA_PASSWORD = 'cisco';

export interface PkiAaaHost {
  now(): number;
  clockOffsetMinutes(): number;
  authorizeNetwork(list: string, username: string): Promise<readonly string[] | null>;
}

const REFUSED: PeerAuthorization = { granted: false };

const comparableSerial = (serial: string): string => displayedSerial(serial.toLowerCase()).replace(/^0+(?=.)/, '');

function lifetimeEnd(text: string, offsetMinutes: number): number | null {
  const parts = /^(\d{1,2}:\d{2})\s+([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})$/i.exec(text.trim());
  return parts === null ? null : parseMapDate(`${parts[2]} ${parts[3]} ${parts[4]} ${parts[1]}:00`, offsetMinutes);
}

function judgeReply(pairs: ReadonlyMap<string, string>, trustpoint: string, certificate: X509Certificate, host: PkiAaaHost): PeerAuthorization {
  if (pairs.get('cert-application') !== 'all') return REFUSED;
  const label = pairs.get('cert-trustpoint');
  const serial = pairs.get('cert-serial');
  const excluded = pairs.get('cert-serial-not');
  const own = comparableSerial(certificate.serialNumber);
  if (label !== undefined && label !== trustpoint) return REFUSED;
  if (serial !== undefined && comparableSerial(serial) !== own) return REFUSED;
  if (excluded !== undefined && comparableSerial(excluded) === own) return REFUSED;
  const end = pairs.get('cert-lifetime-end');
  if (end === undefined) return { granted: true };
  const extendedUntilMs = label === undefined || serial === undefined ? null : lifetimeEnd(end, host.clockOffsetMinutes());
  return extendedUntilMs === null || extendedUntilMs < host.now() ? REFUSED : { granted: true, extendedUntilMs };
}

export async function authorizeThroughAaa(trustpoint: PkiTrustpoint, certificate: X509Certificate, host: PkiAaaHost): Promise<PeerAuthorization> {
  const username = aaaUsernameOf(certificate, trustpoint.authorizationUsername);
  if (trustpoint.authorizationList === undefined || username === null) return REFUSED;
  const reply = await host.authorizeNetwork(trustpoint.authorizationList, username);
  if (reply === null) return REFUSED;
  const pairs = new Map(reply.map((pair) => pair.replace(/^pki:/, '')).map((pair) => {
    const at = pair.search(/[=*]/);
    return [pair.slice(0, at), pair.slice(at + 1)] as const;
  }));
  return judgeReply(pairs, trustpoint.name, certificate, host);
}
