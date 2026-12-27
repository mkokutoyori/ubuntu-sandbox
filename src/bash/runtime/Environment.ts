import type { ShellProgram } from './ShellInvocation';
import type { PromptClock, PromptFacts } from './PromptString';
import { evaluateArithmeticExpression } from './Arithmetic';
import type { ArithmeticScope } from './Arithmetic';
import { ASSOCIATIVE_ARRAY_BUCKETS, BucketTable } from './BucketTable';
import { RESTRICTED_VARIABLES } from './RestrictedShell';

const SHELL_LOCAL_VARIABLES = new Set([
  'UID', 'EUID', 'PPID', 'HOSTNAME', 'BASH', 'BASH_VERSION', 'BASH_VERSINFO', 'BASH_SUBSHELL',
  'OSTYPE', 'HOSTTYPE', 'MACHTYPE', 'IFS', 'PS1', 'PS2', 'PS4',
  'RANDOM', 'SECONDS', 'LINENO', 'BASHPID', 'GROUPS', 'HISTFILE', 'HISTSIZE',
  'COLUMNS', 'LINES', 'SHELLOPTS', 'BASHOPTS',
]);

export const BASH_VERSION = '5.2.21(1)-release';
export const MACHTYPE = 'x86_64-pc-linux-gnu';

const DASH_SHELL_VARIABLES = ['IFS', 'OPTIND'];

const DEFAULT_SHELL_VARIABLES: Readonly<Record<string, string>> = {
  IFS: ' \t\n',
  OPTERR: '1',
  OPTIND: '1',
  OSTYPE: 'linux-gnu',
  HOSTTYPE: 'x86_64',
  MACHTYPE,
  BASH: '/usr/bin/bash',
  BASH_VERSION,
};

const BASH_VERSION_INFORMATION = ['5', '2', '21', '1', 'release', MACHTYPE];

export const SHELL_ONLY_VARIABLES: unique symbol = Symbol('shellOnlyVariables');

export type VariableSeed = Record<string, string> & { [SHELL_ONLY_VARIABLES]?: ReadonlySet<string> };

export function seedWithShellOnly(variables: Record<string, string>, shellOnly: ReadonlySet<string>): VariableSeed {
  const seed: VariableSeed = { ...variables };
  Object.defineProperty(seed, SHELL_ONLY_VARIABLES, { value: shellOnly, enumerable: false });
  return seed;
}

export function shellOnlyNames(variables: Record<string, string>): ReadonlySet<string> {
  return (variables as VariableSeed)[SHELL_ONLY_VARIABLES] ?? new Set();
}

const PARENT_SHELL_OPTIONS: unique symbol = Symbol('parentShellOptions');

export function withParentShellOptions(variables: Record<string, string>, shellOptions: string | undefined): Record<string, string> {
  Object.defineProperty(variables, PARENT_SHELL_OPTIONS, { value: shellOptions, enumerable: false });
  return variables;
}

export function parentShellOptions(variables: Readonly<Record<string, string>>): string | undefined {
  return (variables as { [PARENT_SHELL_OPTIONS]?: string })[PARENT_SHELL_OPTIONS];
}

export interface EnvironmentOptions {
  readonly program?: ShellProgram;
  variables?: VariableSeed;
  scriptName?: string;
  positionalArgs?: string[];
  initialExitCode?: number;
  pid?: number;
  ppid?: number;
  dynamicVariables?: Readonly<Record<string, () => string>>;
  liveTables?: Readonly<Record<string, LiveTable>>;
  traps?: Map<string, string>;
  carried?: CarriedVariables;
  disabledBuiltins?: Set<string>;
  directoryStack?: string[];
  readonlyFunctions?: Set<string>;
  prompt?: PromptSource;
}

export interface PromptSource {
  facts(): PromptFacts;
  readonly clock: PromptClock;
}

export interface CarriedVariables {
  readonly variables: ReadonlyMap<string, Variable>;
  readonly positional: readonly string[];
}

const INTEGER_SHELL_VARIABLES: readonly string[] = ['EUID', 'PPID', 'UID'];
const READONLY_SHELL_VARIABLES: readonly string[] = ['BASHOPTS', 'BASH_VERSINFO', 'SHELLOPTS', ...INTEGER_SHELL_VARIABLES];
const SHELL_MAINTAINED_ARRAYS: ReadonlySet<string> = new Set(['BASH_SOURCE', 'FUNCNAME', 'BASH_LINENO', 'PIPESTATUS']);

