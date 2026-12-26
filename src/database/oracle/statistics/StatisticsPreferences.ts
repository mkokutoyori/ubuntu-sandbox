import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { packageFailure, withinPackage } from '../packages/packageFailure';

const inStats = (line: number): string => withinPackage('DBMS_STATS', line);
const inInternal = (line: number): string => withinPackage('DBMS_STATS_INTERNAL', line);

class PreferenceRefusal {
  constructor(readonly message: string, readonly raisedAt: readonly string[]) {}
}

type Normalisation = (value: string) => string | PreferenceRefusal;

interface CallLines {
  readonly global?: number;
  readonly table?: number;
  readonly directTable?: readonly number[];
  readonly setter?: number;
}

interface PreferenceDefinition {
  readonly initial: string;
  readonly normalise: Normalisation;
  readonly lines: CallLines;
}

const CHARACTER_TO_NUMBER = oracleError(ORACLE_ERRORS.ORA_06502, ': character to number conversion error');
const refusal = (template: string, value: string, stack: readonly string[]): PreferenceRefusal => new PreferenceRefusal(oracleError(template, value), stack);

const oneOf = (values: readonly string[], template: string, stack: readonly string[]): Normalisation =>
  value => (values.includes(value) ? value : refusal(template, value, stack));

const flag = (name: string, last: string, stack: readonly string[]): Normalisation => value =>
  (['TRUE', 'FALSE', last].includes(value) ? value : new PreferenceRefusal(oracleError(ORACLE_ERRORS.ORA_20001_PREFERENCE_FLAG, name, value, last), stack));

const listOf = (values: readonly string[], template: string, stack: readonly string[]): Normalisation =>
  value => (value.split(',').every(word => values.includes(word.trim())) ? value : refusal(template, value, stack));

const nonNegative = (template: string, notANumber: readonly string[], negative: readonly string[] = notANumber): Normalisation => value => {
  if (value === '' || Number.isNaN(Number(value))) return refusal(template, value, notANumber);
  return Number(value) < 0 ? refusal(template, value, negative) : value;
};

const numeric = (stack: readonly string[]): Normalisation => value => (Number.isNaN(Number(value)) ? new PreferenceRefusal(CHARACTER_TO_NUMBER, stack) : value);

const AUTO_SAMPLE_SIZE = 'DBMS_STATS.AUTO_SAMPLE_SIZE';
const SMALLEST_SAMPLE_PERCENT = 0.000001;
const AUTO_CACHED_BLOCKS = 'DBMS_STATS.AUTO_TABLE_CACHED_BLOCKS';
const MOST_CACHED_BLOCKS = 255;
const DEGREES = ['NULL', 'DBMS_STATS.AUTO_DEGREE', 'DBMS_STATS.DEFAULT_DEGREE'];
const FOR_ALL_COLUMNS = /^FOR ALL (?:INDEXED |HIDDEN )?COLUMNS\b/;

const sample: Normalisation = value => {
  if (value === AUTO_SAMPLE_SIZE) return value;
  const percent = Number(value);
  if (Number.isNaN(percent)) return refusal(ORACLE_ERRORS.ORA_20001_SAMPLE_PERCENT, value, [inStats(51964)]);
  if (percent < SMALLEST_SAMPLE_PERCENT || percent > 100) return refusal(ORACLE_ERRORS.ORA_20001_SAMPLE_PERCENT, value, [inStats(9944), inStats(51958)]);
  return percent.toFixed(6).padStart(11);
};

const cachedBlocks: Normalisation = value => {
  if (value === AUTO_CACHED_BLOCKS) return value;
  const blocks = Number(value);
  if (Number.isNaN(blocks)) return new PreferenceRefusal(CHARACTER_TO_NUMBER, [inInternal(3597), inStats(52190)]);
  return blocks < 0 || blocks > MOST_CACHED_BLOCKS ? new PreferenceRefusal(ORACLE_ERRORS.ORA_20001_CACHED_BLOCKS, [inStats(52193)]) : value;
};

const methodOpt: Normalisation = value => (value.startsWith('FOR ') ? value : refusal(ORACLE_ERRORS.ORA_20000_FOR_CLAUSE, value, [inStats(22904)]));

