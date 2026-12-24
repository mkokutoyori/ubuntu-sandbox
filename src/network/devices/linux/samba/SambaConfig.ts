export const SAMBA_CONF_PATH = '/etc/samba/smb.conf';

export const SAMBA_DEFAULT_CONF = [
  '[global]',
  '   workgroup = WORKGROUP',
  '   server string = %h server (Samba, Ubuntu)',
  '   log file = /var/log/samba/log.%m',
  '   max log size = 1000',
  '   logging = file',
  '   server role = standalone server',
  '   obey pam restrictions = yes',
  '   unix password sync = yes',
  '   map to guest = bad user',
  '',
].join('\n');

export interface SambaShare {
  name: string;
  path: string;
  comment: string;
  readOnly: boolean;
  guestOk: boolean;
  browseable: boolean;
  available: boolean;
  validUsers: string[];
}

export interface SambaSettings {
  global: Map<string, string>;
  shares: Map<string, SambaShare>;
}

const TRUE_WORDS = new Set(['yes', 'true', '1', 'on']);
const FALSE_WORDS = new Set(['no', 'false', '0', 'off']);

function booleanOf(value: string | undefined, fallback: boolean): boolean {
  const word = value?.trim().toLowerCase();
  if (word === undefined) return fallback;
  if (TRUE_WORDS.has(word)) return true;
  if (FALSE_WORDS.has(word)) return false;
  return fallback;
}

function normalisedKey(key: string): string {
  return key.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function parseSambaConf(text: string): SambaSettings {
  const sections = new Map<string, Map<string, string>>();
  const sectionNames = new Map<string, string>();
  let current: Map<string, string> | null = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      const currentName = header[1].trim();
      current = sections.get(currentName.toLowerCase()) ?? new Map<string, string>();
      sections.set(currentName.toLowerCase(), current);
      sectionNames.set(currentName.toLowerCase(), currentName);
      continue;
    }
    const equals = line.indexOf('=');
    if (equals < 0 || current === null) continue;
    current.set(normalisedKey(line.slice(0, equals)), line.slice(equals + 1).trim());
  }
  const global = sections.get('global') ?? new Map<string, string>();
  const shares = new Map<string, SambaShare>();
  for (const [lower, options] of sections) {
    if (lower === 'global') continue;
    const readOnlyKey = options.get('read only');
    const writable = options.get('writable') ?? options.get('writeable') ?? options.get('write ok');
    const readOnly = readOnlyKey !== undefined ? booleanOf(readOnlyKey, true)
      : writable !== undefined ? !booleanOf(writable, false) : true;
    shares.set(lower, {
      name: sectionNames.get(lower) ?? lower,
      path: options.get('path') ?? '',
      comment: options.get('comment') ?? '',
      readOnly,
      guestOk: booleanOf(options.get('guest ok') ?? options.get('public'), false),
      browseable: booleanOf(options.get('browseable') ?? options.get('browsable'), true),
      available: booleanOf(options.get('available'), true),
      validUsers: (options.get('valid users') ?? '').split(/[\s,]+/).filter(Boolean),
    });
  }
  return { global, shares };
}