const belongsToOneLine = (name: string): boolean => SHELL_LOCAL_VARIABLES.has(name) || SHELL_MAINTAINED_ARRAYS.has(name);

export interface VariableAttributes {
  integer: boolean;
  lowercase: boolean;
  uppercase: boolean;
  capitalize: boolean;
  readonly: boolean;
  exported: boolean;
  trace: boolean;
}

export type VariableKind = 'scalar' | 'indexed' | 'associative';

export interface VariableDescription {
  readonly name: string;
  readonly kind: VariableKind;
  readonly attributes: Readonly<VariableAttributes>;
  readonly nameref: string | undefined;
  readonly value: string | undefined;
  readonly assigned: boolean;
  readonly listed: boolean;
  readonly indexed: ReadonlyArray<readonly [number, string]>;
  readonly associative: ReadonlyArray<readonly [string, string]>;
}

interface Variable {
  kind: VariableKind;
  assigned: boolean;
  value: string | undefined;
  indexed: Map<number, string>;
  associative: BucketTable<string>;
  attributes: VariableAttributes;
  nameref: string | undefined;
  temporary?: 'unlisted' | 'confined' | 'adopted';
  shadowedExport?: string;
}

function freshAttributes(): VariableAttributes {
  return { integer: false, lowercase: false, uppercase: false, capitalize: false, readonly: false, exported: false, trace: false };
}

function freshVariable(kind: VariableKind = 'scalar'): Variable {
  return { kind, assigned: false, value: undefined, indexed: new Map(), associative: new BucketTable(ASSOCIATIVE_ARRAY_BUCKETS), attributes: freshAttributes(), nameref: undefined };
}

function isPlainScalar(variable: Variable): boolean {
  const { exported: _exported, ...others } = variable.attributes;
  return variable.kind === 'scalar' && variable.value !== undefined && variable.nameref === undefined && !Object.values(others).some(Boolean);
}

function cloneVariable(source: Variable): Variable {
  return {
    kind: source.kind,
    assigned: source.assigned,
    value: source.value,
    indexed: new Map(source.indexed),
    associative: new BucketTable(ASSOCIATIVE_ARRAY_BUCKETS, source.associative),
    attributes: { ...source.attributes },
    nameref: source.nameref,
    temporary: source.temporary,
  };
}

export interface LiveTable {
  readonly buckets: number;
  entries(): Iterable<readonly [string, string]>;
  set(key: string, value: string): void;
}

const READONLY_MESSAGE = (name: string): string => `bash: ${name}: readonly variable`;

export class Environment implements ArithmeticScope {
  private readonly variables = new Map<string, Variable>();
  private readonly traps: Map<string, string>;
  private readonly disabledBuiltins: Set<string>;
  private readonly directories: string[];
  private readonly readonlyFunctions: Set<string>;
  private parent: Environment | null = null;
  private _lastExitCode = 0;
  private pathAssignments = 0;
  private forked = false;
  private processId: number | null = null;
  private readonly pid: number;
  private readonly ppid: number | undefined;
  private liveTables: Readonly<Record<string, LiveTable>> = {};
  private dynamic: Readonly<Record<string, () => string>> = {};
  private positional: string[] | undefined;
  private restriction: { readonly invoked: boolean } | null = null;
  private loginShell = false;
  private scriptName = 'bash';
  private backgroundPid = '';

  private readonly prompt: PromptSource | undefined;

  promptSource(): PromptSource | undefined {
    return this.parent === null ? this.prompt : this.parent.promptSource();
  }

  private readonly program: ShellProgram;

  isDash(): boolean { return this.program === 'dash'; }

