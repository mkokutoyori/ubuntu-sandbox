import { LRM_ERRORS, ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { dataPumpKeywords } from './dataPumpHelp';

export type DataPumpTool = 'expdp' | 'impdp';

export interface DataPumpCommandLine {
  readonly ok: true;
  readonly logon: DataPumpLogon | null;
  readonly parameters: ReadonlyMap<string, string>;
  readonly display: string;
  readonly attach: string | null;
}

export interface DataPumpLogon {
  readonly words: readonly string[];
  readonly hasPassword: boolean;
}

export type ParsedDataPumpArguments = DataPumpCommandLine | { readonly ok: false; readonly lines: readonly string[] };

const ALLOWED_VALUES: Readonly<Record<string, ReadonlySet<string>>> = {
  CONTENT: new Set(['ALL', 'DATA_ONLY', 'METADATA_ONLY']),
  TABLE_EXISTS_ACTION: new Set(['SKIP', 'APPEND', 'TRUNCATE', 'REPLACE']),
  ESTIMATE: new Set(['BLOCKS', 'STATISTICS']),
  ENCRYPTION: new Set(['ALL', 'DATA_ONLY', 'ENCRYPTED_COLUMNS_ONLY', 'METADATA_ONLY', 'NONE']),
  ENCRYPTION_ALGORITHM: new Set(['AES128', 'AES192', 'AES256']),
  ENCRYPTION_MODE: new Set(['DUAL', 'PASSWORD', 'TRANSPARENT']),
};
const INTEGERS = new Set(['PARALLEL', 'STATUS']);
const LOGON = /^\s*(\S+)\s+as\s+(\w+)\s*$/i;

export function isAffirmative(value: string | undefined): boolean {
  return /^(?:Y|YES|TRUE)$/i.test(value ?? '');
}

function rejoinQuotedArguments(args: readonly string[]): readonly string[] {
  const joined: string[] = [];
  let quote: string | null = null;
  let depth = 0;
  for (const arg of args) {
    if (quote !== null || depth > 0) joined.push(`${joined.pop()} ${arg}`);
    else joined.push(arg);
    for (const char of arg) {
      if (quote !== null) quote = char === quote ? null : quote;
      else if (char === '"' || char === "'") quote = char;
      else if (char === '(') depth++;
      else if (char === ')') depth = Math.max(0, depth - 1);
    }
  }
  return joined;
}

export function parseDataPumpArguments(tool: DataPumpTool, args: readonly string[], readFile: (path: string) => string | null): ParsedDataPumpArguments {
  const refused = (...lines: string[]): ParsedDataPumpArguments => ({ ok: false, lines });
  const { logon, shown, rest: afterLogon } = takeLogon(rejoinQuotedArguments(args));
  const attach = logon !== null && afterLogon[0] !== undefined && !afterLogon[0].includes('=') ? afterLogon[0] : null;
  const rest = attach === null ? afterLogon : afterLogon.slice(1);
  const parameters = new Map<string, string>();
  const problem = readParameters(tool, rest, parameters);
  if (problem !== null) return refused(problem);
  const parameterFile = parameters.get('PARFILE');
  if (parameterFile !== undefined) {
    const text = readFile(parameterFile);
    if (text === null) return refused(oracleError(ORACLE_ERRORS.LRM_00109, parameterFile), oracleError(LRM_ERRORS.LRM_00113, parameterFile));
    const typed = new Map(parameters);
    const inFile = readParameters(tool, parameterFileEntries(text), parameters);
    if (inFile !== null) return refused(inFile, oracleError(LRM_ERRORS.LRM_00113, parameterFile));
    for (const [keyword, value] of typed) parameters.set(keyword, value);
  }
  return { ok: true, logon, attach, parameters, display: [shown, ...rest.map(maskEncryptionPassword)].filter(part => part !== '').join(' ') };
}

function takeLogon(args: readonly string[]): { logon: DataPumpLogon | null; shown: string; rest: readonly string[] } {
  const first = args[0]?.replace(/^userid=/i, '');
  if (first === undefined || (first === args[0] && first.includes('=') && !first.includes('/'))) return { logon: null, shown: '', rest: args };
  const administrative = LOGON.exec(first.replace(/^(['"])(.*)\1$/s, '$2'));
  if (administrative !== null) {
    const [, credentials, privilege] = administrative;
    return {
      logon: { words: [credentials, 'as', privilege], hasPassword: credentials.includes('/') },
      shown: `"${maskPassword(credentials)} AS ${privilege.toUpperCase()}"`, rest: args.slice(1),
    };
  }
  const credentials = first.replace(/^"([^"]*)"$/, '$1');
  const masked = maskPassword(credentials);
  return { logon: { words: [credentials], hasPassword: credentials.split('@')[0].includes('/') }, shown: credentials === first ? masked : `"${masked}"`, rest: args.slice(1) };
}

function maskEncryptionPassword(entry: string): string {
  return entry.replace(/^(encryption_password=).*$/is, '$1********');
}

function maskPassword(credentials: string): string {
  const slash = credentials.indexOf('/');
  const at = credentials.indexOf('@', slash + 1);
  return `${slash === -1 ? credentials.split('@')[0] : credentials.slice(0, slash)}/********${at === -1 ? '' : credentials.slice(at)}`;
}

function parameterFileEntries(text: string): string[] {
  return text.split('\n').map(line => line.replace(/(^|\s)#.*$/, '').trim()).filter(line => line !== '').map(line => line.replace(/\s*=\s*/, '='));
}

function readParameters(tool: DataPumpTool, entries: readonly string[], parameters: Map<string, string>): string | null {
  const known = dataPumpKeywords(tool);
  for (const entry of entries) {
    const equals = entry.indexOf('=');
    const name = equals === -1 ? entry : entry.slice(0, equals);
    const keyword = name.toUpperCase();
    if (!known.has(keyword)) return equals === -1 ? oracleError(LRM_ERRORS.LRM_00108, name) : oracleError(LRM_ERRORS.LRM_00101, name);
    const value = equals === -1 ? '' : entry.slice(equals + 1);
    if (value === '') return LRM_ERRORS.LRM_00118;
    if (INTEGERS.has(keyword) && !/^\d+$/.test(value)) return oracleError(LRM_ERRORS.LRM_00104, value, name.toLowerCase());
    if (ALLOWED_VALUES[keyword]?.has(value.toUpperCase()) === false) return oracleError(LRM_ERRORS.LRM_00121, value, name.toLowerCase());
    const previous = parameters.get(keyword);
    parameters.set(keyword, (keyword === 'INCLUDE' || keyword === 'EXCLUDE') && previous !== undefined ? `${previous},${value}` : value);
  }
  return null;
}
