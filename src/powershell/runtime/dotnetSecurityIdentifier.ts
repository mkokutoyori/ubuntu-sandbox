import type { PSValue } from './PSEnvironment';
import { registerPSDisplayFormatter } from './PSExpansion';

export const SECURITY_IDENTIFIER_TYPE = 'System.Security.Principal.SecurityIdentifier';

registerPSDisplayFormatter(SECURITY_IDENTIFIER_TYPE, (sid) => String(sid.Value));

const SID_TEXT = /^S-1-(\d+)((?:-\d+)+)$/i;
const ACCOUNT_SID = /^(S-1-5-21-\d+-\d+-\d+)(?:-\d+)?$/;
const FIXED_BYTES = 8;
const BYTES_PER_SUB_AUTHORITY = 4;
const DOMAIN_SUB_AUTHORITIES = 4;

function identifier(value: string, subAuthorities: number, domain: PSValue): Record<string, PSValue> {
  const record = {
    BinaryLength: FIXED_BYTES + BYTES_PER_SUB_AUTHORITY * subAuthorities,
    AccountDomainSid: domain,
    Value: value,
  };
  return Object.defineProperties(record, {
    __type__: { value: SECURITY_IDENTIFIER_TYPE, enumerable: false },
    toString: { value: () => value, enumerable: false },
  });
}

function domainIdentifier(value: string): PSValue {
  const domain = identifier(value, DOMAIN_SUB_AUTHORITIES, null);
  Object.defineProperty(domain, 'AccountDomainSid', { value: domain, enumerable: false });
  return domain;
}

export function parseSecurityIdentifier(text: string): PSValue | null {
  const match = SID_TEXT.exec(text.trim());
  if (match === null) return null;
  const value = `S-1-${match[1]}${match[2]}`;
  const domain = ACCOUNT_SID.exec(value)?.[1];
  if (domain === value) return domainIdentifier(value);
  return identifier(value, match[2].split('-').length - 1, domain === undefined ? null : domainIdentifier(domain));
}

export function securityIdentifierOrNull(sid: string | null | undefined): PSValue {
  return sid === null || sid === undefined ? null : parseSecurityIdentifier(sid);
}

export function securityIdentifierText(value: unknown): string | null {
  if (value === null || typeof value !== 'object') return null;
  const record = value as { __type__?: unknown; Value?: unknown };
  return record.__type__ === SECURITY_IDENTIFIER_TYPE ? String(record.Value) : null;
}
