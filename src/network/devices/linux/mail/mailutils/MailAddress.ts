export interface MailAddress {
  readonly personal: string | null;
  readonly localPart: string;
  readonly domain: string | null;
}

function splitList(list: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  let depth = 0;
  for (const character of list) {
    if (character === '"') quoted = !quoted;
    else if (!quoted && character === '(') depth++;
    else if (!quoted && character === ')') depth--;
    if (character === ',' && !quoted && depth === 0) {
      parts.push(current);
      current = '';
    } else current += character;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

const unquoted = (text: string): string => text.trim().replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1');

function parseOne(text: string): MailAddress | null {
  const angled = /^(.*)<([^<>]*)>$/s.exec(text);
  const commented = /^([^\s()]+)\s*\((.*)\)$/s.exec(text);
  const specification = (angled?.[2] ?? commented?.[1] ?? text).trim();
  if (!/^("[^"]*"|[^\s@"<>()]+)(@[^\s@<>()]+)?$/.test(specification)) return null;
  const at = specification.lastIndexOf('@');
  const personal = unquoted(angled?.[1] ?? commented?.[2] ?? '');
  return {
    personal: personal === '' ? null : personal,
    localPart: at < 0 ? specification : specification.slice(0, at), domain: at < 0 ? null : specification.slice(at + 1),
  };
}

export function parseAddressList(list: string): MailAddress[] {
  return splitList(list.replace(/\n[ \t]+/g, ' ')).flatMap((part) => parseOne(part) ?? []);
}

export const emailOf = (address: MailAddress, localDomain: string): string => `${address.localPart}@${address.domain ?? localDomain}`;

export function printableAddresses(addresses: readonly MailAddress[], localDomain: string): string {
  return addresses.map((address) => {
    const email = emailOf(address, localDomain);
    if (address.personal === null && address.domain === null) return email;
    return `${address.personal === null ? '' : `"${address.personal}" `}<${email}>`;
  }).join(',');
}

export function unionOf(addresses: readonly MailAddress[], localDomain: string): MailAddress[] {
  const seen = new Set<string>();
  return addresses.filter((address) => {
    const email = emailOf(address, localDomain).toLowerCase();
    if (seen.has(email)) return false;
    seen.add(email);
    return true;
  });
}
