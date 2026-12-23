import { splitDistinguishedName } from '@/network/pki/der/DistinguishedName';

const SHORT_NAMES: Readonly<Record<string, string>> = { ST: 'S', emailAddress: 'E', GN: 'G', title: 'T', street: 'STREET', serialNumber: 'SERIALNUMBER' };

function quoted(value: string): string {
  return /[,+="\n<>#;]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function windowsDistinguishedName(name: string): string {
  return splitDistinguishedName(name).reverse()
    .map(({ type, value }) => `${SHORT_NAMES[type] ?? type}=${quoted(value)}`).join(', ');
}
