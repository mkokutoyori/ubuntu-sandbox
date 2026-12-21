import type { OracleDatabaseConfig } from '../engine/types/DatabaseConfig';
import { ORACLE_CONFIG } from './OracleConfig';
import { parameterDefinition } from './parameterDefinitions';

export const ALL_INSTANCES = '*';

export interface ParameterFileEntry {
  readonly scope: string;
  readonly name: string;
  readonly values: readonly string[];
  readonly comment: string | null;
}

const MULTI_VALUED_PARAMETERS: ReadonlySet<string> = new Set([
  'connection_brokers', 'control_files', 'db_file_name_convert', 'log_file_name_convert', 'pdb_file_name_convert',
]);

export const PARAMETERS_THE_INSTANCE_WRITES_FROM_MEMORY: ReadonlyMap<string, string | undefined> = new Map([
  ['connection_brokers', 'connection_brokers default value'],
  ['core_dump_dest', undefined],
  ['cpu_count', undefined],
  ['cpu_min_count', undefined],
  ['db_16k_cache_size', undefined],
  ['db_2k_cache_size', undefined],
  ['db_32k_cache_size', undefined],
  ['db_4k_cache_size', undefined],
  ['db_keep_cache_size', undefined],
  ['db_recycle_cache_size', undefined],
  ['job_queue_processes', 'job queue processes default tuning'],
  ['log_buffer', 'log buffer update'],
  ['optimizer_mode', undefined],
  ['plsql_warnings', 'PL/SQL warnings at init.ora'],
  ['query_rewrite_enabled', undefined],
  ['resource_manager_plan', undefined],
  ['result_cache_max_size', undefined],
]);

export function parameterFileTimestamp(wall: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(wall.getUTCMonth() + 1)}/${two(wall.getUTCDate())}/${wall.getUTCFullYear()} `
    + `${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}:${two(wall.getUTCSeconds())}`;
}

const QUOTED_PARAMETER_TYPES: ReadonlySet<number> = new Set([2, 4]);

export function parameterItems(name: string, value: string): string[] {
  if (!MULTI_VALUED_PARAMETERS.has(name.toLowerCase())) return [value];
  return value.split(/\s*,\s*/).filter((item) => item !== '');
}

export function joinedParameterValue(values: readonly string[]): string {
  return values.join(', ');
}

export function isInstanceTunedParameter(name: string): boolean {
  return name.startsWith('__');
}

function isQuoted(name: string, item: string): boolean {
  const type = parameterDefinition(name)?.type;
  if (type !== undefined) return QUOTED_PARAMETER_TYPES.has(type);
  return !/^(?:-?\d+[KMGT]?|TRUE|FALSE)$/i.test(item);
}

export function parameterFileItem(name: string, item: string): string {
  return isQuoted(name, item) ? `'${item.replace(/'/g, "''")}'` : item;
}

function spfileOrder(a: string, b: string): number {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i++) {
    if (a[i] !== b[i]) return a.charCodeAt(i) - b.charCodeAt(i);
  }
  return b.length - a.length;
}

const HORIZONTAL_SPACE = /[ \t]/;

