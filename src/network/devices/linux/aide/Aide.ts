import { bytesToFileText, bytesToUtf8, fileTextToBytes, utf8ToBytes } from '@/crypto/encoding';
import { SYSLOG_FACILITY, type SyslogFacilityName } from '@/network/syslog/types';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { PcreCompileError, PcrePattern } from '../regex/PcrePattern';
import { formatLocalTime } from '../system/SystemInfo';
import {
  ATTRIBUTES, attributeBit, AVAILABLE_HASHES, describeAttributes, describeRestriction, HASHES, includesAny, isKindLetter, kindOfMode, RULE_PREFIX,
} from './AideAttributes';
import { AideComparison } from './AideComparison';
import { AideConfigEvaluator } from './AideConfigEvaluator';
import { AIDE_VERSION, decodeDatabase, encodeDatabase, packDatabase, unpackDatabase } from './AideDatabase';
import { AideDiskScanner } from './AideDiskScanner';
import { computeHashes, type AideEntry } from './AideEntry';
import type { AideHost } from './AideHost';
import { AIDE_EXIT, AideExit, AideLog, atPlace, isLogLevel, type ConfigPlace } from './AideLog';
import { AideReport, type DatabaseDigest } from './AideReport';
import { RuleTree, type Verdict } from './AideRuleTree';
import { AideSettings, type DatabaseRole, type DatabaseTarget, type ReportTarget } from './AideSettings';
import { sameUrl } from './AideUrl';

const CREATION_UMASK = 0o177;
const DEFAULT_FACILITY: SyslogFacilityName = 'local0';
const PATH_OUTSIDE_LIMIT = 2;

const USAGE = `Aide ${AIDE_VERSION} 

Usage: aide [options] command

Commands:
  -i, --init\t\tInitialize the database
  -n, --dry-init\tTraverse the file system and match each file against rule tree
  -C, --check\t\tCheck the database
  -u, --update\t\tCheck and update the database non-interactively
  -E, --compare\t\tCompare two databases

Miscellaneous:
  -D,\t\t\t--config-check\t\t\tTest the configuration file
  -p file_type:path\t--path-check=file_type:path\tMatch file type and path against rule tree
  -v,\t\t\t--version\t\t\tShow version of AIDE and compilation options
  -h,\t\t\t--help\t\t\t\tShow this help message

Options:
  -c [cfgfile]\t--config=[cfgfile]\tGet config options from [cfgfile]
  -l [REGEX]\t--limit=[REGEX]\t\tLimit command to entries matching [REGEX]
  -B "OPTION"\t--before="OPTION"\tBefore configuration file is read define OPTION
  -A "OPTION"\t--after="OPTION"\tAfter configuration file is read define OPTION
  -L [level]\t--log-level=[level]\tSet log message level to [level]

`;

const COMPILE_OPTIONS = [
  'WITH_MMAP', 'WITH_PCRE', 'WITH_POSIX_ACL', 'WITH_SELINUX', 'WITH_XATTR', 'WITH_CAPABILITIES', 'WITH_E2FSATTRS', 'WITH_ZLIB', 'WITH_MHASH', 'WITH_AUDIT',
];

const long = (name: string, letter: string, takesArgument = false, optionalArgument = false): LongOption => ({ name, letter, takesArgument, optionalArgument });

const LONG_OPTIONS: readonly LongOption[] = [
  long('help', 'h'), long('verbose', 'V', false, true), long('version', 'v'), long('config', 'c', true), long('before', 'B', true),
  long('after', 'A', true), long('report', 'r'), long('init', 'i'), long('dry-init', 'n'), long('check', 'C'), long('update', 'u'),
  long('config-check', 'D'), long('path-check', 'p', true), long('limit', 'l', true), long('log-level', 'L', true), long('compare', 'E'),
];

interface Action {
  readonly initializes: boolean;
  readonly compares: boolean;
  readonly comparesDatabases: boolean;
  readonly dryRun: boolean;
}

const action = (chosen: Partial<Action>): Action => ({ initializes: false, compares: false, comparesDatabases: false, dryRun: false, ...chosen });

const ACTIONS: Readonly<Record<string, readonly [string, Action, string]>> = {
  i: ['--init', action({ initializes: true }), 'database init'],
  n: ['--dry-init', action({ initializes: true, dryRun: true }), 'dry init'],
  C: ['--check', action({ compares: true }), 'database check'],
  u: ['--update', action({ initializes: true, compares: true }), 'database update'],
  E: ['--compare', action({ comparesDatabases: true }), 'database compare'],
  D: ['--config-check', action({ dryRun: true }), 'config check'],
};

