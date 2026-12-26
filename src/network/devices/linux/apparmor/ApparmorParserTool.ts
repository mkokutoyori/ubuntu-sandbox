import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { getoptDiagnostic, shortOptions, type GetoptFailure, type LongOption } from '../commands/Getopt';
import type { AppArmorKernel, SecurityLabel } from './AppArmorKernel';
import { APPARMOR_PARSER_USAGE, APPARMOR_PARSER_VERSION, CACHE_DIRECTORY, WARNING_CLASSES } from './ApparmorParserText';
import { PatternError, VariableError } from './PathPattern';
import { PolicySyntaxError } from './PolicyLexer';
import { POLICY_DIRECTORY, compiledPolicyOf, ignoredPolicyFile, readPolicy, type PolicyFilesystem, type PolicyRequest } from './PolicyStore';
import type { PolicyProfile } from './PolicyModel';
import { PolicyConflict } from './SecurityProfile';

export interface ApparmorParserHost {
  readonly files: PolicyFilesystem;
  readonly kernel: AppArmorKernel;
  readonly isRoot: boolean;
  readonly subject: SecurityLabel;
  absolute(path: string): string;
  removeCache(directory: string): void;
}

type Action = 'add' | 'replace' | 'remove' | 'names' | 'preprocess';

interface Settings {
  action: Action;
  actions: number;
  base: string;
  readonly searched: string[];
  complain: boolean;
  loads: boolean;
  quiet: boolean;
  verbose: boolean;
  showsCache: boolean;
  purges: boolean;
  printsCacheDirectory: boolean;
  stopsAtFirstError: boolean;
  forcesModes: boolean;
  readonly warnings: Set<string>;
  readonly errors: Set<string>;
  cache: string;
}

const flag = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: true });
const LETTERS = 'ah::rRVvI:b:CNqQXKTWkL:O:pj:';
const LONG_OPTIONS: readonly LongOption[] = [
  flag('add', 'a'), valued('base', 'b'), { name: 'help', letter: 'h', takesArgument: false, optionalArgument: true }, flag('replace', 'r'), flag('reload', 'r'),
  flag('version', 'V'), flag('complain', 'C'), flag('Complain', 'C'), valued('Include', 'I'), flag('remove', 'R'), flag('names', 'N'), flag('quiet', 'q'),
  flag('skip-kernel-load', 'Q'), flag('verbose', 'v'), flag('skip-cache', 'K'), flag('skip-read-cache', 'T'), flag('write-cache', 'W'), flag('show-cache', 'k'),
  valued('cache-loc', 'L'), valued('optimize', 'O'), valued('Optimize', 'O'), flag('preprocess', 'p'), valued('jobs', 'j'), flag('skip-bad-cache'), flag('purge-cache'),
  flag('create-cache-dir'), flag('abort-on-error'), flag('skip-bad-cache-rebuild'), valued('warn'), { name: 'Werror', letter: '', takesArgument: false, optionalArgument: true },
  flag('debug-cache'), valued('max-jobs'), flag('print-cache-dir'), valued('policy-features'), flag('print-config-file'),
];
const CONFIGURATION_FILE = '/etc/apparmor/parser.conf';
const DEFAULT_WARNINGS = ['config', 'cache', 'jobs', 'unexpected', 'override'];
const EPERM = 1;
const ENOENT = 2;
const LOAD_ERRORS: Readonly<Record<number, string>> = {
  [-1]: 'Permission denied\n', [-2]: "Profile doesn't exist\n", [-13]: 'Permission denied; attempted to load a profile while confined?\n', [-17]: 'Profile already exists\n',
};
const EXIT_BITS = 0xff;
const JOB_LIMIT = /^(auto|max|x?-?\d+)$/;

const isFailure = (item: { kind: string }): item is GetoptFailure => item.kind !== 'option' && item.kind !== 'operand';

class Ended extends Error {
  constructor(readonly status: number) { super(); }
}

