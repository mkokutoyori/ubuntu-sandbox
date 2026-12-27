import type { LongOption } from '../commands/Getopt';
import { XtablesReporter } from './XtablesFailure';

type CommandLetter = 'I' | 'D' | 'R' | 'A' | 'L' | 'F' | 'Z' | 'N' | 'X' | 'P' | 'E' | 'S' | 'C';

export type XtablesVerb =
  | 'insert' | 'delete' | 'deleteNumber' | 'replace' | 'append' | 'list' | 'flush' | 'zero' | 'zeroRule' | 'newChain'
  | 'deleteChain' | 'setPolicy' | 'renameChain' | 'listRules' | 'check';

export interface XtablesCommand {
  readonly verb: XtablesVerb;
  readonly alsoZeroes: 'zero' | 'zeroRule' | null;
  readonly table: string;
  readonly chain: string;
  readonly ruleNumber: number;
  readonly newName: string;
  readonly policy: string;
  readonly verbose: boolean;
  readonly numeric: boolean;
  readonly exact: boolean;
  readonly lineNumbers: boolean;
  readonly ruleWords: readonly string[];
}

export type XtablesRequest = XtablesCommand | 'help' | { readonly versionInverted: boolean };

export type OptionArity = 0 | 1 | 2;

export interface ExtensionVocabulary {
  protocolArguments(option: string): OptionArity | null;
  matchArguments(module: string, option: string): OptionArity | null;
  targetArguments(target: string, option: string): OptionArity | null;
  isTarget(name: string): boolean;
  isTable(name: string): boolean;
}

const MAXIMUM_NAME = 29;
const MAXIMUM_RULE_NUMBER = 0x7fffffff;
const MAXIMUM_MICROSECONDS = 999999;
const OPTSTRING = '-:A:C:D:R:I:L::S::M:F::Z::N:X::E:P:Vh::o:p:s:d:j:i:fbvw::W::nt:m:xc:g:46';
const LINE_NUMBERS = '0';

const LONG_OPTIONS: readonly LongOption[] = ([
  ['append', 'A', 1], ['delete', 'D', 1], ['check', 'C', 1], ['insert', 'I', 1], ['replace', 'R', 1], ['list', 'L', 2], ['list-rules', 'S', 2],
  ['flush', 'F', 2], ['zero', 'Z', 2], ['new-chain', 'N', 1], ['delete-chain', 'X', 2], ['rename-chain', 'E', 1], ['policy', 'P', 1],
  ['source', 's', 1], ['destination', 'd', 1], ['src', 's', 1], ['dst', 'd', 1], ['protocol', 'p', 1], ['in-interface', 'i', 1], ['jump', 'j', 1],
  ['table', 't', 1], ['match', 'm', 1], ['numeric', 'n', 0], ['out-interface', 'o', 1], ['verbose', 'v', 0], ['wait', 'w', 2],
  ['wait-interval', 'W', 2], ['exact', 'x', 0], ['fragments', 'f', 0], ['version', 'V', 0], ['help', 'h', 2], ['line-numbers', LINE_NUMBERS, 0],
  ['modprobe', 'M', 1], ['set-counters', 'c', 1], ['goto', 'g', 1], ['ipv4', '4', 0], ['ipv6', '6', 0],
] as const).map(([name, letter, argument]) => ({ name, letter, takesArgument: argument === 1, optionalArgument: argument === 2 }));

const COMMAND_VERBS: Readonly<Record<CommandLetter, XtablesVerb>> = {
  I: 'insert', D: 'delete', R: 'replace', A: 'append', L: 'list', F: 'flush', Z: 'zero', N: 'newChain', X: 'deleteChain', P: 'setPolicy',
  E: 'renameChain', S: 'listRules', C: 'check',
};

