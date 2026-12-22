import type { DefaultsSetting } from './SudoersGrammar';

const INITIAL_CHECK = ['COLORTERM', 'LANG', 'LANGUAGE', 'LC_*', 'LINGUAS', 'TERM', 'TZ'];
const INITIAL_KEEP = ['COLORS', 'DISPLAY', 'HOSTNAME', 'KRB5CCNAME', 'LS_COLORS', 'PATH', 'PS1', 'PS2', 'XAUTHORITY', 'XAUTHORIZATION'];
const INITIAL_DELETE = [
  'IFS', 'CDPATH', 'LOCALDOMAIN', 'RES_OPTIONS', 'HOSTALIASES', 'NLSPATH', 'PATH_LOCALE', 'LD_*', '_RLD*', 'TERMINFO', 'TERMINFO_DIRS',
  'TERMPATH', 'TERMCAP', 'ENV', 'BASH_ENV', 'PS4', 'GLOBIGNORE', 'BASHOPTS', 'SHELLOPTS', 'JAVA_TOOL_OPTIONS', 'PERLIO_DEBUG', 'PERLLIB',
  'PERL5LIB', 'PERL5OPT', 'PERL5DB', 'FPATH', 'NULLCMD', 'READNULLCMD', 'ZDOTDIR', 'TMPPREFIX', 'PYTHONHOME', 'PYTHONPATH', 'PYTHONINSPECT',
  'PYTHONUSERBASE', 'RUBYLIB', 'RUBYOPT', '*=()*',
];
const STANDARD_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

export interface SudoEnvironmentRequest {
  readonly caller: Readonly<Record<string, string>>;
  readonly settings: readonly DefaultsSetting[];
  readonly securePath: string | undefined;
  readonly target: { readonly username: string; readonly home: string; readonly shell: string };
  readonly invoker: { readonly username: string; readonly uid: number; readonly gid: number };
  readonly command: string;
  readonly preservesAll: boolean;
  readonly preserved: readonly string[];
  readonly resetsHome: boolean;
  readonly startsShell: boolean;
  readonly assigned: Readonly<Record<string, string>>;
}

function listOf(initial: readonly string[], name: string, settings: readonly DefaultsSetting[]): string[] {
  let list = [...initial];
  for (const setting of settings) {
    if (setting.name !== name) continue;
    const words = (setting.value ?? '').split(/\s+/).filter((word) => word !== '');
    if (setting.negated) list = [];
    else if (setting.operator === '=') list = words;
    else if (setting.operator === '+=') list.push(...words.filter((word) => !list.includes(word)));
    else if (setting.operator === '-=') list = list.filter((word) => !words.includes(word));
  }
  return list;
}

function flagOf(initial: boolean, name: string, settings: readonly DefaultsSetting[]): boolean {
  return settings.reduce((value, setting) => (setting.name === name && setting.operator === null ? !setting.negated : value), initial);
}

function matches(patterns: readonly string[], name: string, value: string): boolean {
  return patterns.some((pattern) => {
    const text = pattern.includes('=') ? `${name}=${value}` : name;
    const expression = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${expression}$`).test(text);
  });
}

function timeZoneIsSafe(value: string): boolean {
  const path = value.startsWith(':') ? value.slice(1) : value;
  if (path.startsWith('/')) return path.startsWith('/usr/share/zoneinfo') && !path.split('/').includes('..');
  return !/[\s]/.test(path) && !path.split('/').includes('..') && path.length < 4096;
}

export function sudoEnvironment(request: SudoEnvironmentRequest): Record<string, string> {
  const { caller, settings, target, invoker } = request;
  const check = listOf(INITIAL_CHECK, 'env_check', settings);
  const keep = [...listOf(INITIAL_KEEP, 'env_keep', settings), ...request.preserved];
  const remove = listOf(INITIAL_DELETE, 'env_delete', settings);
  const checked = (name: string, value: string): boolean | null => {
    if (!matches(check, name, value)) return null;
    return name === 'TZ' ? timeZoneIsSafe(value) : !/[/%]/.test(value);
  };
  const env: Record<string, string> = {};
  const resets = flagOf(true, 'env_reset', settings) && !request.preservesAll;
  for (const [name, value] of Object.entries(caller)) {
    const verdict = checked(name, value);
    const kept = resets
      ? verdict ?? (matches(keep, name, value) || (request.startsShell && name === 'SHELL'))
      : verdict !== false && !matches(remove, name, value);
    if (kept && !(resets && value.startsWith('() '))) env[name] = value;
  }
  if (resets && env.MAIL === undefined) env.MAIL = `/var/mail/${target.username}`;
  if (request.securePath !== undefined) env.PATH = request.securePath;
  if (!resets || (env.USER === undefined && env.LOGNAME === undefined)) {
    env.LOGNAME = target.username;
    env.USER = target.username;
  } else {
    env.LOGNAME ??= env.USER;
    env.USER ??= env.LOGNAME;
  }
  const setsHome = flagOf(false, 'always_set_home', settings) || request.resetsHome || (request.startsShell && flagOf(false, 'set_home', settings));
  if (setsHome || (resets && env.HOME === undefined)) env.HOME = target.home;
  env.SHELL ??= target.shell;
  env.TERM ??= 'unknown';
  env.PATH ??= STANDARD_PATH;
  return {
    ...env,
    SUDO_COMMAND: request.command, SUDO_USER: invoker.username, SUDO_UID: String(invoker.uid), SUDO_GID: String(invoker.gid),
    ...request.assigned,
  };
}