const namesOf = (profile: PolicyProfile, prefix = ''): string[] => [prefix + profile.name, ...profile.children.flatMap((child) => namesOf(child, `${prefix}${profile.name}//`))];

export class ApparmorParserTool {
  private readonly out = outputOf();
  private readonly settings: Settings = {
    action: 'add', actions: 0, base: POLICY_DIRECTORY, searched: [], complain: false, loads: true, quiet: false, verbose: false, showsCache: false, purges: false,
    printsCacheDirectory: false, stopsAtFirstError: false, forcesModes: true, warnings: new Set(DEFAULT_WARNINGS), errors: new Set(), cache: CACHE_DIRECTORY,
  };
  private readonly operands: string[] = [];
  private policyFeatures = false;
  private status = 0;

  constructor(private readonly host: ApparmorParserHost, private readonly program: string, private readonly input: string | undefined) {}

  run(args: readonly string[]): ToolOutput {
    try {
      this.readConfiguration();
      this.readArguments(args);
      this.process();
    } catch (error) {
      if (!(error instanceof Ended)) throw error;
      this.status = error.status;
    }
    this.out.exitCode = this.status & EXIT_BITS;
    return this.out;
  }

  private say(text: string): void { emit(this.out, 'stdout', text); }
  private complain(text: string): void { emit(this.out, 'stderr', text); }

  private refuse(text: string, status = 1): never {
    this.complain(text);
    throw new Ended(status);
  }

  private readConfiguration(): void {
    const text = this.host.files.read(CONFIGURATION_FILE);
    if (text === null) {
      this.warn('config', `config file '${CONFIGURATION_FILE}' not found\n`, null, 1);
      return;
    }
    for (const line of text.split('\n')) {
      const written = line.trim();
      if (written === '' || written.startsWith('#')) continue;
      const [, name, value = ''] = /^([^\s=]+)[\s=]*(.*)$/.exec(written) ?? [];
      const option = LONG_OPTIONS.find((known) => known.name === name);
      if (option === undefined) this.complain(`${this.program}: unknown option (${name}) in config file.\n`);
      else this.apply(option.letter, option.name, value === '' ? undefined : value);
    }
  }

  private readArguments(args: readonly string[]): void {
    for (const item of shortOptions(args, LETTERS, LONG_OPTIONS)) {
      if (isFailure(item)) this.refuse(`${getoptDiagnostic(this.program, item)}\n`);
      if (item.kind === 'operand') this.operands.push(item.value);
      else if (item.kind === 'option') this.apply(item.letter, item.long, item.argument);
    }
    if (this.settings.actions > 1) this.refuse(`${this.program}: Too many actions given on the command line.\n`);
  }

  private act(action: Action): void {
    this.settings.action = action;
    this.settings.actions += 1;
  }

  private apply(letter: string, long: string | undefined, argument: string | undefined): void {
    const { settings } = this;
    switch (letter) {
      case 'a': this.act('add'); return;
      case 'r': this.act('replace'); return;
      case 'R': this.act('remove'); return;
      case 'N': this.act('names'); settings.loads = false; return;
      case 'p': this.act('preprocess'); settings.loads = false; settings.forcesModes = false; return;
      case 'h': this.help(argument); break;
      case 'V': this.say(APPARMOR_PARSER_VERSION); throw new Ended(0);
      case 'I': settings.searched.push(this.host.absolute(argument ?? '')); return;
      case 'b': settings.base = this.host.absolute(argument ?? ''); return;
      case 'C': settings.complain = true; return;
      case 'q': settings.quiet = true; settings.verbose = false; settings.warnings.clear(); return;
      case 'v': settings.verbose = true; settings.quiet = false; return;
      case 'Q': settings.loads = false; return;
      case 'k': settings.showsCache = true; return;
      case 'L': settings.cache = argument ?? CACHE_DIRECTORY; return;
      case 'j': this.checkJobs('-j', argument ?? ''); return;
      default: this.applyLong(long, argument);
    }
  }