const OPTION_ORDER = 'nsdpjvxio0cf';
const RULE_OPTIONS = 'sdpjviocf';
const LEGAL_OPTIONS: Readonly<Record<XtablesVerb, string>> = {
  insert: RULE_OPTIONS, replace: RULE_OPTIONS, append: RULE_OPTIONS, delete: RULE_OPTIONS.replace('c', ''), check: RULE_OPTIONS.replace('c', ''),
  deleteNumber: 'v', list: 'nvx0', flush: 'v', zero: 'v', zeroRule: 'v', newChain: 'v', deleteChain: 'v', setPolicy: 'vc', renameChain: 'v', listRules: 'v',
};
const INVERTIBLE = 'sdpiof';
const RULE_VERBS: ReadonlySet<XtablesVerb> = new Set(['append', 'delete', 'deleteNumber', 'check', 'insert', 'replace']);

const isCommandLetter = (letter: string): letter is CommandLetter => letter in COMMAND_VERBS;

interface RuleSegment {
  readonly kind: 'base' | 'match' | 'target';
  readonly name: string;
  readonly words: string[];
}

interface CommandState {
  readonly letter: CommandLetter;
  readonly verb: XtablesVerb;
}

export class XtablesCommandLine {
  private at = 0;
  private inverted = false;
  private command: CommandState | null = null;
  private zeroes: XtablesCommand['alsoZeroes'] = null;
  private table = 'filter';
  private chain = '';
  private ruleNumber = 0;
  private newName = '';
  private policy = '';
  private jumpsToDrop = false;
  private waits = false;
  private waitsAtIntervals = false;
  private readonly given = new Set<string>();
  private readonly segments: RuleSegment[] = [];

  constructor(
    private readonly words: readonly string[], private readonly report: XtablesReporter, private readonly extensions: ExtensionVocabulary,
  ) {}

  parse(examineRule: (words: readonly string[]) => void): XtablesRequest {
    while (this.at < this.words.length) {
      const word = this.words[this.at++];
      if (word === '--') {
        if (this.at < this.words.length) throw this.report.parameter('unknown arguments found on commandline');
        break;
      }
      if (word === '-' || !word.startsWith('-')) {
        this.nonOption(word);
        continue;
      }
      const early = word.startsWith('--') ? this.longOption(word) : this.cluster(word);
      if (early !== null) return early;
    }
    examineRule(this.ruleWords());
    return this.settle();
  }

  private nonOption(word: string): void {
    if (word !== '!') throw this.report.badArgument(word);
    if (this.inverted) throw this.report.parameter('multiple consecutive ! not allowed');
    this.inverted = true;
  }

  private longOption(word: string): XtablesRequest | null {
    const equals = word.indexOf('=');
    const typed = equals < 0 ? word : word.slice(0, equals);
    const inline = equals < 0 ? undefined : word.slice(equals + 1);
    const name = typed.slice(2);
    const exact = LONG_OPTIONS.find((option) => option.name === name);
    const extension = exact === undefined ? this.extensionFor(typed) : null;
    if (extension !== null) {
      this.extensionOption(typed, inline, extension.arity, extension.segment.words, word);
      return null;
    }
    const matching = exact === undefined ? LONG_OPTIONS.filter((option) => option.name.startsWith(name)) : [exact];
    const [option] = matching;
    if (option === undefined || matching.some((other) => other.letter !== option.letter)) throw this.unknown(word);
    if (option.takesArgument) {
      const argument = inline ?? this.words[this.at++];
      if (argument === undefined) throw this.lacksArgument(word);
      return this.option(option.letter, argument);
    }
    if (inline !== undefined && option.optionalArgument !== true) throw this.unknown(word);
    return this.option(option.letter, inline);
  }