const DEFINITIONS: Readonly<Record<string, PreferenceDefinition>> = {
  CASCADE: { initial: 'DBMS_STATS.AUTO_CASCADE', normalise: flag('CASCADE', 'DBMS_STATS.AUTO_CASCADE', [inInternal(3631), inInternal(3492), inStats(51935)]), lines: { global: 52411, table: 52637 } },
  DEGREE: { initial: 'NULL', normalise: value => (DEGREES.includes(value) || /^\d+$/.test(value) ? value : new PreferenceRefusal(ORACLE_ERRORS.ORA_20001_DEGREE, [inStats(51977)])), lines: { global: 52415, table: 52609 } },
  ESTIMATE_PERCENT: { initial: AUTO_SAMPLE_SIZE, normalise: sample, lines: { global: 52413, table: 52595 } },
  GRANULARITY: {
    initial: 'AUTO', lines: { global: 52421, table: 52613 },
    normalise: oneOf(['AUTO', 'ALL', 'GLOBAL', 'PARTITION', 'SUBPARTITION', 'GLOBAL AND PARTITION', 'APPROX_GLOBAL AND PARTITION'], ORACLE_ERRORS.ORA_20001_GRANULARITY, [inStats(9969)]),
  },
  INCREMENTAL: { initial: 'FALSE', normalise: flag('INCREMENTAL', 'NULL', [inInternal(3631), inStats(51930), inStats(52003)]), lines: { global: 52398, table: 52617 } },
  METHOD_OPT: { initial: 'FOR ALL COLUMNS SIZE AUTO', normalise: methodOpt, lines: { global: 52417, table: 52605, directTable: [22944, 52931], setter: 22929 } },
  NO_INVALIDATE: { initial: 'DBMS_STATS.AUTO_INVALIDATE', normalise: flag('NO_INVALIDATE', 'DBMS_STATS.AUTO_INVALIDATE', [inInternal(3631), inStats(51930), inStats(51946)]), lines: { global: 52419, table: 52641 } },
  PUBLISH: { initial: 'TRUE', normalise: flag('PUBLISH', 'NULL', [inInternal(3631), inStats(51930), inStats(51989)]), lines: { global: 52396, table: 52633 } },
  STALE_PERCENT: { initial: '10', normalise: nonNegative(ORACLE_ERRORS.ORA_20001_STALE_PERCENT, [inInternal(3472), inStats(10155)], [inStats(9954), inStats(10156)]), lines: { global: 52409, table: 52645 } },
  AUTOSTATS_TARGET: { initial: 'AUTO', normalise: oneOf(['AUTO', 'ALL', 'ORACLE'], ORACLE_ERRORS.ORA_20001_AUTOSTATS_TARGET, [inStats(52140)]), lines: { global: 52423 } },
  CONCURRENT: { initial: 'OFF', normalise: oneOf(['MANUAL', 'AUTOMATIC', 'ALL', 'OFF'], ORACLE_ERRORS.ORA_20001_CONCURRENT, [inStats(52151)]), lines: { global: 52441 } },
  APPROXIMATE_NDV_ALGORITHM: { initial: 'REPEAT OR HYPERLOGLOG', normalise: oneOf(['HYPERLOGLOG', 'ADAPTIVE SAMPLING', 'REPEAT OR HYPERLOGLOG'], ORACLE_ERRORS.ORA_20001_NDV_ALGORITHM, [inStats(10253)]), lines: { global: 52468, table: 52670 } },
  INCREMENTAL_STALENESS: {
    initial: 'ALLOW_MIXED_FORMAT', lines: { global: 52407, table: 52629 },
    normalise: listOf(['USE_STALE_PERCENT', 'USE_LOCKED_STATS', 'ALLOW_MIXED_FORMAT', 'NULL'], ORACLE_ERRORS.ORA_20000_INCREMENTAL_STALENESS, [inInternal(24786), inStats(52113)]),
  },
  INCREMENTAL_LEVEL: { initial: 'PARTITION', normalise: oneOf(['TABLE', 'PARTITION'], ORACLE_ERRORS.ORA_20001_INCREMENTAL_LEVEL, [inStats(52082)]), lines: { global: 52403, table: 52622, directTable: [52934] } },
  TABLE_CACHED_BLOCKS: { initial: '1', normalise: cachedBlocks, lines: { global: 52454, table: 52652 } },
  OPTIONS: { initial: 'GATHER', normalise: oneOf(['GATHER', 'GATHER AUTO'], ORACLE_ERRORS.ORA_20001_OPTIONS, [inStats(10222)]), lines: { global: 52456, table: 52654 } },
  PREFERENCE_OVERRIDES_PARAMETER: { initial: 'FALSE', normalise: oneOf(['TRUE', 'FALSE'], ORACLE_ERRORS.ORA_20001_PREFERENCE_OVERRIDES, [inStats(10242)]), lines: { global: 52466, table: 52667 } },
  GLOBAL_TEMP_TABLE_STATS: { initial: 'SESSION', normalise: oneOf(['SESSION', 'SHARED'], ORACLE_ERRORS.ORA_20001_TEMP_TABLE_STATS, [inStats(52178)]), lines: { global: 52452, table: 52649 } },
  AUTO_STAT_EXTENSIONS: { initial: 'OFF', normalise: oneOf(['ON', 'OFF'], ORACLE_ERRORS.ORA_20001_STAT_EXTENSIONS, [inStats(52219)]), lines: { global: 52473, table: 52673 } },
  STAT_CATEGORY: { initial: 'OBJECT_STATS, REALTIME_STATS', normalise: listOf(['OBJECT_STATS', 'SYNOPSES', 'REALTIME_STATS'], ORACLE_ERRORS.ORA_20000_STAT_CATEGORY, [inStats(18111), inStats(18168)]), lines: { global: 52460, table: 52659 } },
  WAIT_TIME_TO_UPDATE_STATS: { initial: '15', normalise: numeric([inStats(52242)]), lines: { global: 52475 } },
  AUTO_TASK_STATUS: { initial: 'OFF', normalise: oneOf(['ON', 'OFF'], ORACLE_ERRORS.ORA_20001_AUTO_TASK_STATUS, [inStats(10165)]), lines: { global: 52483 } },
  AUTO_TASK_INTERVAL: { initial: '900', normalise: nonNegative(ORACLE_ERRORS.ORA_20001_AUTO_TASK_INTERVAL, [inStats(10201)]), lines: { global: 52487 } },
  AUTO_TASK_MAX_RUN_TIME: { initial: '3600', normalise: nonNegative(ORACLE_ERRORS.ORA_20001_AUTO_TASK_RUN_TIME, [inStats(10184)]), lines: { global: 52485 } },
  SYS_FLAGS: { initial: '1', normalise: numeric([]), lines: { global: 52438 } },
  ROOT_TRIGGER_PDB: { initial: 'FALSE', normalise: flag('ROOT_TRIGGER_PDB', 'NULL', [inInternal(3631), inStats(51930), inStats(52017)]), lines: { global: 52477 } },
  COORDINATOR_TRIGGER_SHARD: { initial: 'FALSE', normalise: flag('COORDINATOR_TRIGGER_SHARD', 'NULL', [inInternal(3631), inStats(51930), inStats(52031)]), lines: { global: 52479 } },
};