  private applyLong(long: string | undefined, argument: string | undefined): void {
    const { settings } = this;
    if (long === 'purge-cache') settings.purges = true;
    else if (long === 'print-cache-dir') { settings.printsCacheDirectory = true; settings.loads = false; }
    else if (long === 'abort-on-error') settings.stopsAtFirstError = true;
    else if (long === 'policy-features') this.policyFeatures = true;
    else if (long === 'debug-cache') settings.warnings.add('debug-cache');
    else if (long === 'max-jobs') this.checkJobs('max-jobs', argument ?? '');
    else if (long === 'print-config-file') this.say(`${CONFIGURATION_FILE}\n`);
    else if (long === 'warn') this.select(settings.warnings, 'warn', argument ?? '');
    else if (long === 'Werror') this.select(settings.errors, 'Werror', argument ?? 'all');
  }

  private checkJobs(option: string, value: string): void {
    if (!JOB_LIMIT.test(value)) this.refuse(`${this.program}: Invalid option ${option}=${value}\n`);
  }

  private select(chosen: Set<string>, option: string, written: string): void {
    const removes = written.startsWith('no-');
    const name = removes ? written.slice(3) : written;
    const names = name === 'all' ? Object.keys(WARNING_CLASSES) : name === 'dev' ? DEVELOPER_WARNINGS : [name];
    if (names.some((each) => !(each in WARNING_CLASSES))) this.refuse(`${this.program}: Invalid --${option} option ${written}\n`);
    for (const each of names) {
      if (removes) chosen.delete(each);
      else chosen.add(each);
    }
  }

  private help(topic: string | undefined): never {
    if (topic === undefined) this.say(APPARMOR_PARSER_USAGE(this.program));
    else if (topic === 'warn' || topic === 'Werror') {
      this.say(`${Object.entries(WARNING_CLASSES).map(([name, text]) => `${`     --${topic}=${name}`.padEnd(30)}\t${text}`).join('\n')}\n`);
    } else this.refuse(`${this.program}: Invalid --help option ${topic}\n`);
    throw new Ended(0);
  }

  private warn(kind: string, text: string, file: string | null, line: number, profile: string | null = file): void {
    const { quiet, action, warnings, errors } = this.settings;
    if (!warnings.has(kind) || quiet || action === 'names' || action === 'remove') return;
    const converted = errors.has(kind);
    this.complain(`${converted ? 'Warning converted to Error' : 'Warning'} from ${profile ?? 'stdin'} (${file === null ? '' : `${file} `}line ${line}): ${text}`);
    if (converted) throw new Ended(1);
  }

  private process(): void {
    const { settings, host } = this;
    if (settings.loads && !host.isRoot) this.refuse(`${this.program}: Sorry. You need root privileges to run this program.\n\n`, EPERM);
    if (settings.printsCacheDirectory) {
      this.say(`${settings.cache}/${CACHE_FEATURES}\n`);
      return;
    }
    if (settings.purges) {
      host.removeCache(settings.cache);
      return;
    }
    if (this.operands.length === 0) {
      this.one(null, this.input ?? '');
      return;
    }
    for (const operand of this.operands) {
      const path = host.absolute(operand);
      if (host.files.isDirectory(path)) this.directory(operand, path);
      else if (host.files.read(path) === null) {
        this.status = ENOENT;
        this.complain(`File ${operand} not found, skipping...\n`);
      } else this.one(operand, host.files.read(path) ?? '');
      if (this.status !== 0 && settings.stopsAtFirstError) return;
    }
  }

  private directory(typed: string, path: string): void {
    for (const name of [...this.host.files.list(path)].sort()) {
      const ignored = ignoredPolicyFile(name);
      const inside = `${typed.replace(/\/$/, '')}/${name}`;
      if (this.host.files.isDirectory(`${path}/${name}`)) continue;
      if (ignored === 'aloud') this.complain(`Ignoring: '${name}'\n`);
      if (ignored === null) this.one(inside, this.host.files.read(`${path}/${name}`) ?? '');
    }
  }

