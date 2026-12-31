import type { X509Certificate } from '@/network/pki/X509Certificate';
import { canonicalAttributeType, splitDistinguishedName } from '@/network/pki/der/DistinguishedName';

export type NameField = 'subject-name' | 'issuer-name' | 'alt-subject-name' | 'unstructured-subject-name' | 'name' | 'serial-number';
export type DateField = 'valid-start' | 'expires-on';
export type NameOperator = 'eq' | 'ne' | 'co' | 'nc';
export type DateOperator = 'eq' | 'ne' | 'lt' | 'ge';

export type CertificateCriterion =
  | { readonly kind: 'name'; readonly field: NameField; readonly attribute?: string; readonly operator: NameOperator; readonly value: string }
  | { readonly kind: 'date'; readonly field: DateField; readonly operator: DateOperator; readonly value: string; readonly atMs: number };

export interface CertificateMap {
  readonly label: string;
  readonly sequence: number;
  readonly criteria: CertificateCriterion[];
}

export const criterionLine = (criterion: CertificateCriterion): string => {
  const attribute = criterion.kind === 'name' && criterion.attribute !== undefined ? ` attr ${criterion.attribute}` : '';
  return `${criterion.field}${attribute} ${criterion.operator} ${criterion.value}`;
};

export const certificateMapLines = (maps: readonly CertificateMap[], family: 'pki' | 'ca' = 'pki'): string[] =>
  maps.flatMap((map) => [`crypto ${family} certificate map ${map.label} ${map.sequence}`, ...map.criteria.map((criterion) => ` ${criterionLine(criterion)}`)]);

const comparable = (text: string): string => text.toLowerCase().replace(/\s*([=,])\s*/g, '$1').trim();

const unstructured = (certificate: X509Certificate): string[] =>
  splitDistinguishedName(certificate.subject).filter(({ type }) => type === 'unstructuredName').map(({ value }) => value);

const alternative = ({ extensions }: X509Certificate): string[] => (extensions?.subjectAltName ?? []).map((name) => name.replace(/^(?:dns|email|ip(?: address)?):/i, ''));

const NAMES: Readonly<Record<NameField, (certificate: X509Certificate) => readonly string[]>> = {
  'subject-name': ({ subject }) => [subject],
  'issuer-name': ({ issuer }) => [issuer],
  'alt-subject-name': alternative,
  'unstructured-subject-name': unstructured,
  name: (certificate) => [certificate.subject, ...alternative(certificate), ...unstructured(certificate)],
  'serial-number': ({ serialNumber }) => [serialNumber],
};

export const NAME_TAGS: Readonly<Record<string, string>> = {
  dnq: 'dnQualifier', genq: 'generationQualifier', i: 'initials', gn: 'GN', n: 'name', sn: 'SN', ip: 'unstructuredAddress', ser: 'serialNumber', uname: 'unstructuredName',
  ea: 'emailAddress', t: 'title', o: 'O', l: 'L', sp: 'ST', c: 'C', ou: 'OU', cn: 'CN',
};

function nameHolds(criterion: CertificateCriterion & { kind: 'name' }, certificate: X509Certificate): boolean {
  const wanted = comparable(criterion.value);
  const { attribute } = criterion;
  const names = NAMES[criterion.field](certificate)
    .flatMap((name) => (attribute === undefined ? [name] : splitDistinguishedName(name).filter(({ type }) => canonicalAttributeType(type) === canonicalAttributeType(NAME_TAGS[attribute] ?? attribute)).map(({ value }) => value))).map(comparable);
  const found = criterion.operator === 'eq' || criterion.operator === 'ne'
    ? names.includes(wanted) : names.some((name) => name.includes(wanted));
  return criterion.operator === 'eq' || criterion.operator === 'co' ? found : !found;
}

function dateHolds(criterion: CertificateCriterion & { kind: 'date' }, certificate: X509Certificate): boolean {
  const date = criterion.field === 'valid-start' ? certificate.notBefore : certificate.notAfter;
  if (criterion.operator === 'lt') return date < criterion.atMs;
  if (criterion.operator === 'ge') return date >= criterion.atMs;
  return (date === criterion.atMs) === (criterion.operator === 'eq');
}

export function certificateMapPermits(maps: readonly CertificateMap[], label: string, certificate: X509Certificate): boolean {
  return maps.some((map) => map.label === label && map.criteria.length > 0
    && map.criteria.every((criterion) => (criterion.kind === 'name' ? nameHolds(criterion, certificate) : dateHolds(criterion, certificate))));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseMapDate(text: string, offsetMinutes: number): number | null {
  const parts = /^(\d{1,2}|[a-z]{3})\s+(\d{1,2})\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}):(\d{2}))?(\s+utc)?$/i.exec(text.trim());
  if (!parts) return null;
  const named = MONTHS.indexOf(parts[1].toLowerCase());
  const [day, month] = named >= 0 ? [Number(parts[2]), named] : [Number(parts[1]), Number(parts[2]) - 1];
  const [hour, minute, second] = [parts[4], parts[5], parts[6]].map((unit) => Number(unit ?? 0));
  const date = new Date(Date.UTC(Number(parts[3]), month, day, hour, minute, second));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return null;
  return date.getTime() - (parts[7] ? 0 : offsetMinutes * 60_000);
}