export type PreferenceScope =
  | { readonly kind: 'global' }
  | { readonly kind: 'table'; readonly reraised: number; readonly from: number; readonly unknown: number; readonly direct: boolean };

export const GLOBAL_SCOPE: PreferenceScope = { kind: 'global' };
export const TABLE_SCOPE: PreferenceScope = { kind: 'table', reraised: 52970, from: 52939, unknown: 52941, direct: true };
export const SCHEMA_SCOPE: PreferenceScope = { kind: 'table', reraised: 53532, from: 53497, unknown: 53500, direct: false };
export const DATABASE_SCOPE: PreferenceScope = { kind: 'table', reraised: 53858, from: 53825, unknown: 53828, direct: false };

const GLOBAL_SETTER = 52737;
const UNKNOWN_GLOBAL = 52489;
const PUBLIC_READER = 52800;

function definitionOf(name: string, scope: PreferenceScope): PreferenceDefinition {
  const definition = DEFINITIONS[name];
  if (scope.kind === 'global') {
    if (definition === undefined) throw packageFailure(ORACLE_ERRORS.ORA_20001_PREFERENCE_NAME, inStats(UNKNOWN_GLOBAL), inStats(GLOBAL_SETTER));
    return definition;
  }
  if (definition?.lines.table === undefined) throw packageFailure(ORACLE_ERRORS.ORA_20001_PREFERENCE_NAME, inStats(scope.reraised), inStats(scope.unknown));
  return definition;
}

function callersOf(definition: PreferenceDefinition, scope: PreferenceScope): readonly number[] {
  const { global, table, directTable, setter } = definition.lines;
  const through = setter === undefined ? [] : [setter];
  if (scope.kind === 'global') return [...through, global ?? UNKNOWN_GLOBAL, GLOBAL_SETTER];
  if (scope.direct && directTable !== undefined) return directTable;
  return [...through, table ?? scope.unknown, scope.from];
}

