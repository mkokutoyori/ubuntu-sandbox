import { LOGGING_SEVERITIES, type Severity } from '../../../../inspection/config/LoggingConfig';

export const DEBUGGING_LEVEL = 7;

const DEFAULT_LEVELS: Readonly<Record<string, number>> = Object.freeze({
  104001: 1, 104002: 1, 106001: 2, 106015: 6, 106021: 1, 106023: 4, 106100: 6, 110002: 6, 111008: 5, 111009: 7, 113004: 6, 113005: 6, 113008: 6, 113012: 6, 113015: 6, 113022: 2, 113023: 2,
  108002: 2, 108003: 2, 108004: 4, 108005: 6, 108006: 7, 108007: 6, 303002: 6, 303004: 5, 303005: 5, 304001: 5, 507003: 4,
  419004: 6, 419005: 6, 419006: 6, 322001: 3, 322002: 3, 322003: 3, 322004: 6, 325001: 3, 325002: 4, 412001: 4,
  415001: 6, 415002: 6, 415003: 6, 415004: 5, 415005: 5, 415006: 5, 415007: 5, 415008: 5, 415009: 5, 415010: 5, 415011: 5, 415012: 5, 415013: 5, 415014: 5, 415017: 6, 415018: 5, 415019: 5, 415020: 5,
  711001: 7, 717009: 3, 717022: 6, 717037: 4, 717038: 7,
  113019: 4, 113039: 6, 716001: 6, 716002: 6, 716003: 6, 716004: 6, 716006: 6, 716038: 6, 716039: 6, 722022: 6, 722023: 6, 722032: 5, 722033: 5, 722043: 5, 722051: 6, 722055: 6,
  201008: 3, 201011: 3, 209003: 4, 209005: 4, 302013: 6, 302014: 6, 302015: 6, 302016: 6, 302020: 6, 302021: 6, 305011: 6, 305012: 6, 313001: 3, 401002: 4, 401003: 4, 401004: 4, 733102: 4, 733103: 4,
});

const CLASS_PREFIXES: Readonly<Record<string, readonly number[]>> = Object.freeze({
  auth: [109, 113], bridge: [110, 220], ca: [717], citrix: [723], config: [111, 112, 208, 308], csd: [724], cts: [776], dap: [734],
  eap: [333, 334], eapoudp: [333, 334], eigrp: [336], email: [719], ha: [101, 102, 103, 104, 105, 210, 311, 709], ids: [400, 733],
  ip: [209, 215, 313, 317, 408], ipaa: [735], ips: [400, 401, 420], nac: [731, 732], np: [319], ospf: [318, 409, 503, 613], rip: [107, 312], rm: [321],
  session: [106, 108, 201, 202, 204, 302, 303, 304, 305, 314, 405, 406, 407, 500, 502, 607, 608, 609, 616, 620, 703, 710],
  snmp: [212], ssl: [725], svc: [722],
  sys: [199, 211, 214, 216, 306, 307, 315, 414, 604, 605, 606, 610, 612, 614, 615, 701, 711, 741],
  vpn: [316, 320, 402, 404, 501, 602, 702, 713, 714, 715], vpdn: [213, 403, 603], vpnc: [611], vpnfo: [720], vpnlb: [718], webfo: [721], webvpn: [716],
});

export const SYSLOG_CLASSES: readonly string[] = Object.freeze(Object.keys(CLASS_PREFIXES));

export const NETFLOW_REDUNDANT: readonly (readonly [string, string])[] = Object.freeze([
  ['302013', 'Flow Created'], ['302015', 'Flow Created'], ['302017', 'Flow Created'], ['302020', 'Flow Created'],
  ['302014', 'Flow Deleted'], ['302016', 'Flow Deleted'], ['302018', 'Flow Deleted'], ['302021', 'Flow Deleted'],
  ['106015', 'Flow Denied'], ['106023', 'Flow Denied'], ['313001', 'Flow Denied'], ['313008', 'Flow Denied'], ['710003', 'Flow Denied'],
  ['106100', 'Flow Created/Denied'],
] as const);

export function levelOf(severity: Severity): number { return LOGGING_SEVERITIES.indexOf(severity); }

export function levelTyped(word: string): number | undefined {
  if (/^[0-7]$/.test(word)) return Number(word);
  const matches = LOGGING_SEVERITIES.filter((name) => name.startsWith(word.toLowerCase()));
  return matches.length === 1 ? levelOf(matches[0]) : undefined;
}

export function defaultLevelOf(id: string): number | undefined { return DEFAULT_LEVELS[id]; }

export const DOCUMENTED_MESSAGES: readonly string[] = Object.freeze(Object.keys(DEFAULT_LEVELS));

export function belongsToClass(id: string, name: string): boolean { return CLASS_PREFIXES[name]?.includes(Number(id.slice(0, 3))) === true; }

export function classOf(id: string): string | undefined { return SYSLOG_CLASSES.find((name) => belongsToClass(id, name)); }