  private cluster(word: string): XtablesRequest | null {
    for (let index = 1; index < word.length; index++) {
      const letter = word[index];
      const declared = letter === ':' || letter === '-' ? -1 : OPTSTRING.indexOf(letter);
      if (declared < 0) throw this.unknown(word);
      const glued = index + 1 < word.length ? word.slice(index + 1) : undefined;
      if (OPTSTRING[declared + 1] !== ':') {
        const early = this.option(letter, undefined);
        if (early !== null) return early;
        continue;
      }
      if (OPTSTRING[declared + 2] === ':') return this.option(letter, glued);
      const argument = glued ?? this.words[this.at++];
      if (argument === undefined) throw this.lacksArgument(word);
      return this.option(letter, argument);
    }
    return null;
  }

  private extensionFor(option: string): { readonly arity: OptionArity; readonly segment: RuleSegment } | null {
    const targets = this.segments.filter((segment) => segment.kind === 'target');
    for (const segment of [...targets, ...this.segments.filter((candidate) => candidate.kind === 'match')]) {
      const arity = segment.kind === 'target'
        ? this.extensions.targetArguments(segment.name, option) : this.extensions.matchArguments(segment.name, option);
      if (arity !== null) {
        this.followBaseOptions(segment);
        return { arity, segment };
      }
    }
    const arity = this.extensions.protocolArguments(option);
    return arity === null ? null : { arity, segment: this.openSegment('base', '') };
  }

  private extensionOption(name: string, inline: string | undefined, wanted: OptionArity, words: string[], typed: string): void {
    if (this.inverted) words.push('!');
    this.inverted = false;
    words.push(name);
    if (wanted === 0) return;
    const first = inline ?? this.words[this.at++];
    if (first === undefined) throw this.lacksArgument(typed);
    words.push(first);
    if (wanted === 2 && this.hasArgument()) words.push(this.words[this.at++]);
  }

  private followBaseOptions(segment: RuleSegment): void {
    const at = this.segments.indexOf(segment);
    const later = this.segments.splice(at);
    this.segments.push(...later.filter((each) => each.kind === 'base'), ...later.filter((each) => each.kind !== 'base'));
  }

  private openSegment(kind: RuleSegment['kind'], name: string, ...words: string[]): RuleSegment {
    const segment = { kind, name, words };
    this.segments.push(segment);
    return segment;
  }

  private ruleWords(): string[] { return this.segments.flatMap((segment) => segment.words); }

  private option(letter: string, argument: string | undefined): XtablesRequest | null {
    if (isCommandLetter(letter)) this.commandOption(letter, argument);
    else {
      const early = this.plainOption(letter, argument ?? '', argument !== undefined);
      if (early !== null) return early;
    }
    this.inverted = false;
    return null;
  }

  private commandOption(letter: CommandLetter, argument: string | undefined): void {
    if (letter === 'N') this.checkNewName(argument!);
    this.addCommand(letter);
    const optionalChain = 'LSFZX'.includes(letter);
    if (argument !== undefined) this.chain = argument;
    else if (optionalChain && this.hasArgument()) this.chain = this.words[this.at++];
    switch (letter) {
      case 'D':
        if (this.hasArgument()) {
          this.ruleNumber = this.takeRuleNumber();
          this.command = { letter, verb: 'deleteNumber' };
        }
        break;
      case 'R':
        if (!this.hasArgument()) throw this.report.parameter('-R requires a rule number');
        this.ruleNumber = this.takeRuleNumber();
        break;
      case 'I': this.ruleNumber = this.hasArgument() ? this.takeRuleNumber() : 1; break;
      case 'L': case 'S':
        if (this.hasArgument()) this.ruleNumber = this.takeRuleNumber();
        break;
      case 'Z':
        if (this.hasArgument()) {
          this.ruleNumber = this.takeRuleNumber();
          if (this.command?.letter === 'Z') this.command = { letter, verb: 'zeroRule' };
          else this.zeroes = 'zeroRule';
        }
        break;
      case 'E':
        if (!this.hasArgument()) throw this.report.parameter('-E requires old-chain-name and new-chain-name');
        this.newName = this.words[this.at++];
        break;
      case 'P':
        if (!this.hasArgument()) throw this.report.parameter('-P requires a chain and a policy');
        this.policy = this.words[this.at++];
        break;
      default: break;
    }
  }