  constructor(options: EnvironmentOptions = {}) {
    this.pid = options.pid ?? Math.floor(Math.random() * 30000) + 1000;
    this.ppid = options.ppid;
    this.traps = options.traps ?? new Map();
    this.disabledBuiltins = options.disabledBuiltins ?? new Set();
    this.directories = options.directoryStack ?? [];
    this.readonlyFunctions = options.readonlyFunctions ?? new Set();
    if (options.initialExitCode !== undefined) this._lastExitCode = options.initialExitCode;
    this.dynamic = options.dynamicVariables ?? {};
    this.liveTables = options.liveTables ?? {};
    this.prompt = options.prompt;
    this.program = options.program ?? 'bash';
    if (this.program === 'dash') for (const name of DASH_SHELL_VARIABLES) this.store(name, DEFAULT_SHELL_VARIABLES[name], false);
    else for (const [name, value] of Object.entries(DEFAULT_SHELL_VARIABLES)) this.store(name, value, false);
    if (this.program === 'bash') BASH_VERSION_INFORMATION.forEach((value, index) => this.arrayEntry('BASH_VERSINFO').indexed.set(index, value));
    if (options.variables) {
      const shellOnly = options.variables[SHELL_ONLY_VARIABLES];
      for (const [name, value] of Object.entries(options.variables)) {
        this.store(name, value, !belongsToOneLine(name) && !(name in DEFAULT_SHELL_VARIABLES) && shellOnly?.has(name) !== true);
      }
      this.backgroundPid = options.variables['!'] ?? '';
    }
    if (options.scriptName !== undefined) this.scriptName = options.scriptName;
    this.positional = options.positionalArgs ?? [];
    if (this.program === 'bash' && this.ppid !== undefined) this.store('PPID', String(this.ppid), false);
    if (options.carried !== undefined) this.takeOver(options.carried);
    if (this.program !== 'bash') return;
    this.protectShellVariables();
    if (!this.variables.has('OLDPWD')) {
      const previous = freshVariable();
      previous.attributes.exported = true;
      this.variables.set('OLDPWD', previous);
    }
  }

  private protectShellVariables(): void {
    for (const name of READONLY_SHELL_VARIABLES) {
      const variable = this.variables.get(name);
      if (variable !== undefined) variable.attributes.readonly = true;
    }
    for (const name of INTEGER_SHELL_VARIABLES) {
      const variable = this.variables.get(name);
      if (variable !== undefined) variable.attributes.integer = true;
    }
  }

  maintain(name: string, value: string): void {
    const found = this.find(name);
    if (found === undefined) this.store(name, value, false);
    else found.variable.value = value;
    if (this.program === 'bash') this.root().protectShellVariables();
  }


  private takeOver(carried: CarriedVariables): void {
    this.positional = [...carried.positional];
    for (const [name, variable] of carried.variables) {
      const current = this.variables.get(name);
      const taken = cloneVariable(variable);
      if (taken.kind === 'scalar' && current !== undefined) taken.value = current.value;
      taken.attributes.exported = current?.attributes.exported ?? taken.attributes.exported;
      this.variables.set(name, taken);
    }
  }

  carry(): CarriedVariables {
    const kept = [...this.variables].filter(([name, variable]) => !belongsToOneLine(name) && !isPlainScalar(variable));
    return { variables: new Map(kept.map(([name, variable]) => [name, cloneVariable(variable)])), positional: [...(this.positional ?? [])] };
  }

  private store(name: string, value: string, exported: boolean): void {
    const variable = this.variables.get(name) ?? freshVariable();
    variable.value = value;
    variable.attributes.exported = exported;
    this.variables.set(name, variable);
  }

  private arrayEntry(name: string): Variable {
    const variable = this.variables.get(name) ?? freshVariable('indexed');
    variable.kind = 'indexed';
    this.variables.set(name, variable);
    return variable;
  }

  private find(name: string): { variable: Variable; scope: Environment } | undefined {
    let cursor: Environment | null = this;
    while (cursor) {
      const variable = cursor.variables.get(name);
      if (variable !== undefined) return { variable, scope: cursor };
      cursor = cursor.parent;
    }
    return this.findLive(name);
  }

