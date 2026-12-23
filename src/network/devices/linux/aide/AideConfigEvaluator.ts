import type { INode } from '../VirtualFileSystem';
import {
  EXT4_APPEND_FL, EXT4_COMPR_FL, EXT4_COMPRBLK_FL, EXT4_DIRSYNC_FL, EXT4_DIRTY_FL, EXT4_ENCRYPT_FL, EXT4_EXTENTS_FL, EXT4_HUGE_FILE_FL,
  EXT4_IMMUTABLE_FL, EXT4_INDEX_FL, EXT4_INLINE_DATA_FL, EXT4_JOURNAL_DATA_FL, EXT4_NOATIME_FL, EXT4_NOCOMPR_FL, EXT4_NODUMP_FL,
  EXT4_NOTAIL_FL, EXT4_SECRM_FL, EXT4_SYNC_FL, EXT4_TOPDIR_FL, EXT4_UNRM_FL, FS_NOCOW_FL,
} from '../fs/Ext4InodeFlags';
import { PcreCompileError, PcrePattern } from '../regex/PcrePattern';
import {
  AVAILABLE_HASHES, describeAttributes, describeRestriction, EVERY_HASH, isKindLetter, RULE_PREFIX, without, type AttributeSet,
} from './AideAttributes';
import {
  parseAideConfiguration, type AttributeTerm, type Condition, type ConfigOption, type Statement, type TextPart,
} from './AideConfigParser';
import type { AideHost } from './AideHost';
import { AIDE_EXIT, AideExit, atPlace, isLogLevel, type AideLog, type ConfigPlace } from './AideLog';
import type { RuleTree } from './AideRuleTree';
import { literalDirectory } from './AideRuleTree';
import { REPORT_LEVELS, type AideSettings, type DatabaseRole, type ReportLevel, type ReportOptions } from './AideSettings';
import { parseAideUrl, sameUrl, type AideUrl, type UrlType } from './AideUrl';

export const REPORTED_INODE_FLAGS: ReadonlyArray<readonly [number, string]> = [
  [EXT4_SECRM_FL, 's'], [EXT4_UNRM_FL, 'u'], [EXT4_SYNC_FL, 'S'], [EXT4_DIRSYNC_FL, 'D'], [EXT4_IMMUTABLE_FL, 'i'], [EXT4_APPEND_FL, 'a'],
  [EXT4_NODUMP_FL, 'd'], [EXT4_NOATIME_FL, 'A'], [EXT4_COMPR_FL, 'c'], [EXT4_COMPRBLK_FL, 'B'], [EXT4_DIRTY_FL, 'Z'], [EXT4_NOCOMPR_FL, 'X'],
  [EXT4_ENCRYPT_FL, 'E'], [EXT4_JOURNAL_DATA_FL, 'j'], [EXT4_INDEX_FL, 'I'], [EXT4_NOTAIL_FL, 't'], [EXT4_TOPDIR_FL, 'T'],
  [EXT4_EXTENTS_FL, 'e'], [EXT4_HUGE_FILE_FL, 'h'], [FS_NOCOW_FL, 'C'], [EXT4_INLINE_DATA_FL, 'N'],
];

const ownerExecutes = (inode: INode): boolean => (inode.permissions & 0o100) !== 0;

const MAXIMUM_INCLUDE_DEPTH = 16;
const REFUSED_DATABASE_URLS: Readonly<Record<DatabaseRole, readonly UrlType[]>> = {
  database_in: ['stdout', 'stderr', 'syslog'], database_new: ['stdout', 'stderr', 'syslog'], database_out: ['stdin', 'stderr', 'syslog'],
};

type BooleanReportOption = 'report_base16' | 'report_detailed_init' | 'report_grouped' | 'report_quiet' | 'report_append' | 'report_summarize_changes';

const BOOLEAN_REPORT_OPTIONS: Readonly<Record<BooleanReportOption, keyof ReportOptions & ('base16' | 'detailedInit' | 'grouped' | 'quiet' | 'append' | 'summarizeChanges')>> = {
  report_base16: 'base16', report_detailed_init: 'detailedInit', report_grouped: 'grouped', report_quiet: 'quiet',
  report_append: 'append', report_summarize_changes: 'summarizeChanges',
};

const ATTRIBUTE_REPORT_OPTIONS = {
  report_ignore_added_attrs: 'ignoredAdded', report_ignore_removed_attrs: 'ignoredRemoved',
  report_ignore_changed_attrs: 'ignoredChanged', report_force_attrs: 'forced',
} as const;