  private plainOption(letter: string, argument: string, given: boolean): XtablesRequest | null {
    switch (letter) {
      case 'h': return 'help';
      case 'V': return { versionInverted: this.inverted };
      case 't':
        if (this.inverted) throw this.report.parameter('unexpected ! flag before --table');
        if (!this.extensions.isTable(argument)) throw this.report.missingTable(argument);
        this.table = argument;
        return null;
      case 'w': this.waits = true; this.takeWait(given ? argument : this.optionalWord(), 'wait seconds not numeric'); return null;
      case 'W': this.takeInterval(given ? argument : this.optionalWord()); return null;
      case 'M': return null;
      case 'b': throw this.unknown('-b');
      case '4': case '6':
        if ((letter === '4') === (this.report.family === 4)) return null;
        throw this.report.otherFamily();
      case 'm':
        if (this.inverted) throw this.report.parameter('unexpected ! flag before --match');
        this.openSegment('match', argument, '-m', argument);
        return null;
      case 'v':
        if (!this.given.has('v')) this.setOption('v');
        return null;
      case 'n': case 'x': case LINE_NUMBERS: this.setOption(letter); return null;
      default: this.ruleOption(letter, argument); return null;
    }
  }

  private ruleOption(letter: string, argument: string): void {
    const inverted = this.inverted;
    if (letter === 'f' && this.report.family === 6) {
      throw this.report.parameter("`-f' is not supported in IPv6, use -m frag instead");
    }
    if ((letter === 'i' || letter === 'o') && argument === '') throw this.report.parameter('Empty interface is likely to be undesired');
    this.setOption(letter === 'g' ? 'j' : letter);
    const jumps = letter === 'j' || letter === 'g';
    const { words } = this.openSegment(jumps ? 'target' : 'base', argument, ...(inverted ? ['!'] : []), `-${letter}`);
    if (letter === 'f') return;
    words.push(argument);
    if (jumps) this.checkTarget(argument);
    if (letter === 'j') this.jumpsToDrop = argument === 'DROP';
    if (letter === 'c' && argument.indexOf(',', 1) < 0) {
      if (!this.hasArgument()) throw this.report.parameter('-c requires packet and byte counter');
      words.push(this.words[this.at++]);
    }
  }

  private settle(): XtablesCommand {
    if (this.table === 'nat' && (this.policy === 'DROP' || this.jumpsToDrop)) {
      throw this.report.parameter('\nThe "nat" table is not intended for filtering, the use of DROP is therefore inhibited.\n\n');
    }
    if (!this.waits && this.waitsAtIntervals) throw this.report.parameter('--wait-interval only makes sense with --wait\n');
    if (this.command === null) throw this.report.parameter('no command specified');
    if (this.inverted) throw this.report.parameter('nothing appropriate following !');
    const { verb } = this.command;
    const legal = LEGAL_OPTIONS[verb] + (this.zeroes === null ? '' : LEGAL_OPTIONS[this.zeroes]);
    const illegal = [...OPTION_ORDER].find((letter) => this.given.has(letter) && !legal.includes(letter));
    if (illegal !== undefined) throw this.report.parameter(`Illegal option \`-${illegal}' with this command\n`);
    if (this.chain.length >= MAXIMUM_NAME) {
      throw this.report.parameter(`chain name \`${this.chain}' too long (must be under ${MAXIMUM_NAME} chars)`);
    }
    if (RULE_VERBS.has(verb)) this.checkInterfaces();
    return {
      verb, alsoZeroes: this.zeroes, table: this.table, chain: this.chain, ruleNumber: this.ruleNumber, newName: this.newName, policy: this.policy,
      verbose: this.given.has('v'), numeric: this.given.has('n'), exact: this.given.has('x'), lineNumbers: this.given.has(LINE_NUMBERS),
      ruleWords: this.ruleWords(),
    };
  }

