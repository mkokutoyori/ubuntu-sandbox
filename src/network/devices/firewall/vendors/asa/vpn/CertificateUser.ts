import { splitDistinguishedName } from '@/network/pki/der/DistinguishedName';

const SUBJECT_TYPES = {
  C: 'C', CN: 'CN', DNQ: 'dnQualifier', EA: 'emailAddress', GENQ: 'generationQualifier', GN: 'GN', I: 'initials', L: 'L', N: 'name', O: 'O', OU: 'OU', SER: 'serialNumber', SN: 'SN', SP: 'ST', T: 'title', UID: 'UID',
} as const;

const ENTIRE_NAME = 'use-entire-name';
const USUAL_FIELDS: readonly CertificateUserField[] = ['CN', 'OU'];

export type CertificateUserField = keyof typeof SUBJECT_TYPES | typeof ENTIRE_NAME;

export function readCertificateUserFields(words: readonly string[]): readonly CertificateUserField[] | undefined {
  const [primary, secondary, ...more] = words;
  if (primary === ENTIRE_NAME) return secondary === undefined ? [ENTIRE_NAME] : undefined;
  const known = (word: string): word is keyof typeof SUBJECT_TYPES => Object.keys(SUBJECT_TYPES).includes(word);
  if (more.length > 0 || primary === undefined || !known(primary) || (secondary !== undefined && (secondary === 'CN' || !known(secondary)))) return undefined;
  return words as readonly CertificateUserField[];
}

export function userInCertificate(subject: string, fields: readonly CertificateUserField[] = USUAL_FIELDS): string | undefined {
  const attributes = splitDistinguishedName(subject);
  for (const field of fields) {
    if (field === ENTIRE_NAME) return subject;
    const found = attributes.filter(({ type }) => type === SUBJECT_TYPES[field]).at(-1)?.value;
    if (found !== undefined) return found;
  }
  return undefined;
}