function normalised(name: string, value: string | null, scope: PreferenceScope): string {
  const definition = definitionOf(name, scope);
  if (value === null) return definition.initial;
  const upper = value.trim().toUpperCase();
  const callers = callersOf(definition, scope).map(inStats);
  if (scope.kind === 'global' && name === 'METHOD_OPT' && upper.startsWith('FOR ') && !FOR_ALL_COLUMNS.test(upper)) {
    throw packageFailure(ORACLE_ERRORS.ORA_20001_METHOD_OPT, inStats(22150), inStats(22232), inStats(22864), ...callers);
  }
  const result = definition.normalise(upper);
  if (typeof result === 'string') return result;
  throw packageFailure(result.message, ...(scope.kind === 'global' ? [] : [inStats(scope.reraised)]), ...result.raisedAt, ...callers);
}

export interface TablePreference {
  readonly owner: string;
  readonly table: string;
  readonly name: string;
  readonly value: string;
}

export interface PreferenceContents {
  readonly global: readonly (readonly [string, string])[];
  readonly tables: readonly TablePreference[];
}

const keyOf = (owner: string, table: string): string => `${owner.toUpperCase()}.${table.toUpperCase()}`;

export class StatisticsPreferences {
  private readonly global = new Map<string, string>();
  private readonly tables = new Map<string, { readonly owner: string; readonly table: string; readonly values: Map<string, string> }>();

  setGlobal(nameIn: string, value: string | null): void {
    const name = nameIn.trim().toUpperCase();
    this.global.set(name, normalised(name, value, GLOBAL_SCOPE));
  }

  setForTables(tables: readonly { readonly owner: string; readonly table: string }[], nameIn: string, value: string | null, scope: PreferenceScope): void {
    const name = nameIn.trim().toUpperCase();
    const kept = normalised(name, value, scope);
    for (const { owner, table } of tables) {
      const key = keyOf(owner, table);
      const held = this.tables.get(key) ?? { owner: owner.toUpperCase(), table: table.toUpperCase(), values: new Map<string, string>() };
      held.values.set(name, kept);
      this.tables.set(key, held);
    }
  }

  deleteForTables(tables: readonly { readonly owner: string; readonly table: string }[], nameIn: string, reraised: number, unknown: number): void {
    const name = nameIn.trim().toUpperCase();
    if (DEFINITIONS[name]?.lines.table === undefined) throw packageFailure(ORACLE_ERRORS.ORA_20001_PREFERENCE_NAME, inStats(reraised), inStats(unknown));
    for (const { owner, table } of tables) this.tables.get(keyOf(owner, table))?.values.delete(name);
  }

  read(nameIn: string, owner?: string, table?: string): string {
    const name = nameIn.trim().toUpperCase();
    const definition = DEFINITIONS[name];
    if (definition === undefined) throw packageFailure(ORACLE_ERRORS.ORA_20001_PREFERENCE_NAME, inStats(PUBLIC_READER));
    const own = owner === undefined || table === undefined ? undefined : this.tables.get(keyOf(owner, table))?.values.get(name);
    return own ?? this.global.get(name) ?? definition.initial;
  }

  renameTable(owner: string, oldName: string, newName: string): void {
    const held = this.tables.get(keyOf(owner, oldName));
    if (held === undefined) return;
    this.tables.delete(keyOf(owner, oldName));
    this.tables.set(keyOf(owner, newName), { ...held, table: newName.toUpperCase() });
  }

  forgetTable(owner: string, table: string): void {
    this.tables.delete(keyOf(owner, table));
  }

  ofTables(): TablePreference[] {
    return [...this.tables.values()].flatMap(({ owner, table, values }) => [...values].map(([name, value]) => ({ owner, table, name, value })));
  }

  contents(): PreferenceContents {
    return { global: [...this.global], tables: this.ofTables() };
  }

  adoptContents(contents: PreferenceContents): void {
    this.global.clear();
    this.tables.clear();
    for (const [name, value] of contents.global) this.global.set(name, value);
    for (const { owner, table, name, value } of contents.tables) {
      const held = this.tables.get(keyOf(owner, table)) ?? { owner, table, values: new Map<string, string>() };
      held.values.set(name, value);
      this.tables.set(keyOf(owner, table), held);
    }
  }
}