  private checkInterfaces(): void {
    if ((this.chain === 'PREROUTING' || this.chain === 'INPUT') && this.given.has('o')) {
      throw this.report.parameter(`Can't use -o with ${this.chain}\n`);
    }
    if ((this.chain === 'POSTROUTING' || this.chain === 'OUTPUT') && this.given.has('i')) {
      throw this.report.parameter(`Can't use -i with ${this.chain}\n`);
    }
  }

  private addCommand(letter: CommandLetter): void {
    if (this.inverted) throw this.report.parameter("unexpected '!' flag");
    const previous = this.command;
    if (previous === null) {
      this.command = { letter, verb: COMMAND_VERBS[letter] };
      return;
    }
    const lists = (state: string): boolean => state === 'L' || state === 'S';
    if (letter === 'Z' && lists(previous.letter)) this.zeroes = 'zero';
    else if (lists(letter) && previous.letter === 'Z') {
      this.zeroes = previous.verb === 'zeroRule' ? 'zeroRule' : 'zero';
      this.command = { letter, verb: COMMAND_VERBS[letter] };
    } else throw this.report.parameter(`Cannot use -${letter} with -${previous.letter}\n`);
  }

  private checkNewName(name: string): void {
    if (name.startsWith('-') || name.startsWith('!')) {
      throw this.report.parameter(`chain name not allowed to start with \`${name[0]}'\n`);
    }
    if (this.extensions.isTarget(name)) throw this.report.parameter('chain name may not clash with target name\n');
  }

  private checkTarget(name: string): void {
    if (name === '') throw this.report.parameter('Invalid target name (too short)');
    if (name.length >= MAXIMUM_NAME) throw this.report.parameter(`Invalid target name \`${name}' (${MAXIMUM_NAME - 1} chars max)`);
    if (/\s/.test(name)) throw this.report.parameter(`Invalid target name \`${name}'`);
  }

  private setOption(letter: string): void {
    if (this.given.has(letter)) throw this.report.parameter(`multiple -${letter} flags not allowed`);
    this.given.add(letter);
    if (this.inverted && !INVERTIBLE.includes(letter)) throw this.report.parameter(`cannot have ! before -${letter}`);
  }

  private hasArgument(): boolean {
    const next = this.words[this.at];
    return next !== undefined && !next.startsWith('-') && !next.startsWith('!');
  }

  private optionalWord(): string | undefined { return this.hasArgument() ? this.words[this.at++] : undefined; }

  private takeRuleNumber(): number {
    const text = this.words[this.at++];
    const value = /^(0x[0-9a-f]+|\d+)$/i.test(text) ? Number(text) : Number.NaN;
    if (!(value >= 1 && value <= MAXIMUM_RULE_NUMBER)) throw this.report.parameter(`Invalid rule number \`${text}'`);
    return value;
  }

  private takeWait(text: string | undefined, problem: string): void {
    if (text !== undefined && !/^\s*[-+]?\d/.test(text)) throw this.report.parameter(problem);
  }

  private takeInterval(text: string | undefined): void {
    if (text === undefined) throw this.report.parameter('wait interval value required');
    const digits = /^\s*\d+/.exec(text);
    if (digits === null) throw this.report.parameter('wait interval not numeric');
    if (Number(digits[0]) > MAXIMUM_MICROSECONDS) {
      throw this.report.parameter(`too long usec wait ${Number(digits[0])} > ${MAXIMUM_MICROSECONDS} usec`);
    }
    this.waitsAtIntervals = true;
  }

  private unknown(word: string) { return this.report.parameter(`unknown option "${word}"`); }

  private lacksArgument(word: string) { return this.report.parameter(`option "${word}" requires an argument`); }
}
