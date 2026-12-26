import { profileHeaderOf, withProfileHeader } from '../ProfileFlags';
import { PolicySyntaxError } from '../PolicyLexer';
import { ignoredPolicyFile, type PolicyFilesystem } from '../PolicyStore';
import {
  Glob, IncludeToolRule, ProfileToolError, RULE_TYPES, RuleSet, VerbatimToolRule, abiRuleOf, includeRuleOf, permissionsFor, ruleOf, type GrantedPermissions, type RawRuleType,
  type RuleType, type ToolRule,
} from './ToolRules';

const WRITE_ORDER = [
  'abi', 'inc_ie', 'rlimit', 'capability', 'network', 'dbus', 'mount', 'signal', 'ptrace', 'pivot_root', 'unix', 'file', 'change_profile',
] as const satisfies readonly (RuleType | RawRuleType)[];
const UNSORTED: ReadonlySet<string> = new Set(['mount', 'pivot_root', 'unix']);

export class ProfileStorage {
  readonly rules: Readonly<Record<RuleType | 'mount' | 'pivot_root' | 'unix', RuleSet>>;
  filename = '';
  attachment: string | null = null;
  attributes = '';
  flags: string[] = [];
  initialComment = '';
  suggested = true;
  isChildProfile = false;
  external = false;

  constructor(readonly name: string) {
    this.rules = Object.fromEntries([...RULE_TYPES, 'mount', 'pivot_root', 'unix'].map((type) => [type, new RuleSet()])) as unknown as ProfileStorage['rules'];
  }

  copied(): ProfileStorage {
    const copy = new ProfileStorage(this.name);
    Object.assign(copy, { filename: this.filename, attachment: this.attachment, attributes: this.attributes, flags: [...this.flags], initialComment: this.initialComment, isChildProfile: this.isChildProfile, external: this.external });
    for (const [type, set] of Object.entries(this.rules)) copy.rules[type as RuleType].rules = [...set.rules];
    return copy;
  }

  cleanRules(depth: number): string[] {
    return WRITE_ORDER.flatMap((type) => {
      const set = this.rules[type];
      if (!UNSORTED.has(type)) return set.clean(depth);
      const group = (denied: boolean): string[] => {
        const found = set.rules.filter((rule) => rule.deny === denied);
        return found.length === 0 ? [] : [...found.map((rule) => rule.clean(depth)), ''];
      };
      return [...group(true), ...group(false)];
    });
  }
}

export type ProfileFamily = Map<string, ProfileStorage>;

interface Preamble {
  readonly abi: RuleSet;
  readonly alias: RuleSet;
  readonly includes: RuleSet;
  readonly variables: RuleSet;
  readonly profiles: string[];
}

const emptyPreamble = (): Preamble => ({ abi: new RuleSet(), alias: new RuleSet(), includes: new RuleSet(), variables: new RuleSet(), profiles: [] });