const DEFAULT_PLACE: ConfigPlace = { file: '(default)', number: 1, text: null };

export interface AideOutput {
  readonly chunks: ReadonlyArray<{ readonly fd: 1 | 2; readonly text: string }>;
  readonly exitCode: number;
}

class AideRun {
  readonly chunks: Array<{ fd: 1 | 2; text: string }> = [];
  private readonly log = new AideLog((text) => this.write(2, text));
  private readonly settings = new AideSettings();
  private readonly tree = new RuleTree(this.log);
  private readonly startedAtMs: number;
  private configFile: string | null = null;
  private before = '';
  private after = '';
  private action: Action | null = null;
  private checkedPath: { readonly kind: string; readonly path: string } | null = null;

  constructor(private readonly host: AideHost) {
    this.startedAtMs = host.nowMs();
  }

  private write(fd: 1 | 2, text: string): void {
    this.chunks.push({ fd, text });
  }

  run(args: readonly string[]): never {
    this.readParameters(args);
    const chosen = this.action ?? action({ compares: true });
    this.configure(chosen);
    if (this.checkedPath !== null) this.checkPath(this.checkedPath.path, this.checkedPath.kind);
    this.requireDatabases(chosen);
    const scanner = new AideDiskScanner(this.settings, this.tree, this.host, this.log, (path, kind) => this.judge(path, kind, chosen.dryRun));
    if (chosen.dryRun) {
      if (chosen.initializes) scanner.scan(true);
      throw new AideExit(0);
    }
    return this.process(chosen, scanner);
  }

  private invalidArgument(option: string, message: string): never {
    this.write(2, `aide: (${option}): ${message}\n`);
    throw new AideExit(AIDE_EXIT.invalidArgument);
  }

  private choose(option: string, chosen: Action): void {
    if (this.action !== null) this.invalidArgument(option, 'cannot have multiple commands on a single commandline');
    this.action = chosen;
  }

  private readParameters(args: readonly string[]): void {
    const operands: string[] = [];
    for (const item of shortOptions(args, 'hL:V::vc:l:p:B:A:riCuDEn', LONG_OPTIONS)) {
      if (item.kind === 'operand') operands.push(item.value);
      else if (item.kind === 'option') this.readOption(item.letter, item.argument ?? '');
      else {
        this.write(2, `${getoptDiagnostic('aide', item)}\n`);
        throw new AideExit(AIDE_EXIT.invalidArgument);
      }
    }
    if (operands.length === 0) return;
    this.write(2, `aide: extra parameter: '${operands[0]}'\n`);
    throw new AideExit(AIDE_EXIT.invalidArgument);
  }

  private readOption(letter: string, argument: string): void {
    switch (letter) {
      case 'h':
        this.write(1, USAGE);
        throw new AideExit(0);
      case 'v': return this.printVersion();
      case 'V': return this.invalidArgument('--verbose', "option no longer supported, use 'log_level' and 'report_level' options instead (see man aide.conf for details)");
      case 'r': return this.invalidArgument('--report', "option no longer supported, use 'report_url' config option instead (see man aide.conf for detail)");
      case 'c':
        this.configFile = argument;
        this.log.message('info', `(--config): set config file to '${argument}'`);
        return;
      case 'B':
        this.before += `${argument}\n`;
        this.log.message('info', `(--before): append '${argument}' to before config`);
        return;
      case 'A':
        this.after += `${argument}\n`;
        this.log.message('info', `(--after): append '${argument}' to after config`);
        return;
      case 'l': return this.setLimit(argument);
      case 'L':
        if (!isLogLevel(argument)) this.invalidArgument('--log-level', `invalid log level '${argument}' (see man aide.conf for details)`);
        this.log.setLevel(argument);
        this.log.message('info', `(--log-level): set log level to '${argument}'`);
        return;
      case 'p': return this.setCheckedPath(argument);
      default: {
        const [option, chosen, description] = ACTIONS[letter];
        this.choose(option, chosen);
        this.log.message('info', `(${option}): ${description} command`);
      }
    }
  }