export class AideConfigEvaluator {
  private levelSetInConfiguration = false;

  constructor(
    private readonly settings: AideSettings, private readonly tree: RuleTree, private readonly host: AideHost,
    private readonly log: AideLog, private readonly dryRun: boolean,
  ) {}

  evaluateText(name: string, text: string, depth = 0): void {
    this.evaluate(parseAideConfiguration(name, text, this.log), depth);
  }

  evaluateFile(name: string, depth = 0): void {
    if (name === '-') {
      this.evaluateText('(stdin)', this.host.input, depth);
      return;
    }
    const path = this.host.vfs.normalizePath(this.expandHome(name), this.host.cwd);
    const refusal = this.host.readRefusal(path);
    if (refusal !== null) this.log.fail(`cannot open config file '${name}': ${refusal}`, AIDE_EXIT.inputOutput);
    this.evaluateText(name, this.host.vfs.readFile(path) ?? '', depth);
  }

  expandHome(path: string): string {
    if (path.startsWith('\\~')) return path.slice(1);
    return path.startsWith('~') && this.host.home !== null ? this.host.home + path.slice(1) : path;
  }

  setDatabase(role: DatabaseRole, text: string, place: ConfigPlace): void {
    const known = this.settings.databases[role];
    if (known !== undefined) {
      this.log.message('notice', atPlace(place, `'${role}' option already set to '${known.url.type}:${known.url.value}' (ignore new value '${text}')`));
      return;
    }
    const url = this.parseUrl(text, place);
    if (REFUSED_DATABASE_URLS[role].includes(url.type)) this.log.failAt(place, `'${role}': unsupported URL-type: '${url.type}'`);
    this.settings.databases[role] = { url, place };
    this.log.message('config', atPlace(place, `set '${role}' option to '${url.type}:${url.value}'`));
  }

  addReport(text: string, place: ConfigPlace): void {
    const url = this.parseUrl(text, place);
    if (url.type === 'stdin') this.log.failAt(place, `unsupported report URL-type: '${url.type}'`);
    if (this.settings.reports.some((report) => sameUrl(report.url, url))) {
      this.log.message('warning', atPlace(place, `report_url '${url.value}' already defined (ignoring)`));
      return;
    }
    const target = { ...this.settings.report, url, place };
    const rank = REPORT_LEVELS.indexOf(target.level);
    const following = this.settings.reports.findIndex((report) => REPORT_LEVELS.indexOf(report.level) <= rank);
    this.settings.reports.splice(following < 0 ? this.settings.reports.length : following, 0, target);
    this.log.message('config', atPlace(place, `set 'report_url' to '${url.type}:${url.value}'`));
  }

  setRootPrefix(text: string, place: ConfigPlace): void {
    if (this.settings.rootPrefix !== null) {
      this.log.message('notice', atPlace(place, `'root_prefix' option already set to '${this.settings.rootPrefix}' (ignore new value '${text}')`));
      return;
    }
    this.settings.rootPrefix = text.replace(/\/$/, '');
    if (text.endsWith('/')) this.log.message('notice', `${place.file}:${place.number}: removed trailing '/' from root prefix`);
    this.log.message('config', atPlace(place, `set 'root_prefix' option to '${this.settings.rootPrefix}'`));
  }

  private parseUrl(text: string, place: ConfigPlace): AideUrl {
    const url = parseAideUrl(text, this.host.hostname, place, this.log);
    if (url === null) throw new AideExit(AIDE_EXIT.invalidConfiguration);
    return url.type === 'file' ? { ...url, value: this.expandHome(url.value) } : url;
  }

  private evaluate(statements: readonly Statement[], depth: number): void {
    for (const statement of statements) this.evaluateStatement(statement, depth);
  }

  private evaluateStatement(statement: Statement, depth: number): void {
    const { place } = statement;
    switch (statement.kind) {
      case 'option':
        if (statement.attributes !== null) this.setAttributeOption(statement.option, this.attributesOf(statement.attributes, place), place);
        else this.setTextOption(statement.option, this.textOf(statement.text ?? [], place), place);
        return;
      case 'include': return this.include(statement, depth + 1);
      case 'setenv': return this.setIncludeEnvironment(statement.variable, this.textOf(statement.value, place), place);
      case 'if': {
        this.evaluate(this.holds(statement.condition) ? statement.then : statement.otherwise, depth);
        this.log.message('config', atPlace(place, 'endif'));
        return;
      }
      case 'define': return this.define(statement.name, statement.value === null ? null : this.textOf(statement.value, place), place);
      case 'undefine': return this.undefine(statement.name, place);
      case 'group': return this.defineGroup(statement.name, this.attributesOf(statement.attributes, place), place);
      case 'rule': return this.addRule(statement, place);
    }
  }