  private isLiveTable(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.liveTables, name);
  }

  private findLive(name: string): { variable: Variable; scope: Environment } | undefined {
    if (name === 'DIRSTACK' && this.program === 'bash') {
      const variable = freshVariable('indexed');
      variable.assigned = true;
      this.wholeDirectoryStack().forEach((directory, index) => variable.indexed.set(index, directory));
      return { variable, scope: this.root() };
    }
    const table = this.isLiveTable(name) ? this.liveTables[name] : undefined;
    if (table === undefined) return undefined;
    const variable = freshVariable('associative');
    variable.assigned = true;
    variable.associative = new BucketTable(table.buckets);
    for (const [key, value] of table.entries()) variable.associative.set(key, value);
    return { variable, scope: this.root() };
  }

  dynamicNames(): string[] {
    return this.program === 'bash' ? Object.keys(this.dynamic).filter((name) => /^\w+$/.test(name)) : [];
  }

  ownNames(): string[] {
    return [...this.variables.keys()].sort();
  }

  private root(): Environment {
    let cursor: Environment = this;
    while (cursor.parent !== null) cursor = cursor.parent;
    return cursor;
  }

  private namerefTarget(name: string): string | undefined {
    return this.find(name)?.variable.nameref;
  }

  resolveName(name: string, depth = 0): string {
    if (depth >= 16) return name;
    const target = this.namerefTarget(name);
    if (target === undefined || target === name) return name;
    return this.resolveName(target, depth + 1);
  }

  declareNameref(name: string, target: string): void {
    const found = this.find(name) ?? { variable: freshVariable(), scope: this.root() };
    found.variable.nameref = target;
    found.scope.variables.set(name, found.variable);
  }

  private positionalList(): string[] {
    let cursor: Environment | null = this;
    while (cursor) {
      if (cursor.positional !== undefined) return cursor.positional;
      cursor = cursor.parent;
    }
    return [];
  }

  private scriptNameValue(): string {
    return this.scriptName;
  }

  get(name: string): string | undefined {
    const special = this.getSpecial(name);
    if (special !== undefined) return special;
    const computed = this.program === 'dash' && name !== '-' ? undefined : this.dynamic[name];
    if (computed !== undefined) return computed();
    const resolved = this.resolveName(name);
    const found = this.find(resolved);
    if (found === undefined) return undefined;
    const { variable } = found;
    if (variable.kind === 'indexed') return variable.indexed.get(0);
    if (variable.kind === 'associative') return variable.associative.get('0');
    return variable.value;
  }

  private convert(variable: Variable, value: string): string {
    let result = value;
    if (variable.attributes.integer) result = String(evaluateArithmeticExpression(result, this));
    if (variable.attributes.lowercase) result = result.toLowerCase();
    else if (variable.attributes.uppercase) result = result.toUpperCase();
    else if (variable.attributes.capitalize) result = result.charAt(0).toUpperCase() + result.slice(1).toLowerCase();
    return result;
  }

  private target(name: string): { variable: Variable; scope: Environment } {
    const found = this.find(name);
    if (found !== undefined) return found;
    const root = this.root();
    const variable = freshVariable();
    root.variables.set(name, variable);
    return { variable, scope: root };
  }

  private writable(name: string): { variable: Variable; scope: Environment } {
    const found = this.target(name);
    if (found.variable.attributes.readonly) throw new Error(READONLY_MESSAGE(name));
    return found;
  }

  globalScope(): Environment { return this.root(); }

  lend(name: string, value: string | undefined, exported: boolean, listed = true): (keepsAdopted?: boolean) => void {
    name = this.resolveName(name);
    if (name === 'PATH') this.root().pathAssignments++;
    const scope = this.find(name)?.scope ?? this.root();
    const held = scope.variables.get(name);
    const lent = freshVariable();
    lent.value = value;
    lent.attributes.exported = exported;
    lent.temporary = listed ? 'confined' : 'unlisted';
    scope.variables.set(name, lent);
    return (keepsAdopted = false) => {
      if (name === 'PATH') this.root().pathAssignments++;
      if (keepsAdopted && lent.temporary === 'adopted') lent.temporary = undefined;
      else if (held === undefined) scope.variables.delete(name);
      else scope.variables.set(name, held);
    };
  }

  receive(values: ReadonlyMap<string, string>): void {
    for (const [name, value] of values) {
      if (name === 'PATH') this.root().pathAssignments++;
      const variable = freshVariable();
      variable.value = value;
      variable.attributes.exported = true;
      variable.temporary = 'confined';
      this.variables.set(name, variable);
    }
  }

  giveBack(): void {
    for (const [name, variable] of this.variables) {
      if (variable.temporary === undefined) continue;
      if (name === 'PATH') this.root().pathAssignments++;
      if (variable.temporary !== 'adopted') continue;
      const scope = this.parent?.find(name)?.scope ?? this.root();
      scope.variables.set(name, { ...variable, temporary: undefined });
    }
  }

  adoptProcess(pid: number): void { this.root().processId = pid; }

  processOf(reserve: () => number | undefined): number {
    const root = this.root();
    root.processId ??= (root.forked ? reserve() : undefined) ?? root.pid;
    return root.processId;
  }

  pathRevision(): number { return this.root().pathAssignments; }

  set(name: string, value: string): void {
    if (name === 'PATH') this.root().pathAssignments++;
    name = this.resolveName(name);
    const { variable } = this.writable(name);
    const converted = this.convert(variable, value);
    if (variable.kind === 'indexed') variable.indexed.set(0, converted);
    else if (variable.kind === 'associative') variable.associative.set('0', converted);
    else variable.value = converted;
  }

  appendScalar(name: string, value: string): void {
    name = this.resolveName(name);
    const { variable } = this.writable(name);
    if (variable.attributes.integer) {
      const current = this.get(name) ?? '0';
      this.set(name, `${current === '' ? '0' : current}+(${value})`);
      return;
    }
    this.set(name, (this.get(name) ?? '') + value);
  }

  declareLocal(name: string): void {
    if (!this.variables.has(name)) this.variables.set(name, freshVariable());
  }

  declare(name: string, kind: VariableKind | undefined, attributes: Partial<VariableAttributes>, local: boolean): void {
    name = this.resolveName(name);
    let scope: Environment;
    if (local) {
      scope = this;
      if (!this.variables.has(name)) {
        const inherited = this.find(name)?.variable;
        if (inherited?.attributes.readonly) throw new Error(READONLY_MESSAGE(name));
        const variable = freshVariable(kind ?? 'scalar');
        variable.attributes.exported = inherited?.attributes.exported === true;
        this.variables.set(name, variable);
      }
    } else {
      scope = this.find(name)?.scope ?? this.root();
      if (!scope.variables.has(name)) scope.variables.set(name, freshVariable(kind ?? 'scalar'));
    }
    const variable = scope.variables.get(name) as Variable;
    if (variable.attributes.readonly && attributes.readonly !== false && Object.keys(attributes).length > 0 && kind !== undefined) {
      throw new Error(READONLY_MESSAGE(name));
    }
    if (kind !== undefined && variable.kind !== kind) {
      if (variable.kind === 'scalar' && variable.value !== undefined) {
        if (kind === 'indexed') variable.indexed.set(0, variable.value);
        else variable.associative.set('0', variable.value);
      }
      variable.kind = kind;
      variable.value = undefined;
    }
    if (variable.temporary !== undefined && (attributes.exported === true || attributes.readonly === true)) variable.temporary = 'adopted';
    for (const [attribute, on] of Object.entries(attributes) as Array<[keyof VariableAttributes, boolean]>) {
      if (attribute === 'readonly' && !on && variable.attributes.readonly) continue;
      if (attribute === 'lowercase' && on) variable.attributes.uppercase = false;
      if (attribute === 'uppercase' && on) variable.attributes.lowercase = false;
      variable.attributes[attribute] = on;
    }
  }

  describe(name: string): VariableDescription | undefined {
    const found = this.find(name);
    if (found === undefined) return undefined;
    const { variable } = found;
    return {
      name,
      kind: variable.kind,
      attributes: variable.attributes,
      nameref: variable.nameref,
      assigned: variable.assigned,
      listed: variable.temporary !== 'unlisted',
      value: variable.value,
      indexed: [...variable.indexed.entries()].sort((a, b) => a[0] - b[0]),
      associative: [...variable.associative.entries()],
    };
  }

  visibleNames(): string[] {
    const live = this.program === 'bash' ? ['DIRSTACK', ...Object.keys(this.liveTables)] : [];
    return [...new Set([...this.storedNames().filter((name) => !name.endsWith('%%')), ...live])].sort();
  }

  private storedNames(): string[] {
    const names = new Set<string>();
    let cursor: Environment | null = this;
    while (cursor) {
      for (const name of cursor.variables.keys()) names.add(name);
      cursor = cursor.parent;
    }
    return [...names].sort();
  }

  namesWithPrefix(prefix: string): string[] {
    return this.visibleNames().filter((name) => name.startsWith(prefix) && /^[A-Za-z_][A-Za-z_0-9]*$/.test(name) && this.isSet(name));
  }

  getParent(): Environment | null { return this.parent; }
  setTrap(signal: string, body: string): void { if (this.parent !== null) this.parent.setTrap(signal, body); else this.traps.set(signal, body); }
  clearTrap(signal: string): void { if (this.parent !== null) this.parent.clearTrap(signal); else this.traps.delete(signal); }
  getTrap(signal: string): string | undefined { return this.parent !== null ? this.parent.getTrap(signal) : this.traps.get(signal); }
  setBuiltinDisabled(name: string, disabled: boolean): void {
    if (this.parent !== null) { this.parent.setBuiltinDisabled(name, disabled); return; }
    if (disabled) this.disabledBuiltins.add(name); else this.disabledBuiltins.delete(name);
  }
  isBuiltinDisabled(name: string): boolean { return this.parent !== null ? this.parent.isBuiltinDisabled(name) : this.disabledBuiltins.has(name); }
  setFunctionReadonly(name: string): void { this.root().readonlyFunctions.add(name); }
  isFunctionReadonly(name: string): boolean { return this.root().readonlyFunctions.has(name); }
  listDisabledBuiltins(): string[] { return this.parent !== null ? this.parent.listDisabledBuiltins() : [...this.disabledBuiltins]; }
  directoryStack(): string[] { return this.root().directories; }
  wholeDirectoryStack(): readonly string[] { return [this.get('PWD') ?? '/', ...this.directoryStack()]; }
  restrict(invoked: boolean): void {
    if (this.parent !== null) { this.parent.restrict(invoked); return; }
    this.restriction ??= { invoked };
    for (const name of RESTRICTED_VARIABLES) this.setReadonly(name);
  }
  isRestricted(): boolean { return this.parent !== null ? this.parent.isRestricted() : this.restriction !== null; }
  startedRestricted(): boolean { return this.parent !== null ? this.parent.startedRestricted() : this.restriction?.invoked === true; }
  markLoginShell(): void {
    if (this.parent !== null) this.parent.markLoginShell();
    else this.loginShell = true;
  }
  isLoginShell(): boolean { return this.parent !== null ? this.parent.isLoginShell() : this.loginShell; }
  listTraps(): Array<[string, string]> { return this.parent !== null ? this.parent.listTraps() : [...this.traps.entries()]; }

  setReadonly(name: string, value?: string): void {
    if (value !== undefined) this.set(name, value);
    this.declare(name, undefined, { readonly: true }, false);
  }

  isExported(name: string): boolean {
    return this.find(this.resolveName(name))?.variable.attributes.exported === true;
  }

  isReadonly(name: string): boolean {
    return this.find(this.resolveName(name))?.variable.attributes.readonly === true;
  }

  unset(name: string): void {
    name = this.resolveName(name);
    const found = this.find(name);
    if (found === undefined) return;
    if (found.variable.attributes.readonly) throw new Error(`bash: unset: ${name}: cannot unset: readonly variable`);
    const leavesTrace = this.program === 'dash' ? found.scope.parent !== null : found.scope === this && this.parent !== null && found.variable.temporary === undefined;
    if (leavesTrace) found.scope.variables.set(name, freshVariable());
    else found.scope.variables.delete(name);
  }

  unsetReference(name: string): void {
    const found = this.find(name);
    if (found?.variable.nameref !== undefined) found.scope.variables.delete(name);
  }

  isSet(name: string): boolean {
    if (this.get(name) !== undefined) return true;
    const found = this.find(this.resolveName(name));
    return found !== undefined && (found.variable.indexed.size > 0 || found.variable.associative.size > 0);
  }

  // ─── Indexed arrays ───────────────────────────────────────────

  getArray(name: string): string[] | undefined {
    const found = this.find(this.resolveName(name));
    if (found === undefined || found.variable.kind !== 'indexed') return undefined;
    return [...found.variable.indexed.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
  }

  getArrayIndices(name: string): number[] {
    const found = this.find(this.resolveName(name));
    if (found === undefined || found.variable.kind !== 'indexed') return [];
    return [...found.variable.indexed.keys()].sort((a, b) => a - b);
  }

  setArray(name: string, values: string[]): void {
    name = this.resolveName(name);
    const { variable } = this.writable(name);
    variable.kind = 'indexed';
    variable.value = undefined;
    variable.assigned = true;
    variable.indexed = new Map(values.map((value, index) => [index, this.convert(variable, value)]));
  }

  appendArray(name: string, values: string[]): void {
    name = this.resolveName(name);
    const { variable } = this.writable(name);
    if (variable.kind === 'scalar') {
      if (variable.value !== undefined) variable.indexed.set(0, variable.value);
      variable.kind = 'indexed';
      variable.value = undefined;
    }
    variable.assigned = true;
    const indices = [...variable.indexed.keys()];
    let next = indices.length === 0 ? 0 : Math.max(...indices) + 1;
    for (const value of values) variable.indexed.set(next++, this.convert(variable, value));
  }

  setArrayElement(name: string, index: number, value: string): void {
    name = this.resolveName(name);
    const { variable } = this.writable(name);
    if (variable.kind === 'scalar') {
      if (variable.value !== undefined) variable.indexed.set(0, variable.value);
      variable.kind = 'indexed';
      variable.value = undefined;
    }
    const position = index < 0 ? this.nextIndex(variable) + index : index;
    if (position < 0) throw new Error(`bash: ${name}[${index}]: bad array subscript`);
    variable.assigned = true;
    variable.indexed.set(position, this.convert(variable, value));
    if (name === 'DIRSTACK' && position > 0 && position <= this.directoryStack().length) this.directoryStack()[position - 1] = value;
  }

  emptyArray(name: string): void {
    const found = this.find(this.resolveName(name));
    if (found === undefined) return;
    found.variable.assigned = true;
    found.variable.indexed.clear();
  }

  private nextIndex(variable: Variable): number {
    const indices = [...variable.indexed.keys()];
    return indices.length === 0 ? 0 : Math.max(...indices) + 1;
  }

  unsetArrayElement(name: string, index: number): void {
    const found = this.find(this.resolveName(name));
    if (found === undefined) return;
    if (found.variable.attributes.readonly) throw new Error(`bash: unset: ${name}: cannot unset: readonly variable`);
    const position = index < 0 ? this.nextIndex(found.variable) + index : index;
    found.variable.indexed.delete(position);
  }

  getArrayElement(name: string, idx: number): string | undefined {
    const found = this.find(this.resolveName(name));
    if (found === undefined || found.variable.kind !== 'indexed') return undefined;
    const position = idx < 0 ? this.nextIndex(found.variable) + idx : idx;
    return found.variable.indexed.get(position);
  }

  getArrayLength(name: string): number {
    const found = this.find(this.resolveName(name));
    return found !== undefined && found.variable.kind === 'indexed' ? found.variable.indexed.size : 0;
  }

  // ─── Associative arrays ───────────────────────────────────────

  declareAssoc(name: string): void {
    this.declare(name, 'associative', {}, false);
  }

  isAssoc(name: string): boolean {
    return this.find(this.resolveName(name))?.variable.kind === 'associative';
  }

  setAssocElement(name: string, key: string, value: string): void {
    name = this.resolveName(name);
    const { variable } = this.writable(name);
    if (variable.kind !== 'associative') {
      if (variable.kind === 'scalar' && variable.value !== undefined) variable.associative.set('0', variable.value);
      variable.kind = 'associative';
      variable.value = undefined;
    }
    variable.assigned = true;
    variable.associative.set(key, this.convert(variable, value));
    if (this.isLiveTable(name)) this.liveTables[name].set(key, value);
  }

  getAssocElement(name: string, key: string): string | undefined {
    const found = this.find(this.resolveName(name));
    return found?.variable.kind === 'associative' ? found.variable.associative.get(key) : undefined;
  }

  unsetAssocElement(name: string, key: string): void {
    const found = this.find(this.resolveName(name));
    if (found?.variable.kind === 'associative') found.variable.associative.delete(key);
  }

  clearAssoc(name: string): void {
    const found = this.find(this.resolveName(name));
    if (found?.variable.kind !== 'associative') return;
    found.variable.assigned = true;
    found.variable.associative.clear();
  }

  getAssocValues(name: string): string[] {
    const found = this.find(this.resolveName(name));
    return found?.variable.kind === 'associative' ? [...found.variable.associative.values()] : [];
  }

  getAssocKeys(name: string): string[] {
    const found = this.find(this.resolveName(name));
    return found?.variable.kind === 'associative' ? [...found.variable.associative.keys()] : [];
  }

  getAssocSize(name: string): number {
    const found = this.find(this.resolveName(name));
    return found?.variable.kind === 'associative' ? found.variable.associative.size : 0;
  }

  // ─── Export ───────────────────────────────────────────────────

  export(name: string, value?: string): void {
    if (value !== undefined) this.set(name, value);
    this.declare(name, undefined, { exported: true }, false);
  }

  unexport(name: string): void {
    const found = this.find(this.resolveName(name));
    if (found !== undefined) found.variable.attributes.exported = false;
  }

  private exportedValue(name: string): string | undefined {
    if (this.find(name)?.variable.attributes.exported === true) {
      const value = this.get(name);
      if (value !== undefined) return value;
    }
    if (this.program === 'dash') return undefined;
    for (let scope = this.parent; scope !== null; scope = scope.parent) {
      const variable = scope.variables.get(name);
      if (variable?.attributes.exported === true && variable.value !== undefined) return variable.value;
    }
    return this.find(name)?.variable.shadowedExport;
  }

  getExported(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const name of this.storedNames()) {
      const value = this.exportedValue(name);
      if (value !== undefined) result[name] = value;
    }
    return result;
  }

  // ─── Positional parameters ────────────────────────────────────

  setPositionalArgs(args: string[]): void {
    this.positional = [...args];
  }

  getPositionalArgs(): string[] {
    return [...this.positionalList()];
  }

  // ─── Scope management ─────────────────────────────────────────

  createChild(): Environment {
    const child = new Environment({ pid: this.pid, ppid: this.ppid, initialExitCode: this.lastExitCode, dynamicVariables: this.dynamic, liveTables: this.liveTables, prompt: this.promptSource(), program: this.program });
    child.variables.clear();
    child.parent = this;
    child.positional = undefined;
    child.scriptName = this.scriptName;
    return child;
  }

  createSubshell(): Environment {
    const sub = new Environment({ pid: this.pid, ppid: this.ppid, initialExitCode: this.lastExitCode, dynamicVariables: this.dynamic, liveTables: this.liveTables, prompt: this.promptSource(), program: this.program });
    sub.variables.clear();
    for (const name of this.storedNames()) {
      const found = this.find(name);
      if (found === undefined) continue;
      const variable = cloneVariable(found.variable);
      variable.temporary = undefined;
      variable.shadowedExport = this.exportedValue(name);
      sub.variables.set(name, variable);
    }
    sub.positional = [...this.positionalList()];
    for (const name of this.listDisabledBuiltins()) sub.disabledBuiltins.add(name);
    sub.directories.push(...this.directoryStack());
    for (const name of this.root().readonlyFunctions) sub.readonlyFunctions.add(name);
    for (const [signal, body] of this.listTraps()) if (body === '') sub.traps.set(signal, body);
    sub.forked = true;
    sub.scriptName = this.scriptName;
    sub.restriction = this.rootRestriction();
    sub.loginShell = this.isLoginShell();
    sub.subshell = true;
    sub.backgroundPid = this.root().backgroundPid;
    return sub;
  }

  private subshell = false;

  isSubshell(): boolean {
    return this.parent !== null ? this.parent.isSubshell() : this.subshell;
  }

  private rootRestriction(): { readonly invoked: boolean } | null {
    return this.parent !== null ? this.parent.rootRestriction() : this.restriction;
  }

  get lastExitCode(): number { return this._lastExitCode; }
  set lastExitCode(code: number) { this._lastExitCode = code; }

  recordBackgroundPid(pid: string): void {
    this.root().backgroundPid = pid;
  }

  private getSpecial(name: string): string | undefined {
    switch (name) {
      case '?': return String(this._lastExitCode);
      case '$': return String(this.pid);
      case '!': return this.root().backgroundPid;
      case '#': return String(this.positionalList().length);
      case '0': return this.scriptNameValue();
      case '@':
      case '*': return this.positionalList().join(' ');
      case 'PPID': return this.ppid !== undefined ? String(this.ppid) : undefined;
      default:
        if (/^[1-9][0-9]*$/.test(name)) return this.positionalList()[Number(name) - 1];
        return undefined;
    }
  }

  getAll(): Map<string, string> {
    const result = new Map<string, string>();
    for (const name of this.storedNames()) {
      const value = this.get(name);
      if (value !== undefined) result.set(name, value);
    }
    return result;
  }
}
