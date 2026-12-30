export const SHOW_DELETED_OID = '1.2.840.113556.1.4.417';
export const SHOW_DEACTIVATED_LINK_OID = '1.2.840.113556.1.4.2065';
export const LINK_TTL_OID = '1.2.840.113556.1.4.2309';

const EXPIRING_LINK = /^<TTL=(\d+)>,(.*)$/i;
const EXPIRING_MEMBER = /^member;ttl=(\d+)$/i;

export function expiringLinkValue(dn: string, seconds: number): string {
  return `<TTL=${seconds}>,${dn}`;
}

export function parseExpiringLink(value: string): { dn: string; seconds: number } | null {
  const match = EXPIRING_LINK.exec(value);
  return match === null ? null : { dn: match[2], seconds: Number.parseInt(match[1], 10) };
}

export function expiringMemberAttribute(seconds: number): string {
  return `member;TTL=${seconds}`;
}

export function expiringMemberTtl(attributeDescription: string): number | null {
  const match = EXPIRING_MEMBER.exec(attributeDescription.trim());
  return match === null ? null : Number.parseInt(match[1], 10);
}