  private textOf(parts: readonly TextPart[], place: ConfigPlace): string {
    return parts.map((part) => (part.kind === 'text' ? part.value : this.variable(part.value, place))).join('');
  }

  private variable(name: string, place: ConfigPlace): string {
    const defined = this.settings.definitions.has(name) ? this.settings.definitions.get(name) ?? '' : name === 'HOSTNAME' ? this.host.hostname : null;
    this.log.message('config', atPlace(place, defined === null
      ? `variable substitution: variable '${name}' not defined (use empty string)`
      : `variable substitution: replace '@@{${name}}' with '${defined}'`));
    return defined ?? '';
  }

  private attributesOf(terms: readonly AttributeTerm[], place: ConfigPlace): AttributeSet {
    let set: AttributeSet = 0n;
    for (const { operator, group } of terms) {
      const value = this.settings.groups.get(group);
      if (value === undefined) this.log.failAt(place, `group '${group}' is not defined`);
      if (operator === '-') set = without(set, value);
      else set = operator === '+' ? set | value : value;
    }
    return set;
  }

  private holds(condition: Condition): boolean {
    const subject = this.textOf(condition.subject, condition.place);
    const result = (condition.test === 'defined' ? this.settings.definitions.has(subject) : subject === this.host.hostname) !== condition.negated;
    this.log.message('config', atPlace(condition.place, `if condition results to '${result}'`));
    return result;
  }

  private define(name: string, value: string | null, place: ConfigPlace): void {
    const { definitions } = this.settings;
    if (definitions.has(name)) {
      this.log.message('notice', atPlace(place, `redefine '${name}' with value '${value ?? '(null)'}' (previous value: '${definitions.get(name) ?? '(null)'}')`));
    } else {
      this.log.message('config', atPlace(place, `define '${name}' with value '${value ?? '(null)'}'`));
    }
    definitions.set(name, value);
  }

  private undefine(name: string, place: ConfigPlace): void {
    const { definitions } = this.settings;
    if (definitions.has(name)) this.log.message('config', atPlace(place, `undefine '${name}' (value: '${definitions.get(name) ?? '(null)'}')`));
    else this.log.message('notice', atPlace(place, `variable '${name}' to be undefined not found`));
    definitions.delete(name);
  }

  private defineGroup(name: string, value: AttributeSet, place: ConfigPlace): void {
    const previous = this.settings.groups.get(name) ?? 0n;
    this.settings.groups.set(name, value);
    if (previous !== 0n) {
      this.log.message('notice', atPlace(place, `redefine group '${name}' with value '${describeAttributes(value)}' (previous value: '${describeAttributes(previous)}')`));
    } else {
      this.log.message('config', atPlace(place, `define group '${name}' with value '${describeAttributes(value)}'`));
    }
  }

  private setIncludeEnvironment(variable: string, value: string, place: ConfigPlace): void {
    const { includeEnvironment } = this.settings;
    const previous = includeEnvironment.get(variable);
    includeEnvironment.set(variable, value);
    if (previous === undefined) this.log.message('config', atPlace(place, `add '${variable}' with value '${value}' to @@x_include environment`));
    else this.log.message('notice', atPlace(place, `overwrite '${variable}' variable with value '${value}' in @@x_include environment (previous value: '${previous}')`));
  }

  private supported(attributes: AttributeSet, place: ConfigPlace): AttributeSet {
    const unsupported = attributes & without(EVERY_HASH, AVAILABLE_HASHES);
    if (unsupported === 0n) return attributes;
    this.log.message('warning', atPlace(place, `ignoring unsupported hash algorithm(s): ${describeAttributes(unsupported)}`));
    return without(attributes, unsupported);
  }