  private setLimit(regex: string): void {
    try {
      this.settings.limit = new PcrePattern(regex);
    } catch (error) {
      if (!(error instanceof PcreCompileError)) throw error;
      this.invalidArgument('--limit', `error in regular expression '${regex}' at ${error.offset}: ${error.message}`);
    }
    this.log.message('info', `(--limit): set limit to '${regex}'`);
  }

  private setCheckedPath(argument: string): void {
    const option = '--path-check';
    this.choose(option, action({ dryRun: true }));
    this.log.message('info', '(--path-check): path check command');
    if (argument.length < 3 || argument[1] !== ':') this.invalidArgument(option, 'missing file type or path (see man aide for details)');
    const kind = argument[0];
    const path = argument.slice(2);
    if (!isKindLetter(kind)) this.invalidArgument(option, `invalid file type '${kind}' (see man aide for details)`);
    if (!path.startsWith('/')) this.invalidArgument(option, `'${path}' needs to be an absolute path`);
    this.checkedPath = { kind, path };
    this.log.message('info', `(--path-check): set path to '${path}' (filetype: ${kind})`);
  }

  private printVersion(): never {
    const available = HASHES.map(({ key }) => `${ATTRIBUTES.find((entry) => entry.key === key)?.configName}: ${includesAny(AVAILABLE_HASHES, attributeBit(key)) ? 'yes' : 'no'}`);
    const groups = ['R', 'L', '>', 'H', 'X'].map((name) => `${name}: ${describeAttributes(this.settings.groups.get(name) ?? 0n)}`);
    this.write(1, [
      `Aide ${AIDE_VERSION}`, '', 'Compiled with the following options:', '', ...COMPILE_OPTIONS, '',
      'Default config values:', `config file: ${this.configFile ?? '<none>'}`, 'database_in: <none>', 'database_out: <none>', '',
      'Available hashsum groups:', ...available, '', 'Default compound groups:', ...groups, '',
    ].join('\n'));
    throw new AideExit(0);
  }

  private configure(chosen: Action): void {
    const { settings } = this;
    this.log.message('info', 'parse configuration');
    if (this.before === '' && this.after === '' && (this.configFile ?? '') === '') {
      this.log.fail("missing configuration (use '--config' '--before' or '--after' command line parameter)", AIDE_EXIT.invalidConfiguration);
    }
    const evaluator = new AideConfigEvaluator(settings, this.tree, this.host, this.log, chosen.dryRun);
    if (this.before !== '') evaluator.evaluateText('(--before)', this.before);
    if (this.configFile !== null) evaluator.evaluateFile(this.configFile);
    if (this.after !== '') evaluator.evaluateText('(--after)', this.after);
    let number = 1;
    if (settings.rootPrefix === null) evaluator.setRootPrefix('', { ...DEFAULT_PLACE, number: number++ });
    if (settings.reports.length === 0) evaluator.addReport('stdout', { ...DEFAULT_PLACE, number });
    if (this.log.isLevelUnset) this.log.setLevel('warning');
    if (!this.log.reports('rule')) return;
    this.log.message('rule', 'rule tree:');
    this.tree.describe();
  }

  private checkPath(path: string, kind: string): never {
    const verdict = this.judge(path, kind, true);
    if (verdict !== 'outside') throw new AideExit(verdict.match === null ? 1 : 0);
    this.write(1, `[ ] ${kind} '${path}': outside of limit '${this.settings.limit?.source}'\n`);
    throw new AideExit(PATH_OUTSIDE_LIMIT);
  }

  private judge(path: string, kind: string, shows: boolean): Verdict | 'outside' {
    this.log.message('rule', `\u252c process '${path}' (filetype: ${kind})`);
    const { limit } = this.settings;
    const within = limit?.matchAtStart(path) ?? 'match';
    if (within !== 'match') {
      if (within === 'partial' && kind === 'd') this.tree.ensureNode(path);
      this.log.message('rule', `\u2534 skip '${path}' (reason: ${within === 'partial' ? 'partial limit match, limit:' : 'no limit match, limit'} '${limit?.source}')`);
      return 'outside';
    }
    const verdict = this.tree.check(path, kind);
    if (shows) this.write(1, `[${verdict.match === null ? ' ' : 'X'}] ${kind} '${path}': ${this.describeVerdict(verdict)}\n`);
    return verdict;
  }