export function parseParameterFile(text: string): ParameterFileEntry[] {
  const entries: ParameterFileEntry[] = [];
  let i = 0;
  const n = text.length;
  const skipHorizontal = (): void => { while (i < n && HORIZONTAL_SPACE.test(text[i])) i++; };
  const skipAnySpace = (): void => { while (i < n && /\s/.test(text[i])) i++; };
  const skipLine = (): void => { while (i < n && text[i] !== '\n') i++; };
  const readItem = (inList: boolean): string => {
    const quote = text[i];
    if (quote === "'" || quote === '"') {
      i++;
      let item = '';
      while (i < n) {
        if (text[i] === quote && text[i + 1] === quote) { item += quote; i += 2; continue; }
        if (text[i] === quote) { i++; break; }
        item += text[i++];
      }
      return item;
    }
    const start = i;
    while (i < n && text[i] !== ',' && text[i] !== '#' && text[i] !== '\n' && !(inList && text[i] === ')')) i++;
    return text.slice(start, i).trim();
  };
  while (i < n) {
    skipAnySpace();
    if (i >= n) break;
    if (text[i] === '#') { skipLine(); continue; }
    const lineEnd = text.indexOf('\n', i) === -1 ? n : text.indexOf('\n', i);
    const equals = text.indexOf('=', i);
    if (equals === -1 || equals > lineEnd) { skipLine(); continue; }
    const key = /^(?:(\S+?)\.)?([A-Za-z0-9_#$]+)$/.exec(text.slice(i, equals).trim());
    i = equals + 1;
    skipHorizontal();
    const inList = text[i] === '(' && /^\(\s*['"]/.test(text.slice(i));
    if (inList) i++;
    const values: string[] = [];
    for (;;) {
      if (inList) skipAnySpace(); else skipHorizontal();
      values.push(readItem(inList));
      skipHorizontal();
      if (text[i] !== ',') break;
      i++;
      skipAnySpace();
    }
    if (inList) { skipAnySpace(); if (text[i] === ')') i++; skipHorizontal(); }
    let comment: string | null = null;
    if (text[i] === '#') {
      const start = i + 1;
      skipLine();
      comment = text.slice(start, i).trim();
    }
    skipLine();
    if (key === null) continue;
    entries.push({ scope: key[1] ?? ALL_INSTANCES, name: key[2].toLowerCase(), values, comment: comment === '' ? null : comment });
  }
  return entries;
}

export class ServerParameterFile {
  private readonly byKey = new Map<string, ParameterFileEntry>();

  constructor(entries: Iterable<ParameterFileEntry> = []) {
    for (const entry of entries) {
      const existing = this.byKey.get(ServerParameterFile.key(entry.scope, entry.name));
      this.put(existing === undefined ? entry : { ...entry, values: [...existing.values, ...entry.values] });
    }
  }

  static parse(text: string): ServerParameterFile {
    return new ServerParameterFile(parseParameterFile(text));
  }

  private static key(scope: string, name: string): string {
    return `${scope}\u0000${name.toLowerCase()}`;
  }

  private put(entry: ParameterFileEntry): void {
    this.byKey.set(ServerParameterFile.key(entry.scope, entry.name), { ...entry, name: entry.name.toLowerCase() });
  }

  get(name: string, scope: string = ALL_INSTANCES): ParameterFileEntry | undefined {
    return this.byKey.get(ServerParameterFile.key(scope, name));
  }

  has(name: string, scope: string = ALL_INSTANCES): boolean {
    return this.byKey.has(ServerParameterFile.key(scope, name));
  }

  set(name: string, values: readonly string[], comment: string | null, scope: string = ALL_INSTANCES): void {
    this.put({ scope, name, values, comment });
  }

  reset(name: string, scope: string = ALL_INSTANCES): boolean {
    return this.byKey.delete(ServerParameterFile.key(scope, name));
  }

  entries(): ParameterFileEntry[] {
    return [...this.byKey.values()].sort((a, b) => spfileOrder(a.name, b.name) || spfileOrder(a.scope, b.scope));
  }

  valuesFor(sid: string): Map<string, string> {
    const values = new Map<string, string>();
    for (const scope of [ALL_INSTANCES, sid]) {
      for (const entry of this.entries()) {
        if (entry.scope === scope && !isInstanceTunedParameter(entry.name)) values.set(entry.name, joinedParameterValue(entry.values));
      }
    }
    return values;
  }

  render(): string {
    return this.entries().map((entry) => {
      const value = entry.values.map((item) => parameterFileItem(entry.name, item)).join(',');
      return `${entry.scope}.${entry.name}=${value}${entry.comment === null ? '' : `#${entry.comment}`}`;
    }).join('\n') + '\n';
  }
}

export function databaseCreationParameterFile(config: OracleDatabaseConfig): ServerParameterFile {
  const base = ORACLE_CONFIG.BASE;
  const oradata = `${base}/oradata/${config.sid}`;
  const entry = (name: string, ...values: string[]): ParameterFileEntry => ({ scope: ALL_INSTANCES, name, values, comment: null });
  return new ServerParameterFile([
    entry('audit_file_dest', `${base}/admin/${config.sid}/adump`),
    entry('audit_trail', config.auditTrail),
    entry('compatible', config.compatibleVersion),
    entry('control_files', `${oradata}/control01.ctl`, `${oradata}/control02.ctl`),
    entry('db_block_size', String(config.dbBlockSize)),
    entry('db_domain', 'localdomain'),
    entry('db_name', config.sid),
    entry('db_recovery_file_dest', ORACLE_CONFIG.FRA),
    entry('db_recovery_file_dest_size', '4G'),
    entry('diagnostic_dest', base),
    entry('dispatchers', `(PROTOCOL=TCP) (SERVICE=${config.sid}XDB)`),
    entry('local_listener', `(ADDRESS=(PROTOCOL=TCP)(HOST=localhost)(PORT=${ORACLE_CONFIG.PORT}))`),
    entry('log_archive_dest_1', `LOCATION=${base}/archivelog`),
    entry('nls_language', 'AMERICAN'),
    entry('nls_territory', 'AMERICA'),
    entry('open_cursors', String(config.openCursors)),
    entry('pga_aggregate_target', config.pgaAggregateTarget),
    entry('processes', String(config.processes)),
    entry('remote_login_passwordfile', 'EXCLUSIVE'),
    entry('sessions', String(config.maxSessions)),
    entry('sga_target', config.sgaTarget),
    entry('undo_management', config.undoManagement),
    entry('undo_retention', '900'),
    entry('undo_tablespace', config.undoTablespace),
  ]);
}

export interface MemoryParameterLine {
  readonly name: string;
  readonly value: string;
  readonly comment?: string;
}

export function renderMemoryParameterFile(lines: readonly MemoryParameterLine[], prefix: string, header: string | null): string {
  const sorted = [...lines].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const body = sorted.map((line) => `${prefix}${line.name}=${parameterFileItem(line.name, line.value)}${line.comment === undefined ? '' : ` # ${line.comment}`}`);
  return [...(header === null ? [] : [header]), ...body].join('\n') + '\n';
}
