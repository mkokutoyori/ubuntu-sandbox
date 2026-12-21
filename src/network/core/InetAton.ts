import { IPAddress, IPv6Address } from './types';

export function inetAton(text: string): IPAddress | null {
  const parts = text.split('.');
  if (parts.length < 1 || parts.length > 4) return null;
  const values: number[] = [];
  for (const part of parts) {
    let value: number;
    if (/^0[xX][0-9a-fA-F]+$/.test(part)) value = parseInt(part.slice(2), 16);
    else if (/^0[0-7]*$/.test(part)) value = parseInt(part, 8);
    else if (/^[1-9]\d*$/.test(part)) value = parseInt(part, 10);
    else return null;
    values.push(value);
  }
  const last = values[values.length - 1];
  const leading = values.slice(0, -1);
  if (leading.some((v) => v > 255)) return null;
  const lastMax = 2 ** (8 * (4 - leading.length)) - 1;
  if (last > lastMax) return null;
  let address = 0;
  leading.forEach((v, i) => { address += v * 2 ** (8 * (3 - i)); });
  address += last;
  return new IPAddress([
    Math.floor(address / 2 ** 24) % 256, Math.floor(address / 2 ** 16) % 256,
    Math.floor(address / 2 ** 8) % 256, address % 256,
  ].join('.'));
}

export function inetPton4(text: string): IPAddress | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  if (parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)) return null;
  return new IPAddress(text);
}

export function inetPton6(text: string): IPv6Address | null {
  return text.includes('%') ? null : IPv6Address.tryParse(text);
}