  private describeVerdict({ match, rule }: Verdict): string {
    if (rule === null) return 'no matching rule';
    const origin = `(${rule.place.file}:${rule.place.number}: '${rule.place.text ?? ''}')`;
    const text = `${rule.pattern.source} ${describeRestriction(rule.kinds)}`;
    return match === null
      ? `negative rule: '!${text}' ${origin}`
      : `${match} rule: '${RULE_PREFIX[match]}${text} ${describeAttributes(rule.attributes)}' ${origin}`;
  }

  private requireDatabases(chosen: Action): void {
    const { database_in: input, database_out: output, database_new: fresh } = this.settings.databases;
    const refuse = (message: string): never => this.log.fail(message, AIDE_EXIT.invalidArgument);
    if ((chosen.compares || chosen.comparesDatabases) && input === undefined) refuse("missing 'database_in', config option is required");
    if (chosen.initializes && output === undefined) refuse("missing 'database_out', config option is required");
    if (input !== undefined && output !== undefined && sameUrl(input.url, output.url)) {
      this.log.message('notice', `input and output database URLs are the same: '${input.url.value}'`);
      if (chosen.initializes && chosen.compares) refuse('input and output database urls cannot be the same when doing database update');
      if (chosen.comparesDatabases) refuse('both input databases cannot be the same when doing database compare');
    }
    if (chosen.comparesDatabases && fresh === undefined) refuse('must have both input databases defined for database compare');
  }

  private process(chosen: Action, scanner: AideDiskScanner): never {
    const { settings, host } = this;
    const { databases } = settings;
    for (const report of settings.reports) if (report.url.type === 'file') this.create(report, report.append);
    if ((chosen.initializes || chosen.compares) && settings.prefix !== '' && host.vfs.getType(settings.prefix) !== 'directory') {
      this.log.fail(`opendir() for root_prefix ${settings.prefix} failed: ${host.vfs.absenceOf(settings.prefix)}`, AIDE_EXIT.invalidConfiguration);
    }
    if (chosen.initializes) this.create(databases.database_out as DatabaseTarget, false);
    const digests = new Map<DatabaseRole, DatabaseDigest>();
    const read = (role: 'database_in' | 'database_new'): string => this.readDatabase(role, databases[role] as DatabaseTarget, digests);
    const oldText = chosen.compares || chosen.comparesDatabases ? read('database_in') : '';
    const newText = chosen.comparesDatabases ? read('database_new') : '';
    this.log.message('info', 'populate tree');
    const comparison = new AideComparison(this.tree, this.log, chosen.initializes);
    if (chosen.comparesDatabases) {
      for (const entry of this.entriesOf(newText, databases.database_new as DatabaseTarget)) {
        const verdict = this.judge(entry.path, kindOfMode(entry.mode), false);
        if (verdict !== 'outside' && verdict.match !== null) comparison.addNew(entry);
      }
    } else {
      for (const entry of scanner.scan(false)) comparison.addNew(entry);
    }
    if (oldText !== '') this.compareOld(oldText, databases.database_in as DatabaseTarget, comparison, chosen);
    if (chosen.initializes) this.writeDatabase(databases.database_out as DatabaseTarget, digests);
    return this.report(chosen, (['database_in', 'database_out', 'database_new'] as const).flatMap((role) => digests.get(role) ?? []));
  }

  private entriesOf(text: string, target: DatabaseTarget): AideEntry[] {
    return decodeDatabase(text, `${target.url.type}:${target.url.value}`, this.log);
  }

  private compareOld(text: string, target: DatabaseTarget, comparison: AideComparison, chosen: Action): void {
    let warned = chosen.initializes;
    for (const entry of this.entriesOf(text, target)) {
      const verdict = this.judge(entry.path, kindOfMode(entry.mode), false);
      if (verdict === 'outside') comparison.keepUnchecked(entry);
      else if (verdict.match !== null) comparison.addOld(entry);
      else if (!warned) {
        this.log.message('warning', `${target.url.type}:${target.url.value}: old database entry '${entry.path}' has no matching rule, run --init or --update (this warning is only shown once)`);
        warned = true;
      }
    }
  }

  private pathOf(target: DatabaseTarget | ReportTarget): string {
    return this.host.vfs.normalizePath(target.url.value, this.host.cwd);
  }

