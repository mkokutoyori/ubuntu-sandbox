const DEFAULTS = {
  'address': '', 'daemon chroot': '', 'daemon gid': '', 'daemon uid': '', 'motd file': '', 'pid file': '', 'socket options': '', 'listen backlog': '5', 'port': '0',
  'proxy protocol': 'false', 'auth users': '', 'charset': '', 'comment': '', 'dont compress': '', 'early exec': '', 'exclude': '', 'exclude from': '', 'filter': '', 'gid': '',
  'hosts allow': '', 'hosts deny': '', 'include': '', 'include from': '', 'incoming chmod': '', 'lock file': '/var/run/rsyncd.lock', 'log file': '',
  'log format': '%o %h [%a] %m (%u) %f %l', 'name converter': '', 'outgoing chmod': '', 'post-xfer exec': '', 'pre-xfer exec': '', 'refuse options': '', 'secrets file': '',
  'syslog tag': 'rsyncd', 'uid': '', 'path': '', 'temp dir': '', 'max connections': '0', 'max verbosity': '1', 'timeout': '0', 'syslog facility': 'daemon', 'fake super': 'false',
  'forward lookup': 'true', 'ignore errors': 'false', 'ignore nonreadable': 'false', 'list': 'true', 'read only': 'true', 'reverse lookup': 'true', 'strict modes': 'true',
  'transfer logging': 'false', 'use chroot': 'true', 'write only': 'false', 'munge symlinks': '', 'numeric ids': '', 'open noatime': '',
} as const;

export type RsyncParameter = keyof typeof DEFAULTS;

const SYNONYMS: Readonly<Record<string, RsyncParameter>> = { 'bind address': 'address', 'rsync port': 'port' };
const TRUE_WORDS: ReadonlySet<string> = new Set(['yes', 'true', '1']);

export class RsyncModule {
  constructor(readonly name: string, private readonly globals: ReadonlyMap<RsyncParameter, string>, readonly values = new Map<RsyncParameter, string>()) {}

  text(parameter: RsyncParameter): string {
    return this.values.get(parameter) ?? this.globals.get(parameter) ?? DEFAULTS[parameter];
  }

  flag(parameter: RsyncParameter): boolean {
    return TRUE_WORDS.has(this.text(parameter).toLowerCase());
  }

  number(parameter: RsyncParameter): number {
    return Number.parseInt(this.text(parameter), 10) || 0;
  }

  words(parameter: RsyncParameter): string[] {
    return this.text(parameter).split(/[\s,]+/).filter(Boolean);
  }
}

export interface RsyncDaemonConfig {
  readonly globals: RsyncModule;
  readonly modules: readonly RsyncModule[];
  readonly complaints: readonly string[];
}

const squeezed = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

export function parseRsyncdConf(text: string): RsyncDaemonConfig | null {
  const globals = new Map<RsyncParameter, string>();
  const modules: RsyncModule[] = [];
  const complaints: string[] = [];
  let current: Map<RsyncParameter, string> = globals;
  for (const raw of text.replace(/\\\n/g, '').split('\n')) {
    const line = raw.trim();
    if (line === '' || /^[#;]/.test(line)) continue;
    if (line.startsWith('[')) {
      const close = line.indexOf(']');
      const name = close < 0 ? '' : line.slice(1, close).trim().replace(/\s+/g, ' ');
      if (name === '') {
        complaints.push(close < 0 ? `params.c:Section() - Badly formed line in config file: ${line.slice(1)}` : 'params.c:Section() - Empty section name in config file.');
        return null;
      }
      if (name.toLowerCase() === 'global') { current = globals; continue; }
      if (name.includes('/')) return null;
      const known = modules.find((module) => module.name === name);
      const module = known ?? new RsyncModule(name, globals);
      if (known === undefined) modules.push(module);
      current = module.values;
      continue;
    }
    const equals = line.indexOf('=');
    if (equals < 0) { complaints.push(`params.c:Parameter() - Ignoring badly formed line in config file: ${line}`); continue; }
    const typed = line.slice(0, equals).trim();
    const name = squeezed(typed);
    const parameter = (name in DEFAULTS ? name : SYNONYMS[name]) as RsyncParameter | undefined;
    if (parameter === undefined) { complaints.push(`IGNORING unknown parameter "${typed}"`); continue; }
    current.set(parameter, line.slice(equals + 1).trim());
  }
  return { globals: new RsyncModule('global', globals), modules, complaints };
}
