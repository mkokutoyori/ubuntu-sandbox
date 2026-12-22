import { SUDOERS_DEFAULTS, type DefaultsDeclaration } from './SudoersDefaultsTable';
import { aliasKey, type AliasKind, type DefaultsScopeKind, type DefaultsSetting, type SudoersMember, type SudoersTree } from './SudoersGrammar';

const UINT_MAX = 4_294_967_295;
const INT_MAX = 2_147_483_647;
const SUDO_LOG_FACILITIES: ReadonlySet<string> = new Set(['authpriv', 'auth', 'daemon', 'user', ...Array.from({ length: 8 }, (_, i) => `local${i}`)]);
const SUDO_LOG_PRIORITIES: ReadonlySet<string> = new Set(['alert', 'crit', 'debug', 'emerg', 'err', 'info', 'notice', 'warning', 'none']);

const SCOPE_ALIASES: Readonly<Record<DefaultsScopeKind, AliasKind>> = { user: 'User_Alias', host: 'Host_Alias', runas: 'Runas_Alias', command: 'Cmnd_Alias' };
const ALIAS_ORDER: readonly AliasKind[] = ['Host_Alias', 'Cmnd_Alias', 'User_Alias', 'Runas_Alias'];

function valueIsValid(declaration: DefaultsDeclaration, value: string): boolean {
  switch (declaration.type) {
    case 'int': return /^\s*[+-]?\d+$/.test(value) && Math.abs(Number(value)) <= INT_MAX;
    case 'uint': return /^\s*\+?\d+$/.test(value) && Number(value) <= UINT_MAX;
    case 'mode': return /^[0-7]+$/.test(value) && Number.parseInt(value, 8) <= 0o777;
    case 'tuple': return declaration.values?.includes(value) === true;
    case 'timespec': return /^[+-]?\d*(\.\d*)?$/.test(value);
    case 'timeout': return /^(\d+[dhms]?)+$/i.test(value);
    case 'logfac': return SUDO_LOG_FACILITIES.has(value);
    case 'logpri': return SUDO_LOG_PRIORITIES.has(value);
    case 'rlimit': return value === 'user' || value === 'default' || /^(\d+|infinity)(,(\d+|infinity))?$/.test(value);
    default: return true;
  }
}

function defaultsProblem(setting: DefaultsSetting): { readonly text: string; readonly column: number } | null {
  const at = (text: string, column = setting.column): { text: string; column: number } => ({ text, column });
  const declaration = Object.prototype.hasOwnProperty.call(SUDOERS_DEFAULTS, setting.name) ? SUDOERS_DEFAULTS[setting.name] : undefined;
  if (declaration === undefined) return at(`unknown defaults entry "${setting.name}"`, setting.column + 1);
  if (setting.value === null) {
    const standsAlone = declaration.type === 'flag' || declaration.type === 'logfac' || (declaration.type === 'tuple' && declaration.mayBeNegated === true)
      || (declaration.mayBeNegated === true && setting.negated);
    return standsAlone ? null : at(`no value specified for "${setting.name}"`);
  }
  if ((setting.operator === '+=' || setting.operator === '-=') && declaration.type !== 'list') return at(`invalid operator "${setting.operator}" for "${setting.name}"`);
  if (declaration.type === 'flag') return at(`option "${setting.name}" does not take a value`);
  if (declaration.path === 'chpath' && !/^[/~]/.test(setting.value) && setting.value !== '*') return at(`values for "${setting.name}" must start with a '/', '~', or '*'`);
  if (declaration.path === 'path' && !setting.value.startsWith('/')) return at(`values for "${setting.name}" must start with a '/'`);
  return valueIsValid(declaration, setting.value) ? null : at(`value "${setting.value}" is invalid for option "${setting.name}"`);
}

export interface DefaultsProblem {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

export function defaultsAreValid(setting: DefaultsSetting): boolean {
  return defaultsProblem(setting) === null;
}

export function checkDefaults(settings: readonly DefaultsSetting[]): DefaultsProblem[] {
  return settings.flatMap((setting) => {
    const problem = defaultsProblem(setting);
    return problem === null ? [] : [{ file: setting.file, line: setting.line, text: `${setting.file}:${setting.line}:${problem.column}: ${problem.text}` }];
  });
}

interface Place { readonly file: string; readonly line: number; readonly column: number }

export function checkAliases(tree: SudoersTree, strict: boolean): { readonly lines: string[]; readonly errors: number } {
  const lines: string[] = [];
  const warned = new Set<string>();
  const level = strict ? 'Error' : 'Warning';
  let errors = 0;
  const visit = (name: string, kind: AliasKind, place: Place, open: readonly string[]): void => {
    const alias = tree.aliases.get(aliasKey(kind, name));
    if (alias !== undefined && !open.includes(name)) {
      for (const member of alias.members) if (member.kind === 'alias') visit(member.name, kind, alias, [...open, name]);
      return;
    }
    errors++;
    if (warned.has(name)) return;
    warned.add(name);
    const position = `${level}: ${place.file}:${place.line}:${place.column}:`;
    lines.push(alias === undefined ? `${position} ${kind} "${name}" referenced but not defined` : `${position} cycle in ${kind} "${name}"`);
  };
  const reference = (members: readonly SudoersMember[], kind: AliasKind, place: Place): void => {
    for (const member of members) if (member.kind === 'alias') visit(member.name, kind, place, []);
  };
  const used = new Set<string>();
  const use = (members: readonly SudoersMember[], kind: AliasKind): void => {
    for (const member of members) {
      const key = aliasKey(kind, member.name);
      if (member.kind !== 'alias' || used.has(key)) continue;
      used.add(key);
      use(tree.aliases.get(key)?.members ?? [], kind);
    }
  };
  for (const spec of tree.userSpecs) {
    const walk = (members: readonly SudoersMember[], kind: AliasKind): void => { reference(members, kind, spec); use(members, kind); };
    walk(spec.users, 'User_Alias');
    for (const privilege of spec.privileges) {
      walk(privilege.hosts, 'Host_Alias');
      for (const command of privilege.commands) {
        walk(command.runasUsers ?? [], 'Runas_Alias');
        walk(command.runasGroups ?? [], 'Runas_Alias');
        walk([command.command], 'Cmnd_Alias');
      }
    }
  }
  for (const setting of tree.defaults) if (setting.scope !== null) use(setting.scope.members, SCOPE_ALIASES[setting.scope.kind]);
  const unused = [...tree.aliases.values()].filter((alias) => !used.has(aliasKey(alias.kind, alias.name)))
    .sort((a, b) => (a.name === b.name ? ALIAS_ORDER.indexOf(a.kind) - ALIAS_ORDER.indexOf(b.kind) : a.name < b.name ? -1 : 1));
  for (const alias of unused) lines.push(`Warning: ${alias.file}:${alias.line}:${alias.column}: unused ${alias.kind} "${alias.name}"`);
  return { lines, errors: strict ? errors : 0 };
}