  private one(typed: string | null, text: string): void {
    const { settings, host } = this;
    const name = typed === null ? null : typed.slice(typed.lastIndexOf('/') + 1);
    let complain = settings.complain;
    if (name !== null && settings.action !== 'remove' && settings.forcesModes) {
      if (host.files.read(`${settings.base}/disable/${name}`) !== null) {
        if (!settings.quiet) this.complain(`Skipping profile in ${settings.base}/disable: ${name}\n`);
        return;
      }
      if (host.files.read(`${settings.base}/force-complain/${name}`) !== null) {
        this.complain(`Warning: found ${name} in ${settings.base}/force-complain, forcing complain mode\n`);
        complain = true;
      }
    }
    const request: PolicyRequest = { text, path: typed, directories: [settings.base, ...settings.searched], forceComplain: complain };
    try {
      this.handle(typed, request);
    } catch (error) {
      if (error instanceof PolicySyntaxError) this.syntaxError(typed, error);
      else if (error instanceof PatternError) this.failed(`${this.program}: ${error.message}\n${this.program}: Unable to parse input line\n`);
      else if (error instanceof VariableError) this.failed(`${error.message}\nERROR expanding variables for profile, failed to load\n`);
      else if (error instanceof PolicyConflict) this.failed(`profile ${error.message}: has merged rules with conflicting x modifiers\nERROR merging rules for profile ${error.message}, failed to load\n`);
      else throw error;
    }
  }

  private failed(text: string): void {
    this.complain(`${text}${this.program}: Errors found in file. Aborting.\n`);
    this.status = 1;
  }

  private syntaxError(typed: string | null, error: PolicySyntaxError): void {
    const where = typed === null ? '' : ` for ${typed}${error.file === null ? '' : ` in profile ${error.file}`}`;
    this.complain(`AppArmor parser error${where} at line ${error.line}: ${error.reason}\n`);
    this.status = 1;
  }

  private handle(typed: string | null, request: PolicyRequest): void {
    const { settings, host } = this;
    if (settings.action === 'names') {
      for (const profile of readPolicy(host.files, request).profiles) this.say(namesOf(profile).map((name) => `${name}\n`).join(''));
      return;
    }
    const { document, profiles } = compiledPolicyOf(host.files, request);
    if (document.abi === null && !this.policyFeatures) {
      this.warn('abi', `${this.program}: File '${typed ?? 'stdin'}' missing feature abi, falling back to default policy feature abi\n`, typed, 1);
    }
    for (const { kind, text, line, file } of document.warnings) this.warn(kind, text, file, line, typed);
    if (settings.showsCache) this.complain(`Cache miss: ${typed ?? 'stdin'}\n`);
    if (!settings.loads) return;
    for (const { profile, fingerprint } of profiles) {
      const error = settings.action === 'remove' ? host.kernel.remove(profile.name, host.subject)
        : host.kernel.load(profile, fingerprint, settings.action === 'replace', host.subject);
      if (error !== 0) {
        this.complain(`${this.program}: Unable to ${settings.action} "${profile.name}".  ${LOAD_ERRORS[error]}`);
        this.status = error;
      } else if (settings.verbose) {
        this.say(`${{ add: 'Addition', replace: 'Replacement', remove: 'Removal' }[settings.action as 'add' | 'replace' | 'remove']} succeeded for "${profile.name}".\n`);
      }
    }
  }
}

const DEVELOPER_WARNINGS = ['rule-not-enforced', 'rule-downgraded', 'abi', 'deprecated', 'dangerous', 'unexpected', 'format', 'missing', 'override', 'debug-cache'];
const CACHE_FEATURES = '26b63962.0';

export function runApparmorParser(host: ApparmorParserHost, program: string, args: readonly string[], input?: string): ToolOutput {
  return new ApparmorParserTool(host, program, input).run(args);
}
