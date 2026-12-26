const SQL_ARGUMENT = /\b(select|insert|update|delete|merge|begin|exec|create|drop|alter|commit|rollback|truncate|grant|revoke)\b/i;

export interface SqlPlusInvocation {
  readonly connArgs: string[] | null;
  readonly startScript: string | null;
}

const QUOTED_LOGON = /\sas\s+\w+$/i;

export function withSplitLogon(args: readonly string[]): string[] {
  return args.flatMap((arg) => (QUOTED_LOGON.test(arg.trim()) && !SQL_ARGUMENT.test(arg) ? arg.trim().split(/\s+/) : [arg]));
}

export function readsStandardInput(line: string): boolean {
  return /<</.test(line) || /(^|\s)<\s*\S/.test(line);
}

export function isSilentSqlPlus(args: readonly string[]): boolean {
  return args.some(arg => /^-s(ilent)?$/i.test(arg));
}

function invocationWords(args: readonly string[]): { readonly options: readonly string[]; readonly startScript: string | null; readonly connectArg: string | undefined } {
  const scriptIndex = args.findIndex(a => a.startsWith('@') && a.length > 1);
  const startScript = scriptIndex === -1 ? null : [args[scriptIndex].slice(1), ...args.slice(scriptIndex + 1)].join(' ');
  const options = scriptIndex === -1 ? args : args.slice(0, scriptIndex);
  return { options, startScript, connectArg: options.find(a => !a.startsWith('-') && (a.includes('/') || a.includes('@'))) };
}

export function parseSqlPlusInvocation(args: readonly string[]): SqlPlusInvocation {
  const { options, startScript, connectArg } = invocationWords(args);
  const isSysdba = /^\s*\/\s+as\s+sysdba\s*$/i.test(options.filter(a => !a.startsWith('-')).join(' '));
  const bareUser = connectArg === undefined && !isSysdba
    ? options.find(a => !a.startsWith('-') && !SQL_ARGUMENT.test(a) && !/^(as|sysdba|sysoper)$/i.test(a))
    : undefined;
  const connArgs = isSysdba ? ['/', 'as', 'sysdba'] : connectArg ? [connectArg] : bareUser ? [bareUser] : null;
  return { connArgs, startScript };
}

export function sqlPlusBatchInput(args: readonly string[], stdin?: string): string[] {
  const { options, connectArg } = invocationWords(args);
  const statements = options
    .filter(a => a !== connectArg && !a.startsWith('-') && SQL_ARGUMENT.test(a))
    .flatMap(a => a.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => `${statement};`));
  const lines = stdin === undefined || stdin === '' ? [] : stdin.replace(/\r?\n$/, '').split(/\r?\n/);
  return [...statements, ...lines];
}

export interface SqlPlusRun {
  readonly output: string;
  readonly exitCode: number;
}
