import { ORACLE_HOME_PROGRAMS, ORACLE_PATCHING_PROGRAMS } from '@/database/oracle/client/homePrograms';
import { Logger } from '@/network/core/Logger';

export type OraclePlatform = typeof import('./oracleEngine');

const PROGRAMS_OUTSIDE_THE_HOME_TABLE = ['orapki', 'mkstore', 'dbstart', 'dbshut', 'oraenv', 'coraenv'];
const REACHES_A_LISTENER = ['nmap'];
const WORDS_READ_AT_MOST = 256;
const SCRIPT_LENGTH_AT_MOST = 65_536;
const NPS_SQL_ACCOUNTING = 'SqlLogging|NpsAccountingConfiguration';

const programs = [...Object.keys(ORACLE_HOME_PROGRAMS), ...Object.keys(ORACLE_PATCHING_PROGRAMS), ...PROGRAMS_OUTSIDE_THE_HOME_TABLE, ...REACHES_A_LISTENER];
const NEEDS_ORACLE = new RegExp(`(?:^|[^\\w-])(?:${programs.join('|')})(?![\\w-])|oracle|oinstall|(?:^|\\D)1521(?!\\d)|${NPS_SQL_ACCOUNTING}`, 'i');

let loaded: OraclePlatform | null = null;
let loading: Promise<OraclePlatform> | null = null;

export function registerOraclePlatform(platform: OraclePlatform): void {
  loaded = platform;
}

export function __forgetOraclePlatform(): void {
  loaded = null;
}

export function loadedOraclePlatform(): OraclePlatform | null {
  return loaded;
}

export function loadOraclePlatform(): Promise<OraclePlatform> {
  if (loaded !== null) return Promise.resolve(loaded);
  loading ??= import('./oracleEngine').then((platform) => {
    loaded = platform;
    return platform;
  }).finally(() => { loading = null; });
  return loading;
}

export function oraclePlatform(): OraclePlatform {
  if (loaded !== null) return loaded;
  loadOraclePlatform().catch((error: unknown) => {
    Logger.error('oracle', 'oracle-platform-load-failed', `Cannot load the Oracle platform: ${error instanceof Error ? error.message : String(error)}`);
  });
  throw new Error('Oracle platform is not loaded: await loadOraclePlatform() first');
}

export function mentionsOracle(text: string): boolean {
  return NEEDS_ORACLE.test(text);
}

export type ScriptReader = (word: string) => string | null;

function scriptMentionsOracle(text: string, scriptNamed: ScriptReader): boolean {
  const seen = new Set<string>();
  const texts = [text];
  for (const read of texts) {
    if (mentionsOracle(read)) return true;
    for (const word of read.split(/[\s;|&<>()'"`]+/)) {
      if (word === '' || seen.has(word) || seen.size >= WORDS_READ_AT_MOST) continue;
      seen.add(word);
      const script = scriptNamed(word);
      if (script !== null && script.length <= SCRIPT_LENGTH_AT_MOST) texts.push(script);
    }
  }
  return false;
}

export function oracleWantedBy(text: string, scriptNamed: ScriptReader = () => null): Promise<unknown> | null {
  return loaded === null && scriptMentionsOracle(text, scriptNamed) ? loadOraclePlatform() : null;
}