  private addRule(statement: Extract<Statement, { kind: 'rule' }>, place: ConfigPlace): void {
    const source = this.textOf(statement.path, place);
    const kinds = new Set<string>();
    for (const kind of statement.kinds) {
      if (!isKindLetter(kind)) this.log.failAt(place, `invalid restriction '${kind}'`);
      kinds.add(kind);
    }
    const refuse = (offset: number, message: string): never =>
      this.log.fail(`${place.file}:${place.number}:${offset}: error in rule '${source}': ${message} (line: '${place.text ?? ''}')`, AIDE_EXIT.invalidConfiguration);
    let pattern: PcrePattern;
    try {
      pattern = new PcrePattern(source);
    } catch (error) {
      if (error instanceof PcreCompileError) return refuse(error.offset, error.message);
      throw error;
    }
    const doubled = literalDirectory(source).indexOf('//');
    if (doubled >= 0) refuse(doubled + 1, 'invalid double slash');
    const attributes = this.supported(this.attributesOf(statement.attributes, place), place);
    this.settings.storedAttributes |= attributes;
    const node = this.tree.add({ type: statement.type, pattern, kinds, attributes, place });
    this.log.message('config', atPlace(place, `add ${statement.type} rule '${RULE_PREFIX[statement.type]}${source} ${describeRestriction(kinds)} ${describeAttributes(attributes)}' to node '${node.path}'`));
  }

  private setAttributeOption(option: ConfigOption, attributes: AttributeSet, place: ConfigPlace): void {
    if (option === 'database_attrs') {
      const invalid = without(attributes, EVERY_HASH);
      if (invalid !== 0n) this.log.failAt(place, `invalid attribute(s): ${describeAttributes(invalid)}`);
      this.settings.databaseHashes = this.supported(attributes, place);
      this.log.message('config', atPlace(place, `set 'database_attrs' option to: ${describeAttributes(this.settings.databaseHashes)}`));
      return;
    }
    this.settings.report[ATTRIBUTE_REPORT_OPTIONS[option as keyof typeof ATTRIBUTE_REPORT_OPTIONS]] = attributes;
    this.log.message('config', atPlace(place, `set '${option}' to '${describeAttributes(attributes)}'`));
  }

  private booleanOf(text: string, place: ConfigPlace): boolean {
    if (text === 'true' || text === 'yes') return true;
    if (text === 'false' || text === 'no') return false;
    return this.log.failAt(place, `unrecognized bool value: '${text}' (expecting 'true', 'yes','false' or 'no')`);
  }

  private setTextOption(option: ConfigOption, text: string, place: ConfigPlace): void {
    const { settings } = this;
    const announced = (name: string, value: boolean): boolean => {
      this.log.message('config', atPlace(place, `set '${name}' to '${value}'`));
      return value;
    };
    switch (option) {
      case 'database_in': case 'database_out': case 'database_new': return this.setDatabase(option, text, place);
      case 'report_url': return this.addReport(text, place);
      case 'root_prefix': return this.setRootPrefix(text, place);
      case 'gzip_dbout': settings.gzipDatabase = this.booleanOf(text, place); return;
      case 'acl_no_symlink_follow': settings.keepsSymlinkAcl = this.booleanOf(text, place); return;
      case 'database_add_metadata': settings.databaseMetadata = announced(option, this.booleanOf(text, place)); return;
      case 'warn_dead_symlinks': settings.warnsDeadSymlinks = announced(option, this.booleanOf(text, place)); return;
      case 'report_ignore_e2fsattrs': return this.setIgnoredFlags(text, place);
      case 'report_level': return this.setReportLevel(text, place);
      case 'log_level': return this.setLogLevel(text, place);
      case 'config_version':
        settings.version = text;
        this.log.message('config', atPlace(place, `set 'config_version' option to '${text}'`));
        return;
      case 'verbose':
        return this.log.failAt(place, "'verbose' option is no longer supported, use 'log_level' and 'report_level' options instead (see man aide.conf for details)");
      default:
        settings.report[BOOLEAN_REPORT_OPTIONS[option as BooleanReportOption]] = announced(option, this.booleanOf(text, place));
    }
  }

  private setIgnoredFlags(text: string, place: ConfigPlace): void {
    let flags = 0;
    for (const letter of text) {
      const known = REPORTED_INODE_FLAGS.find(([, name]) => name === letter);
      if (known !== undefined) flags |= known[0];
      else if (letter !== '0') this.log.message('notice', atPlace(place, `ignore invalid ext2 file attribute: '${letter}'`));
    }
    this.settings.report.ignoredFlags = flags;
  }

  private setReportLevel(text: string, place: ConfigPlace): void {
    const rank = (REPORT_LEVELS as readonly string[]).indexOf(text);
    if (rank < 0) this.log.failAt(place, `invalid report level: '${text}'`);
    this.settings.report.level = text as ReportLevel;
    this.log.message('config', atPlace(place, `set 'report_level' option to '${text}' (raw: ${rank + 1})`));
  }