  private create(target: DatabaseTarget | ReportTarget, append: boolean): void {
    if (target.url.type !== 'file') return;
    const path = this.pathOf(target);
    const refusal = this.host.writeRefusal(path);
    if (refusal !== null) this.log.fail(atPlace(target.place, `open (read/write) failed for file '${target.url.value}': ${refusal}`), AIDE_EXIT.inputOutput);
    this.store(path, '', append);
  }

  private store(path: string, text: string, append: boolean): void {
    if (this.host.vfs.getType(path) === 'chardev') return;
    this.host.vfs.writeFile(path, text, this.host.uid, this.host.gid, CREATION_UMASK, append);
  }

  private readDatabase(role: DatabaseRole, target: DatabaseTarget, digests: Map<DatabaseRole, DatabaseDigest>): string {
    let bytes: Uint8Array;
    if (target.url.type === 'stdin') bytes = fileTextToBytes(this.host.input);
    else {
      const path = this.pathOf(target);
      const refusal = this.host.readRefusal(path);
      if (refusal !== null) this.log.fail(atPlace(target.place, `open (read-only) failed for file '${target.url.value}': ${refusal}`), AIDE_EXIT.inputOutput);
      bytes = fileTextToBytes(this.host.vfs.readFile(path) ?? '');
    }
    const unpacked = unpackDatabase(bytes);
    this.digest(role, target, unpacked, digests);
    return bytesToUtf8(unpacked);
  }

  private digest(role: DatabaseRole, target: DatabaseTarget, bytes: Uint8Array, digests: Map<DatabaseRole, DatabaseDigest>): void {
    const wanted = this.settings.databaseHashes;
    if (wanted !== 0n) digests.set(role, { name: target.url.value, hashes: computeHashes(bytes, wanted) });
  }

  private writeDatabase(target: DatabaseTarget, digests: Map<DatabaseRole, DatabaseDigest>): void {
    const { settings, host } = this;
    const text = encodeDatabase({
      stored: settings.storedAttributes, metadata: settings.databaseMetadata, version: settings.version,
      generatedAt: formatLocalTime('%Y-%m-%d %H:%M:%S', this.startedAtMs, host.timezone),
    }, this.newEntries());
    this.digest('database_out', target, utf8ToBytes(text), digests);
    const packed = bytesToFileText(packDatabase(text, settings.gzipDatabase, this.startedAtMs));
    if (target.url.type === 'stdout') this.write(1, packed);
    else if (target.url.type === 'file') this.store(this.pathOf(target), packed, false);
  }

  private *newEntries(): Generator<AideEntry> {
    for (const node of this.tree.root.walk()) if (node.inNew && node.newEntry !== null) yield node.newEntry;
  }

  private report(chosen: Action, digests: readonly DatabaseDigest[]): never {
    const { reports, exitCode, counts } = new AideReport(this.settings, this.tree, {
      ...chosen, startedAtMs: this.startedAtMs, endedAtMs: this.host.nowMs(), timezone: this.host.timezone,
      outputDatabase: this.settings.databases.database_out?.url.value ?? null, digests,
    }).generate();
    for (const { target, text } of reports) this.deliver(target, text);
    if (counts.added + counts.removed + counts.changed > 0) {
      this.host.auditIntegrityFailure(`added=${counts.added} removed=${counts.removed} changed=${counts.changed}`);
    }
    throw new AideExit(exitCode);
  }

  private logReport(name: string, text: string): void {
    const known = name.toLowerCase().replace(/^log_/, '');
    const facility = name.toLowerCase().startsWith('log_') && known in SYSLOG_FACILITY ? known as SyslogFacilityName : DEFAULT_FACILITY;
    if (name !== '' && facility !== known) this.log.message('warning', `Syslog facility "${name}" is unknown, using default`);
    for (const line of text.split('\n')) if (line !== '') this.host.syslog(facility, line);
  }

  private deliver(target: ReportTarget, text: string): void {
    const { type, value } = target.url;
    if (type === 'file') this.store(this.pathOf(target), text, true);
    else if (type === 'syslog') this.logReport(value, text);
    if (type === 'stdout' || (type === 'fd' && value === '1')) this.write(1, text);
    if (type === 'stderr' || (type === 'fd' && value === '2')) this.write(2, text);
  }
}

export function runAide(args: readonly string[], host: AideHost): AideOutput {
  const run = new AideRun(host);
  try {
    return run.run(args);
  } catch (error) {
    if (!(error instanceof AideExit)) throw error;
    return { chunks: run.chunks, exitCode: error.code };
  }
}
