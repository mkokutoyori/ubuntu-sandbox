import { RELP_RET, type RelpCode } from './RelpCode';

export const RELP_PROTOCOL_VERSION = 0;
export const RELP_SOFTWARE = 'librelp,1.10.0,http://librelp.adiscon.com';

export type RelpOffers = ReadonlyMap<string, readonly string[]>;

export function offersText(): string {
  return `relp_version=${RELP_PROTOCOL_VERSION}\nrelp_software=${RELP_SOFTWARE}\ncommands=syslog`;
}

export function parseOffers(text: string): RelpOffers {
  const offers = new Map<string, readonly string[]>();
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const separator = line.indexOf('=');
    const name = separator < 0 ? line : line.slice(0, separator);
    offers.set(name, separator < 0 ? [] : line.slice(separator + 1).split(',').filter((value) => value !== ''));
  }
  return offers;
}

export function checkVersion(offers: RelpOffers, side: 'client' | 'server'): RelpCode {
  const values = offers.get('relp_version');
  if (values === undefined) return RELP_RET.OK;
  if (values.length === 0 || !/^\d+$/.test(values[0])) return RELP_RET.INVALID_OFFER;
  if (side === 'client' && Number(values[0]) > RELP_PROTOCOL_VERSION) return RELP_RET.INCOMPAT_OFFERS;
  return RELP_RET.OK;
}

export function offersSyslog(offers: RelpOffers): boolean {
  return offers.get('commands')?.includes('syslog') ?? false;
}