const VARIABLE = /^\s*(@\{?\w+\}?)\s*(\+?=)\s*(@*.+?)\s*(#.*)?$/;
const ALIAS = /^\s*alias\s+(.+?)\s+->\s*(.+?)\s*,\s*(#.*)?$/;
const HAT = /^(?:\^|hat\s+)("?[^)]+?"?)(?:\s+(?:flags\s*=\s*)?\(([^)]+)\))?\s*\{\s*(#.*)?$/;
const BLOCK = /^(?:if\s.*\{|\}\s*else.*\{|\$\{?\w*\}?\s*=\s*(?:true|false)\s*,?)\s*(#.*)?$/i;
const COMPLETE = /,\s*(#.*)?$/;
const COMMENTED = /^((?:[^#"]|"[^"]*")*)#.*$/;
const SUGGESTION = '# LOGPROF-SUGGEST:';

const orderedValues = (values: string): string => (values.match(/"[^"]*"|[^"\s]+/g) ?? []).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(' ');
const combinedName = (profile: string, hat: string): string => (profile === hat ? profile : `${profile}^${hat}`);

export class ToolProfiles {
  readonly active = new Map<string, ProfileFamily>();
  readonly original = new Map<string, ProfileFamily>();
  readonly inactive = new Map<string, ProfileFamily>();
  private readonly included = new Map<string, ProfileStorage>();
  private readonly preambles = new Map<string, Preamble>();
  private readonly fileOfName = new Map<string, string>();
  private readonly fileOfAttachment = new Map<string, string>();

  constructor(private readonly files: PolicyFilesystem, readonly directory: string, private readonly requiredHats: readonly (readonly [string, string])[], private readonly warn: (text: string) => void) {}

  private filesIn(directory: string): string[] {
    return [...this.files.list(directory)].filter((name) => ignoredPolicyFile(name) === null).map((name) => `${directory}/${name}`).filter((path) => !this.files.isDirectory(path)).sort();
  }

  readActive(): void {
    this.active.clear();
    this.original.clear();
    for (const path of this.filesIn(this.directory)) this.readFile(path, true);
  }

  readInactive(directory: string): void {
    for (const path of this.filesIn(directory)) this.readFile(path, false);
  }

  private readFile(path: string, active: boolean): void {
    for (const [name, family] of this.parse(this.files.read(path) ?? '', path, false)) {
      if (!active) {
        this.inactive.set(name, family);
        continue;
      }
      const conflicting = this.active.get(name)?.get(name);
      if (conflicting !== undefined) throw new ProfileToolError(`Conflicting profiles for ${name} defined in two files:\n- ${conflicting.filename}\n- ${path}`);
      this.attach(name, family);
      const { attachment } = family.get(name) as ProfileStorage;
      this.register(path, name, attachment ?? (name.startsWith('/') ? name : null));
    }
  }

  attach(name: string, family: ProfileFamily): void {
    this.active.set(name, family);
    this.remember(name);
  }

  remember(name: string): void {
    this.original.set(name, new Map([...(this.active.get(name) ?? [])].map(([hat, storage]) => [hat, storage.copied()])));
  }

  register(path: string, name: string, attachment: string | null): void {
    this.fileOfName.set(name, path);
    if (attachment !== null) this.fileOfAttachment.set(attachment, path);
    const { profiles } = this.preambleOf(path);
    if (!profiles.includes(name)) profiles.push(name);
  }

  preambleOf(path: string): Preamble {
    const known = this.preambles.get(path) ?? emptyPreamble();
    this.preambles.set(path, known);
    return known;
  }

  newFilenameFor(name: string): string { return `${this.directory}/${(name.startsWith('/') ? name.slice(1) : `profile_${name}`).replace(/\//g, '.')}`; }

  fileNamed(name: string): string { return this.fileOfName.get(name) ?? this.newFilenameFor(name); }

  knows(name: string): boolean { return this.fileOfName.has(name); }

  attachedFile(program: string): string | null {
    return this.fileOfAttachment.get(program) ?? [...this.fileOfAttachment].find(([attachment]) => Glob.written(attachment).matchesText(program))?.[1] ?? null;
  }

  namesIn(file: string): readonly string[] { return this.preambles.get(file)?.profiles ?? []; }

  attachesTo(name: string, program: string): boolean {
    const attachment = this.active.get(name)?.get(name)?.attachment ?? name;
    return attachment === program || Glob.written(attachment).matchesText(program);
  }

  fileAttachedTo(program: string): string { return this.attachedFile(program) ?? this.newFilenameFor(program); }

  loadAllIncludes(): void {
    const walk = (directory: string): void => {
      for (const path of this.filesIn(directory)) this.loadInclude(path);
      for (const name of [...this.files.list(directory)].sort()) {
        if (this.files.isDirectory(`${directory}/${name}`) && !/^(?:disable|cache|cache\.d|force-complain|lxc|abi|\.git)$/.test(name)) walk(`${directory}/${name}`);
      }
    };
    for (const name of [...this.files.list(this.directory)].sort()) {
      const path = `${this.directory}/${name}`;
      if (this.files.isDirectory(path) && !/^(?:disable|cache|cache\.d|force-complain|lxc|abi|\.git)$/.test(name)) walk(path);
    }
  }

  private loadInclude(path: string): void {
    if (this.included.has(path)) return;
    const text = this.files.read(path);
    if (text === null) throw new ProfileToolError(`Include file ${path} not found`);
    const storage = new ProfileStorage(path);
    storage.filename = path;
    this.included.set(path, storage);
    this.parse(text, path, true);
  }

  includeNamed(relative: string): ProfileStorage | null { return this.included.get(relative.startsWith('/') ? relative : `${this.directory}/${relative}`) ?? null; }

  private pathsOf(rule: ToolRule): string[] {
    if (!(rule instanceof IncludeToolRule)) return [];
    const path = rule.path.startsWith('/') ? rule.path : `${this.directory}/${rule.path}`;
    if (this.files.isDirectory(path)) return this.filesIn(path);
    return this.files.read(path) !== null || !rule.ifExists ? [path] : [];
  }

  directIncludes(storage: ProfileStorage): string[] { return storage.rules.inc_ie.rules.flatMap((rule) => this.pathsOf(rule)); }

  allIncludes(start: RuleSet): string[] {
    const found: string[] = [];
    const waiting = start.rules.flatMap((rule) => this.pathsOf(rule));
    while (waiting.length > 0) {
      const path = waiting.shift() as string;
      if (found.includes(path)) continue;
      found.push(path);
      this.loadInclude(path);
      waiting.push(...this.directIncludes(this.included.get(path) as ProfileStorage));
    }
    return found;
  }

  knowsRule(storage: ProfileStorage, type: RuleType, rule: ToolRule): boolean {
    return storage.rules[type].covers(rule, false) || this.allIncludes(storage.rules.inc_ie).some((path) => this.included.get(path)?.rules[type].covers(rule, false) === true);
  }

  permissionsFor(storage: ProfileStorage, path: Glob): GrantedPermissions & { readonly paths: ReadonlySet<string> } {
    const found = [storage, ...this.allIncludes(storage.rules.inc_ie).map((include) => this.included.get(include) as ProfileStorage)].map(({ rules }) => permissionsFor(rules.file, path));
    return {
      all: new Set(found.flatMap(({ all }) => [...all])), owner: new Set(found.flatMap(({ owner }) => [...owner])), paths: new Set(found.flatMap(({ paths }) => [...paths])),
    };
  }

  includesCovering(storage: ProfileStorage, type: RuleType, rule: ToolRule): string[] {
    const names: string[] = [];
    for (const [path, include] of this.included) {
      const relative = path.replace(`${this.directory}/`, '');
      if (relative.startsWith('local/') || !include.suggested) continue;
      if (storage.rules.inc_ie.covers(new IncludeToolRule('inc_ie', relative, false, !relative.startsWith('/')))) continue;
      if (include.rules[type].covers(rule)) names.push(relative);
    }
    return names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  removeCoveredBy(storage: ProfileStorage, include: string): number {
    const found = this.includeNamed(include);
    return found === null ? 0 : RULE_TYPES.reduce((deleted, type) => deleted + storage.rules[type].removeDuplicates(found.rules[type]), 0);
  }

  variablesFor(name: string): ReadonlyMap<string, readonly string[]> {
    const file = this.fileOfName.get(name);
    const preamble = file === undefined ? undefined : this.preambles.get(file);
    if (file === undefined || preamble === undefined) return new Map();
    const values = new Map<string, string[]>();
    for (const path of [file, ...this.allIncludes(preamble.includes)]) {
      for (const rule of this.preambles.get(path)?.variables.rules ?? []) {
        const [, variable, , listed] = VARIABLE.exec(rule.clean()) as RegExpExecArray;
        const key = variable.replace(/^@\{?|\}$/g, '');
        values.set(key, [...(values.get(key) ?? []), ...(listed.match(/"[^"]*"|[^"\s]+/g) ?? []).map((value) => value.replace(/^"|"$/g, ''))]);
      }
    }
    return values;
  }

  private parse(text: string, file: string, including: boolean): Map<string, ProfileFamily> {
    const parsed = new Map<string, ProfileFamily>();
    let current: ProfileStorage | null = including ? this.included.get(file) as ProfileStorage : null;
    let family: ProfileFamily | null = current === null ? null : new Map([[file, current]]);
    let parent: ProfileStorage | null = null;
    let comment = '';
    let pending = '';
    let blocks = 0;
    let lineNumber = 0;
    const strange = (line: string): never => { throw new ProfileToolError(`Syntax Error: Unknown line found in file ${file} line ${lineNumber}:\n    ${line}`); };
    const opened = (storage: ProfileStorage, attributes: { readonly flags: readonly string[]; readonly attributes: string; readonly attachment: string | null }): void => {
      Object.assign(storage, { filename: file, flags: [...attributes.flags], attributes: attributes.attributes, attachment: attributes.attachment, initialComment: comment });
      comment = '';
      current = storage;
    };
    for (const raw of text.split('\n')) {
      lineNumber += 1;
      let line = raw.trim();
      if (line === '') continue;
      if (pending !== '') line = `${pending} ${line}`;
      pending = '';
      const header = profileHeaderOf(line);
      if (header !== null) {
        if (current === null || family === null) {
          const [name, hat] = header.name.split('//');
          family = parsed.get(name) ?? new Map();
          const storage = new ProfileStorage(hat ?? name);
          if (family.has(storage.name)) throw new ProfileToolError(`Profile ${combinedName(name, storage.name)} defined twice in ${file}, last found in line ${lineNumber}`);
          storage.external = hat !== undefined;
          family.set(storage.name, storage);
          parsed.set(name, family);
          opened(storage, header);
        } else {
          if (parent !== null) {
            throw new ProfileToolError(`${parent.name} profile in ${file} contains syntax errors in line ${lineNumber}: a child profile inside another child profile is not allowed.`);
          }
          if (family.has(header.name)) throw new ProfileToolError(`Profile ${combinedName(current.name, header.name)} defined twice in ${file}, last found in line ${lineNumber}`);
          parent = current;
          const storage = new ProfileStorage(header.name);
          storage.isChildProfile = true;
          family.set(storage.name, storage);
          opened(storage, header);
        }
        continue;
      }
      if (/^\}\s*(#.*)?$/.test(line)) {
        if (blocks > 0) blocks -= 1;
        else if (current === null) throw new ProfileToolError(`Syntax Error: Unexpected End of Profile reached in file: ${file} line: ${lineNumber}`);
        else {
          current = parent;
          if (parent === null) family = null;
          parent = null;
          comment = '';
        }
        continue;
      }
      const hat = HAT.exec(line);
      if (hat !== null && current !== null && family !== null) {
        parent = current;
        const storage = new ProfileStorage(hat[1].replace(/^"|"$/g, ''));
        family.set(storage.name, storage);
        opened(storage, { flags: (hat[2] ?? '').split(/[\s,]+/).filter((flag) => flag !== ''), attributes: '', attachment: null });
        continue;
      }
      if (BLOCK.test(line)) {
        if (/^if\s/.test(line)) blocks += 1;
        continue;
      }
      if (line.startsWith('#') && includeRuleOf(line) === null) {
        if (current === null && !line.startsWith('# Last Modified:')) comment += `${line}\n`;
        if (current !== null && line.startsWith(SUGGESTION)) current.suggested = line.slice(SUGGESTION.length).trim() !== 'no';
        continue;
      }
      const preamble = this.preambleOf(file);
      const abi = abiRuleOf(line);
      if (abi !== null) {
        (current === null ? preamble.abi : current.rules.abi).add(abi);
        continue;
      }
      const include = includeRuleOf(line);
      if (include !== null) {
        (current === null ? preamble.includes : current.rules.inc_ie).add(include);
        for (const path of this.pathsOf(include)) {
          if (path === file) this.warn(`WARNING: endless loop detected: file ${path} includes itsself`);
          else this.loadInclude(path);
        }
        continue;
      }
      if ((including || family === null) && VARIABLE.test(line)) {
        const [, name, operator, values] = VARIABLE.exec(line) as RegExpExecArray;
        preamble.variables.add(new VerbatimToolRule('variable', `${name} ${operator} ${orderedValues(values)}`));
        continue;
      }
      const alias = ALIAS.exec(line);
      if (alias !== null) {
        preamble.alias.add(new VerbatimToolRule('alias', `alias ${alias[1]} -> ${alias[2]}`));
        continue;
      }
      if (!COMPLETE.test(line)) {
        pending = COMMENTED.exec(line)?.[1].trim() ?? line;
        continue;
      }
      if (current === null) strange(line);
      try {
        const rule = ruleOf(line);
        (current as ProfileStorage).rules[rule.type as RuleType].add(rule);
      } catch (error) {
        if (!(error instanceof PolicySyntaxError)) throw error;
        strange(line);
      }
    }
    if (pending !== '') strange(pending);
    if (!including) {
      for (const [name, members] of parsed) {
        for (const required of this.hatsRequiredBy(name)) if (!members.has(required)) members.set(required, new ProfileStorage(required));
      }
      if (family !== null) throw new ProfileToolError(`Syntax Error: Missing '}' or ','. Reached end of file ${file} while inside profile ${(parent ?? current as unknown as ProfileStorage).name}`);
    }
    return parsed;
  }

  hatsRequiredBy(program: string): string[] {
    return this.requiredHats.filter(([pattern]) => new RegExp(pattern).test(program)).flatMap(([, hats]) => hats.split(/\s+/));
  }

  serialized(name: string, family: ProfileFamily, file: string): string {
    const { abi, alias, includes, variables, profiles } = this.preambleOf(file);
    const lines = [abi, alias, includes, variables].flatMap((set) => set.cleanInOrder(0));
    for (const member of [...profiles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      const shown = member === name ? family : this.original.get(member) ?? new Map<string, ProfileStorage>();
      const main = shown.get(member);
      if (main === undefined) continue;
      if (main.initialComment !== '') lines.push(`${main.initialComment}\n`);
      lines.push(...this.writtenFamily(shown, member));
    }
    return `${lines.join('\n')}\n`;
  }

  private writtenFamily(family: ProfileFamily, name: string): string[] {
    const main = family.get(name) as ProfileStorage;
    const others = [...family.values()].filter((storage) => storage !== main).sort((a, b) => (a.name < b.name ? -1 : 1));
    const embedded = others.filter(({ external }) => !external).flatMap((storage) => [
      '', withProfileHeader(storage, storage.isChildProfile ? 'child' : 'hat', '  '), ...storage.cleanRules(2), '  }',
    ]);
    const external = others.filter((storage) => storage.external).flatMap((storage) => [
      '', withProfileHeader({ ...storage, name: `${name}//${storage.name}` }, 'profile', ''), ...storage.cleanRules(1), '}',
    ]);
    return [withProfileHeader(main, 'profile', ''), ...main.cleanRules(1), ...embedded, '}', ...external];
  }

  removePreambleDuplicates(file: string): number {
    const { abi, alias, includes, variables } = this.preambleOf(file);
    return [abi, alias, includes, variables].reduce((deleted, set) => deleted + set.removeDuplicates(null), 0);
  }
}

export { combinedName };
