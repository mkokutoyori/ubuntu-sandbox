import { atPlace, type AideLog, type ConfigPlace } from './AideLog';

export const URL_TYPES = ['file', 'stdout', 'stdin', 'stderr', 'fd', 'ftp', 'http', 'https', 'syslog'] as const;

export type UrlType = (typeof URL_TYPES)[number];

export interface AideUrl {
  readonly type: UrlType;
  readonly value: string;
}

export const sameUrl = (a: AideUrl, b: AideUrl): boolean => a.type === b.type && a.value === b.value;

const NETWORK_TYPES: ReadonlySet<string> = new Set(['ftp', 'http', 'https']);

export function parseAideUrl(text: string, hostname: string, place: ConfigPlace, log: AideLog): AideUrl | null {
  const refuse = (message: string): null => {
    log.message('error', atPlace(place, message));
    return null;
  };
  const colon = text.indexOf(':');
  const name = colon < 0 ? text : text.slice(0, colon);
  const rest = colon < 0 ? '' : text.slice(colon + 1);
  const type = URL_TYPES.find((known) => known === name);
  if (type === undefined) return refuse(`unknown URL-type: '${name}'`);
  if (NETWORK_TYPES.has(type)) return refuse("http, https and ftp URL support not compiled in, recompile AIDE with '--with-curl'");
  if (type !== 'file' || !rest.startsWith('//')) return { type, value: rest };
  if (rest.startsWith('///')) return { type, value: rest.slice(2) };
  const slash = rest.indexOf('/', 2);
  if (slash < 0) return refuse(`invalid file-URL '${text}': no path after hostname`);
  const host = rest.slice(2, slash);
  if (host !== 'localhost' && host !== hostname) {
    return refuse(`invalid file-URL '${text}': cannot use hostname other than 'localhost' or '${hostname}'`);
  }
  return { type, value: rest.slice(slash) };
}