  private setLogLevel(text: string, place: ConfigPlace): void {
    if (!isLogLevel(text)) return this.log.failAt(place, `invalid log level: '${text}'`);
    if (!this.log.isLevelUnset && !(this.dryRun && !this.levelSetInConfiguration)) {
      this.log.message('notice', atPlace(place, `'log_level' option already set (ignore new value '${text}')`));
      return;
    }
    if (this.dryRun) this.levelSetInConfiguration = true;
    else this.log.setLevel(text);
    this.log.message('config', atPlace(place, `set 'log_level' option to '${text}'`));
  }

  private include(statement: Extract<Statement, { kind: 'include' }>, depth: number): void {
    const { place, execute } = statement;
    if (depth >= MAXIMUM_INCLUDE_DEPTH) this.log.failAt(place, 'include files are nested too deeply');
    const path = this.textOf(statement.path, place);
    if (statement.regex !== null) {
      this.includeDirectory(path, this.textOf(statement.regex, place), execute, depth, place);
      return;
    }
    const inode = this.host.vfs.lstat(path);
    if (inode === null) return this.log.failAt(place, `'@@include': lstat for '${path}' failed: ${this.host.vfs.absenceOf(path)}`);
    if (inode.type !== 'file') this.log.failAt(place, `'@@include': '${path}' is not a regular file`);
    this.log.message('config', atPlace(place, `include file '${path}' (depth: ${depth})`));
    if (execute && ownerExecutes(inode)) this.includeOutput(path, depth);
    else this.evaluateFile(path, depth);
  }

  private includeDirectory(directory: string, regex: string, execute: boolean, depth: number, place: ConfigPlace): void {
    const directive = execute ? '@@x_include' : '@@include';
    const { vfs } = this.host;
    this.log.message('config', atPlace(place, `include directory '${directory}' (regex: '${regex}', depth: ${depth})`));
    let pattern: PcrePattern;
    try {
      pattern = new PcrePattern(regex);
    } catch (error) {
      if (!(error instanceof PcreCompileError)) throw error;
      return this.log.failAt(place, `'${directive}': error in regular expression '${regex}' at ${error.offset}: ${error.message}`);
    }
    if (execute) this.requireOwnership(directory, place);
    const entries = this.host.readRefusal(directory) === null ? vfs.listDirectory(directory) : null;
    if (entries === null) {
      return this.log.failAt(place, `'${directive}': failed to open directory '${directory}': ${this.host.readRefusal(directory) ?? 'Not a directory'}`);
    }
    for (const name of entries.map((entry) => entry.name).sort()) {
      const path = `${directory}/${name}`;
      const inode = vfs.resolveInode(path);
      if (inode === null) return this.log.failAt(place, `'${directive}': stat for '${path}' failed: ${vfs.absenceOf(path)}`);
      if (inode.type !== 'file' || !pattern.matchesSomewhere(name)) continue;
      const executes = execute && ownerExecutes(inode);
      if (executes) this.requireOwnership(path, place);
      this.log.message('config', `${directory}: ${executes ? 'execute' : 'include'} '${name}'`);
      if (executes) this.includeOutput(path, depth);
      else this.evaluateFile(path, depth);
    }
  }

  private requireOwnership(path: string, place: ConfigPlace): void {
    const inode = this.host.vfs.resolveInode(path);
    if (inode === null) return this.log.failAt(place, `'@@x_include': stat for '${path}' failed: ${this.host.vfs.absenceOf(path)}`);
    if (inode.uid !== this.host.uid || (inode.permissions & 0o022) !== 0) {
      this.log.failAt(place, `'@@x_include': bad ownership or modes for '${path}' (please ensure it is neither group- nor world-writable and owned by the current user)`);
    }
  }

  private includeOutput(path: string, depth: number): void {
    const ran = this.host.runProgram(path, Object.fromEntries(this.settings.includeEnvironment));
    if (ran.stderr !== '' || ran.exitCode !== 0) {
      for (const line of ran.stderr.split('\n').filter((text, index, all) => index < all.length - 1 || text !== '')) {
        this.log.message('error', `${path}: stderr> ${line}`);
      }
      this.log.fail(`${path}: execution failed (exit status: ${ran.exitCode})`, AIDE_EXIT.execution);
    }
    if (ran.stdout !== '') this.evaluateText(`${path} (stdout)`, ran.stdout, depth);
  }
}
