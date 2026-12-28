import { errnoNumber, errnoNumberOfText } from '@/network/core/Errno';
import type { Expression, GawkProgram, Lvalue, OutputTarget, Place, Rule, RuleKind, Statement, UserFunction } from './GawkAst';
import { GawkArray } from './GawkArray';
import type { Extension } from './GawkExtensions';
import { runBuiltin } from './GawkBuiltins';
import { GawkFailure, GawkMemory, Slot, type MemoryOptions } from './GawkMemory';
import { GawkRandom } from './GawkRandom';
import type { GawkRegex, RegexCache } from './GawkRegex';
import { GawkStreams, OutputSink, RecordReader, RedirectionProblem, type GawkHost, type GawkRecord } from './GawkStreams';
import { arrayKeys } from './GawkSorting';
import { TypedRegex, UNASSIGNED, UserInput, isNumeric, numberOf, truthOf, type Scalar, type Value } from './GawkValues';
import { unescaped, type Complaints } from './GawkLexer';
import { RESERVED, reservedWord } from './GawkVocabulary';

export const EXIT_FATAL = 2;

export interface GawkOptions extends MemoryOptions {
  readonly sandbox: boolean;
  readonly assignmentsAllowed: boolean;
}

export class ExitRequest {
  constructor(readonly status: number) {}
}

class NextRecord {}
class NextFile {}

const enum Flow { Normal, Break, Continue, Return }

const DEFAULT_TIME_FORMAT = '%a %b %e %H:%M:%S %Z %Y';
const MAXIMUM_DEPTH = 1200;
const SYMBOL_TABLE = 'SYMTAB';
const FUNCTION_TABLE = 'FUNCTAB';
const BUILTIN_NAMES = Object.keys(RESERVED).filter((name) => RESERVED[name].class === 'builtin' || RESERVED[name].class === 'length');

interface Frame {
  readonly name: string;
  readonly slots: Map<string, Slot>;
  result: Scalar;
}

export class GawkInterpreter {
  readonly memory: GawkMemory;
  readonly streams: GawkStreams;
  private readonly frames: Frame[] = [];
  private readonly ranges = new Map<Rule, boolean>();
  private readonly symbols = new GawkArray(SYMBOL_TABLE);
  private readonly functionNames = new GawkArray(FUNCTION_TABLE);
  private here: Place = { source: null, line: 0 };
  private currentRule: RuleKind = 'BEGIN';
  private reader: RecordReader | null = null;
  private argument = 1;
  private hasReadFiles = false;
  private inputIsOver = false;
  private status = 0;

  constructor(
    private readonly program: GawkProgram, private readonly options: GawkOptions, readonly host: GawkHost, readonly sink: OutputSink, private readonly complaints: Complaints,
    private readonly regexes: RegexCache, private readonly natives: Extension = {},
  ) {
    regexes.report = (message) => this.warn(message);
    this.memory = new GawkMemory(options, this.regexes, (mode) => { this.procinfo.set('FS', mode); });
    this.streams = new GawkStreams(host, sink);
    this.install();
  }

  get isPosix(): boolean { return this.options.posix; }

  get isTraditional(): boolean { return this.options.traditional; }

  get isSandboxed(): boolean { return this.options.sandbox; }

  readonly random = new GawkRandom();
  private seed = 1;

  reseed(seed: number): number {
    const previous = this.seed;
    this.seed = seed;
    this.random.seed(seed);
    return previous;
  }

  get timeFormat(): string {
    const chosen = this.options.traditional ? undefined : this.procinfo.get('strftime');
    return chosen === undefined || chosen instanceof GawkArray ? DEFAULT_TIME_FORMAT : this.memory.textOf(chosen);
  }

  get functions(): ReadonlyMap<string, UserFunction> { return this.program.functions; }

  private get procinfo(): GawkArray {
    return this.procinfoTable;
  }

  private readonly procinfoTable = new GawkArray('PROCINFO');

  private install(): void {
    const { host, memory } = this;
    const environment = new GawkArray('ENVIRON');
    for (const [name, value] of Object.entries({ ...host.environment, AWKPATH: host.environment.AWKPATH || '.:/usr/share/awk', AWKLIBPATH: host.environment.AWKLIBPATH || '/usr/lib/x86_64-linux-gnu/gawk' })) {
      environment.set(name, new UserInput(value, this.options.nonDecimal));
    }
    memory.globals.set('ENVIRON', Slot.holding('ENVIRON', environment));
    if (this.options.traditional) return;
    const { process } = host;
    const facts: [string, Scalar][] = [
      ['version', '5.1.0'], ['strftime', DEFAULT_TIME_FORMAT], ['platform', 'posix'], ['mpfr_version', 'GNU MPFR 4.1.0'], ['gmp_version', 'GNU MP 6.2.1'], ['prec_max', 4611686018427387903],
      ['prec_min', 1], ['api_major', 3], ['api_minor', 0], ['pgrpid', process.pgrp], ['pid', process.pid], ['ppid', process.ppid], ['uid', process.uid], ['euid', process.euid], ['gid', process.gid],
      ['egid', process.egid], ['FS', 'FS'], ...process.groups.map((group, at): [string, Scalar] => [`group${at + 1}`, group]),
    ];
    for (const [name, value] of facts) this.procinfo.set(name, value);
    memory.globals.set('PROCINFO', Slot.holding('PROCINFO', this.procinfo));
    memory.globals.set(SYMBOL_TABLE, Slot.holding(SYMBOL_TABLE, this.symbols));
    for (const name of [...BUILTIN_NAMES, ...this.program.functions.keys()]) this.functionNames.set(name, name);
    memory.globals.set(FUNCTION_TABLE, Slot.holding(FUNCTION_TABLE, this.functionNames));
    this.identify();
  }

  private identify(): void {
    const { functions, variables } = this.program;
    const identifiers = new GawkArray('identifiers', this.procinfo);
    for (const name of BUILTIN_NAMES) identifiers.set(name, 'builtin');
    for (const name of functions.keys()) identifiers.set(name, 'user');
    for (const name of Object.keys(this.natives)) identifiers.set(name, 'extension');
    for (const name of variables) if (!functions.has(name)) this.memory.global(name);
    for (const name of ['ARGC', 'ARGV']) identifiers.set(name, name === 'ARGC' ? 'scalar' : 'array');
    for (const [name, slot] of this.memory.globals) identifiers.set(name, slot.existingArray !== null ? 'array' : slot.isUntyped ? 'untyped' : 'scalar');
    this.procinfo.set('identifiers', identifiers);
  }

  private argumentList = new GawkArray('ARGV');
  private givenArguments: ReadonlySet<string> = new Set();

  private guardArgument(value: Scalar): void {
    const text = this.memory.textOf(value);
    if (text === '' || this.givenArguments.has(text) || /^[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z0-9_]*)?=/.test(text)) return;
    throw new GawkFailure(`cannot add a new file (${text}) to ARGV in sandbox mode`);
  }

  setArguments(name: string, args: readonly string[]): void {
    const list = this.argumentList;
    this.givenArguments = new Set([name, ...args]);
    [name, ...args].forEach((text, at) => list.set(String(at), new UserInput(text, this.options.nonDecimal)));
    this.memory.globals.set('ARGV', Slot.holding('ARGV', list));
    this.memory.setGlobal('ARGC', args.length + 1);
    const argv = new GawkArray('argv', this.procinfo);
    [name, ...args].forEach((text, at) => argv.set(String(at), new UserInput(text)));
  }

  warn(message: string): void {
    this.complaints.warning(this.shownPlace(), message);
  }

  private shownPlace(): Place {
    return this.here;
  }

  position(): string {
    const record = this.memory.number('FNR');
    return record > 0 ? `(FILENAME=${this.memory.text('FILENAME')} FNR=${record}) ` : '';
  }

  get place(): Place { return this.here; }

  set place(place: Place) { this.here = place; }

  run(): number {
    try {
      this.runRules('BEGIN');
      const reads = this.program.rules.some(({ kind }) => kind !== 'BEGIN');
      if (reads) this.readInput();
    } catch (error) {
      this.requestExit(error);
    }
    if (this.program.rules.some(({ kind }) => kind === 'END')) {
      try {
        this.runRules('END');
      } catch (error) {
        this.requestExit(error);
      }
    }
    this.streams.closeEverything();
    return this.status;
  }

  private requestExit(error: unknown): void {
    if (!(error instanceof ExitRequest)) throw error;
    this.status = error.status;
  }

  private runRules(kind: RuleKind): void {
    this.currentRule = kind;
    for (const rule of this.program.rules) if (rule.kind === kind && rule.body !== null) this.execute(rule.body);
  }

  private readInput(): void {
    while (this.hasRecord()) {
      this.currentRule = 'Rule';
      try {
        for (const rule of this.program.rules) if (rule.kind === 'Rule') this.apply(rule);
      } catch (error) {
        if (error instanceof NextFile) this.leaveFile();
        else if (!(error instanceof NextRecord)) throw error;
      }
    }
  }

  private apply(rule: Rule): void {
    if (!this.selects(rule)) return;
    if (rule.body !== null) this.execute(rule.body);
    else this.sink.write('stdout', this.memory.recordText() + this.memory.recordEnd);
  }

  private selects(rule: Rule): boolean {
    if (rule.pattern === null) return true;
    this.here = rule.place;
    if (rule.until === null) return this.truth(rule.pattern);
    if (this.ranges.get(rule) !== true) {
      if (!this.truth(rule.pattern)) return false;
      this.ranges.set(rule, true);
    }
    if (this.truth(rule.until)) this.ranges.set(rule, false);
    return true;
  }

  private hasRecord(): boolean {
    const record = this.nextInput();
    if (record === null) return false;
    this.memory.setRecord(record.text);
    return true;
  }

  private nextInput(): GawkRecord | null {
    for (;;) {
      if (this.reader === null && !this.openNextFile()) return null;
      const record = this.reader?.next(this.memory.recordSeparator) ?? null;
      if (record !== null) {
        const { memory } = this;
        memory.setGlobal('NR', memory.number('NR') + 1);
        memory.setGlobal('FNR', memory.number('FNR') + 1);
        if (!this.options.traditional) memory.setGlobal('RT', record.terminator);
        return record;
      }
      this.leaveFile();
    }
  }

  private leaveFile(): void {
    this.reader = null;
    const rule = this.currentRule;
    this.runRules('ENDFILE');
    this.currentRule = rule;
  }

  private openNextFile(): boolean {
    if (this.inputIsOver) return false;
    const { memory } = this;
    const list = memory.global('ARGV').existingArray;
    while (this.argument < memory.number('ARGC')) {
      const at = this.argument++;
      const given = list?.get(String(at));
      const name = given === undefined || given instanceof GawkArray ? '' : memory.textOf(given);
      if (name === '') continue;
      if (!this.options.traditional) memory.setGlobal('ARGIND', at);
      if (this.options.assignmentsAllowed && this.assignArgument(name)) continue;
      this.hasReadFiles = true;
      memory.setGlobal('FILENAME', new UserInput(name));
      memory.setGlobal('FNR', 0);
      if (this.openFile(name)) return true;
    }
    this.inputIsOver = true;
    if (this.hasReadFiles) return false;
    this.hasReadFiles = true;
    memory.setGlobal('FILENAME', '-');
    this.reader = new RecordReader(this.host.standardInput);
    this.runBeginFile();
    return this.reader !== null || this.openNextFile();
  }

  private runBeginFile(hasOpened = true): void {
    const rule = this.currentRule;
    try {
      this.runRules('BEGINFILE');
    } catch (error) {
      if (!(error instanceof NextFile)) throw error;
      if (hasOpened) this.leaveFile();
      else this.reader = null;
    }
    this.currentRule = rule;
  }

  private openFile(name: string): boolean {
    const found = name === '-' || name === '/dev/stdin' || name === '/dev/fd/0' ? { text: this.host.standardInput } : this.host.read(name);
    const problem = 'problem' in found ? found.problem : null;
    this.recordError(problem);
    const watches = this.program.rules.some(({ kind }) => kind === 'BEGINFILE');
    this.reader = new RecordReader('text' in found ? found.text : '');
    if (watches) this.runBeginFile(problem === null);
    if (this.reader === null) return false;
    if (problem === null) return true;
    this.reader = null;
    if (problem === 'Is a directory') {
      this.warn(`command line argument \`${name}' is a directory: skipped`);
      return false;
    }
    throw new GawkFailure(`cannot open file \`${name}' for reading: ${problem}`);
  }

  recordError(problem: string | null): void {
    if (this.options.traditional) return;
    this.memory.setGlobal('ERRNO', problem ?? '');
    this.procinfo.set('errno', problem === null ? 0 : errnoNumberOfText(problem) ?? errnoNumber('EIO'));
  }

  assignArgument(argument: string, atStart = false): boolean {
    const equal = argument.indexOf('=');
    if (equal < 0) return false;
    const name = argument.slice(0, equal);
    if (!/^[A-Za-z_][A-Za-z0-9_:]*$/.test(name)) {
      if (atStart) throw new GawkFailure(`\`${name}' is not a legal variable name`);
      return false;
    }
    if (reservedWord(name, this.options) !== null) throw new GawkFailure(`cannot use gawk builtin \`${name}' as variable name`);
    if (!atStart && this.program.functions.has(name)) throw new GawkFailure(`cannot use function \`${name}' as variable name`);
    const text = argument.slice(equal + 1);
    const slot = this.memory.global(name.replace(/^awk::/, ''));
    if (!this.options.traditional && /^@\/.*\/$/s.test(text) && text.length > 2) this.memory.assign(slot, new TypedRegex(text.slice(2, -1)));
    else this.memory.assign(slot, new UserInput(unescaped(text, (message) => this.warn(message)), this.options.nonDecimal));
    return true;
  }

  private executeAll(body: readonly Statement[]): Flow {
    for (const statement of body) {
      const flow = this.execute(statement);
      if (flow !== Flow.Normal) return flow;
    }
    return Flow.Normal;
  }

  private repeat(body: Statement): Flow {
    const flow = this.execute(body);
    return flow === Flow.Continue ? Flow.Normal : flow;
  }

  private execute(statement: Statement): Flow {
    if ('place' in statement) this.here = statement.place;
    switch (statement.kind) {
      case 'expression': this.evaluate(statement.value); return Flow.Normal;
      case 'print': case 'printf': this.print(statement); return Flow.Normal;
      case 'block': return this.executeAll(statement.body);
      case 'if': return this.truth(statement.test) ? this.execute(statement.yes) : statement.no === null ? Flow.Normal : this.execute(statement.no);
      case 'while':
        while (this.truth(statement.test)) {
          const flow = this.repeat(statement.body);
          if (flow === Flow.Break) break;
          if (flow === Flow.Return) return flow;
        }
        return Flow.Normal;
      case 'do':
        do {
          const flow = this.repeat(statement.body);
          if (flow === Flow.Break) break;
          if (flow === Flow.Return) return flow;
        } while (this.truth(statement.test));
        return Flow.Normal;
      case 'for':
        if (statement.first !== null) this.execute(statement.first);
        while (statement.test === null || this.truth(statement.test)) {
          const flow = this.repeat(statement.body);
          if (flow === Flow.Break) break;
          if (flow === Flow.Return) return flow;
          if (statement.next !== null) this.execute(statement.next);
        }
        return Flow.Normal;
      case 'for-in': {
        const array = this.arrayOf(statement.array);
        const slot = this.slot(statement.variable);
        for (const key of arrayKeys(this, array, this.sortedIn())) {
          if (slot.existingArray !== null) throw new GawkFailure(`attempt to use array \`${slot.displayName}' in a scalar context`);
          this.memory.assign(slot, key);
          const flow = this.repeat(statement.body);
          if (flow === Flow.Break) break;
          if (flow === Flow.Return) return flow;
        }
        return Flow.Normal;
      }
      case 'switch': return this.choose(statement);
      case 'delete': this.remove(statement); return Flow.Normal;
      case 'break': return Flow.Break;
      case 'continue': return Flow.Continue;
      case 'next':
        if (this.currentRule !== 'Rule') throw new GawkFailure(`\`next' cannot be called from a \`${this.currentRule}' rule`);
        throw new NextRecord();
      case 'nextfile':
        if (this.currentRule !== 'Rule' && this.currentRule !== 'BEGINFILE') throw new GawkFailure(`\`nextfile' cannot be called from a \`${this.currentRule}' rule`);
        throw new NextFile();
      case 'exit':
        if (statement.value !== null) this.status = Math.trunc(numberOf(this.scalar(statement.value))) & 0xff;
        throw new ExitRequest(this.status);
      default:
        this.frames[this.frames.length - 1].result = statement.value === null ? UNASSIGNED : this.scalar(statement.value);
        return Flow.Return;
    }
  }

  private choose(statement: Extract<Statement, { kind: 'switch' }>): Flow {
    const value = this.scalar(statement.value);
    const chosen = statement.cases.findIndex(({ label }) => {
      if (label.kind === 'default') return false;
      if (label.value.kind === 'regex') return this.regexOf(label.value).matches(this.memory.textOf(value));
      const wanted = this.scalar(label.value);
      if (typeof wanted === 'number') return isNumeric(value) && numberOf(value) === wanted;
      return !(typeof value === 'number') && this.compare(value, wanted) === 0;
    });
    const start = chosen >= 0 ? chosen : statement.cases.findIndex(({ label }) => label.kind === 'default');
    if (start < 0) return Flow.Normal;
    for (const { body } of statement.cases.slice(start)) {
      const flow = this.executeAll(body);
      if (flow === Flow.Break) return Flow.Normal;
      if (flow !== Flow.Normal) return flow;
    }
    return Flow.Normal;
  }

  private remove({ name, subscripts }: Extract<Statement, { kind: 'delete' }>): void {
    let array = this.slotArray(name);
    if (subscripts === null) { array.clear(); return; }
    for (const [depth, group] of subscripts.entries()) {
      const key = this.subscript(group);
      if (depth === subscripts.length - 1) { array.delete(key); return; }
      const inner = array.get(key);
      if (inner === undefined) return;
      if (!(inner instanceof GawkArray)) throw new GawkFailure(`attempt to use scalar \`${this.elementName(array, key)}' as an array`);
      array = inner;
    }
  }

  private print({ kind, args, target }: Extract<Statement, { kind: 'print' | 'printf' }>): void {
    const { memory } = this;
    const name = target === null ? null : this.scalar(target.name);
    let text: string;
    if (kind === 'print') {
      text = (args.length === 0 ? memory.recordText() : args.map((argument) => memory.textOf(this.scalar(argument), memory.outputFormat)).join(memory.outputSeparator)) + memory.recordEnd;
    } else {
      if (args.length === 0) {
        if (this.options.traditional) return;
        throw new GawkFailure('printf: no arguments');
      }
      const values = args.map((argument) => this.scalar(argument));
      text = memory.formatted(memory.textOf(values[0]), values.slice(1));
    }
    if (target === null || name === null) this.sink.write('stdout', text);
    else this.send(target, memory.textOf(name), text, kind);
  }

  private send({ kind }: OutputTarget, name: string, text: string, statement: 'print' | 'printf'): void {
    const operator = { file: '>', append: '>>', pipe: '|', coprocess: '|&' }[kind];
    if (this.options.sandbox) throw new GawkFailure('redirection not allowed in sandbox mode');
    if (name === '') throw new GawkFailure(`expression for \`${operator}' redirection has null string value`);
    try {
      if (this.streams.print(name, kind, text) === 'closed') throw new GawkFailure(`${statement}: attempt to write to closed write end of two-way pipe`);
    } catch (error) {
      if (!(error instanceof RedirectionProblem)) throw error;
      if (!this.procinfo.has('NONFATAL') && !this.procinfo.has(`${name}${this.memory.subscriptSeparator}NONFATAL`)) throw new GawkFailure(`cannot redirect to \`${name}': ${error.reason}`);
      this.recordError(error.reason);
    }
  }

  private slot(name: string): Slot {
    return this.frames[this.frames.length - 1]?.slots.get(name) ?? this.memory.global(name);
  }

  private slotArray(name: string): GawkArray {
    const slot = this.slot(name);
    if (slot.holdsScalar || this.program.functions.has(name)) {
      const isParameter = this.frames[this.frames.length - 1]?.slots.has(name) === true;
      throw new GawkFailure(isParameter ? `attempt to use scalar parameter \`${name}' as an array` : `attempt to use scalar \`${name}' as an array`);
    }
    const array = slot.becomeArray();
    if (array === this.symbols) this.refreshSymbols();
    return array;
  }

  private refreshSymbols(): void {
    for (const [name, slot] of this.memory.globals) {
      if (name === SYMBOL_TABLE || name === FUNCTION_TABLE) continue;
      this.symbols.set(name, slot.existingArray ?? this.memory.read(slot));
    }
  }

  elementName(array: GawkArray, key: string): string {
    return `${this.arrayName(array)}["${key}"]`;
  }

  arrayName(array: GawkArray): string {
    return array.displayName;
  }

  subscript(parts: readonly Expression[]): string {
    const { memory } = this;
    return parts.map((part) => memory.textOf(this.scalar(part))).join(memory.subscriptSeparator);
  }

  arrayOf(expression: Expression): GawkArray {
    if (expression.kind === 'group') return this.arrayOf(expression.inner);
    if ('place' in expression) this.here = expression.place;
    if (expression.kind === 'var') return this.slotArray(expression.name);
    if (expression.kind !== 'index') throw new GawkFailure('attempt to use a scalar value as array');
    let array = this.slotArray(expression.name);
    for (const group of expression.subscripts) array = this.innerArray(array, this.subscript(group));
    return array;
  }

  private innerArray(array: GawkArray, key: string): GawkArray {
    const inner = array.get(key);
    if (inner instanceof GawkArray) return inner;
    if (inner !== undefined) throw new GawkFailure(`attempt to use scalar \`${this.elementName(array, key)}' as an array`);
    const made = new GawkArray(key, array);
    array.set(key, made);
    return made;
  }

  private element(target: Extract<Lvalue, { kind: 'index' }>): { readonly array: GawkArray; readonly key: string } {
    let array = this.slotArray(target.name);
    for (const group of target.subscripts.slice(0, -1)) array = this.innerArray(array, this.subscript(group));
    return { array, key: this.subscript(target.subscripts[target.subscripts.length - 1]) };
  }

  scalar(expression: Expression): Scalar {
    const value = this.evaluate(expression);
    if (value instanceof GawkArray) {
      const inner = expression.kind === 'group' ? expression.inner : expression;
      throw new GawkFailure(`attempt to use array \`${inner.kind === 'var' ? this.slot(inner.name).displayName : this.arrayName(value)}' in a scalar context`);
    }
    return value;
  }

  text(expression: Expression): string {
    return this.memory.textOf(this.scalar(expression));
  }

  number(expression: Expression): number {
    return numberOf(this.scalar(expression), this.options.nonDecimal);
  }

  truth(expression: Expression): boolean {
    return truthOf(this.scalar(expression));
  }

  regexOf(expression: Expression): GawkRegex {
    const inner = expression.kind === 'group' ? expression.inner : expression;
    if (inner.kind === 'regex') return this.compile(inner.text);
    return this.compile(this.text(expression));
  }

  compile(source: string): GawkRegex {
    return this.regexes.get(source, this.memory.ignoresCase);
  }

  slotValue(name: string): Value {
    const slot = this.slot(name);
    if (slot.existingArray !== null) return slot.existingArray;
    slot.noteRead();
    return this.memory.read(slot);
  }

  slotOf(name: string): Slot { return this.slot(name); }

  readTarget(target: Lvalue): Scalar {
    if (target.kind === 'var') {
      const value = this.slotValue(target.name);
      if (value instanceof GawkArray) throw new GawkFailure(`attempt to use array \`${this.slot(target.name).displayName}' in a scalar context`);
      return value;
    }
    if (target.kind === 'field') return this.memory.field(Math.trunc(this.number(target.index)));
    const { array, key } = this.element(target);
    return this.readElement(array, key);
  }

  private readElement(array: GawkArray, key: string): Scalar {
    const value = array.get(key);
    if (value === undefined) {
      array.set(key, UNASSIGNED);
      return UNASSIGNED;
    }
    if (value instanceof GawkArray) throw new GawkFailure(`attempt to use array \`${this.arrayName(value)}' in a scalar context`);
    return value;
  }

  reference(target: Lvalue): { get(): Scalar; set(value: Scalar): void } {
    const { memory } = this;
    this.here = target.place;
    if (target.kind === 'var') {
      const slot = this.slot(target.name);
      if (slot.existingArray !== null) throw new GawkFailure(`attempt to use array \`${slot.displayName}' in a scalar context`);
      if (this.program.functions.has(target.name) && !this.frames.some(({ slots }) => slots.has(target.name))) throw new GawkFailure(`attempt to use function \`${target.name}' in a scalar context`);
      slot.becomeScalar();
      return { get: () => memory.read(slot), set: (value) => memory.assign(slot, value) };
    }
    if (target.kind === 'field') {
      const index = Math.trunc(this.number(target.index));
      return { get: () => memory.field(index), set: (value) => memory.assignField(index, value) };
    }
    const { array, key } = this.element(target);
    if (array === this.functionNames) throw new GawkFailure('cannot assign to elements of FUNCTAB');
    if (array === this.symbols) {
      if (!memory.globals.has(key)) throw new GawkFailure('cannot assign to arbitrary elements of SYMTAB');
      const slot = memory.global(key);
      return { get: () => memory.read(slot), set: (value) => memory.assign(slot, value) };
    }
    const isGuarded = this.options.sandbox && array === this.argumentList;
    return {
      get: () => this.readElement(array, key),
      set: (value) => {
        if (isGuarded) this.guardArgument(value);
        array.set(key, value);
      },
    };
  }

  evaluate(expression: Expression): Value {
    const { memory } = this;
    switch (expression.kind) {
      case 'number': return expression.value;
      case 'string': return expression.value;
      case 'var':
        this.here = expression.place;
        return this.slotValue(expression.name);
      case 'field': return this.readTarget(expression);
      case 'index': {
        const { array, key } = this.element(expression);
        const value = array.get(key);
        return value instanceof GawkArray ? value : this.readElement(array, key);
      }
      case 'group': return this.evaluate(expression.inner);
      case 'regex': return expression.typed ? new TypedRegex(expression.text) : this.compile(expression.text).matches(memory.recordText()) ? 1 : 0;
      case 'assign': return this.assign(expression);
      case 'step': {
        const place = this.reference(expression.target);
        const before = numberOf(place.get(), this.options.nonDecimal);
        place.set(before + expression.by);
        return expression.prefix ? before + expression.by : before;
      }
      case 'condition': return this.evaluate(this.truth(expression.test) ? expression.yes : expression.no);
      case 'logical': {
        const left = this.truth(expression.left);
        if (expression.operator === '&&') return left && this.truth(expression.right) ? 1 : 0;
        return left || this.truth(expression.right) ? 1 : 0;
      }
      case 'not': return this.truth(expression.operand) ? 0 : 1;
      case 'sign': return expression.operator === '-' ? -this.number(expression.operand) : this.number(expression.operand);
      case 'match': {
        const text = this.text(expression.left);
        return this.regexOf(expression.right).matches(text) !== expression.negated ? 1 : 0;
      }
      case 'in': {
        const key = this.subscript(expression.subscripts);
        return this.arrayOf(expression.array).has(key) ? 1 : 0;
      }
      case 'compare': return this.compares(expression.operator, this.scalar(expression.left), this.scalar(expression.right)) ? 1 : 0;
      case 'concat': return expression.parts.map((part) => memory.textOf(this.scalar(part))).join('');
      case 'arithmetic': {
        const left = this.number(expression.left);
        return this.arithmetic(expression.operator, left, this.number(expression.right));
      }
      case 'getline': return this.getline(expression);
      case 'builtin': return runBuiltin(this, expression);
      default: return this.call(expression);
    }
  }

  private arithmetic(operator: string, left: number, right: number, assigns = false): number {
    switch (operator) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/':
        if (right === 0) throw new GawkFailure(assigns ? "division by zero attempted in `/='" : 'division by zero attempted');
        return left / right;
      case '%':
        if (right === 0) throw new GawkFailure(assigns ? "division by zero attempted in `%='" : "division by zero attempted in `%'");
        return left % right;
      default: return left ** right;
    }
  }

  private assign({ operator, target, value }: Extract<Expression, { kind: 'assign' }>): Scalar {
    if (operator === '=') {
      const assigned = this.scalar(value);
      this.reference(target).set(assigned);
      return assigned;
    }
    const right = this.number(value);
    const place = this.reference(target);
    const result = this.arithmetic(operator[0], numberOf(place.get(), this.options.nonDecimal), right, true);
    place.set(result);
    return result;
  }

  compare(left: Scalar, right: Scalar): number {
    if (isNumeric(left) && isNumeric(right)) {
      const [a, b] = [numberOf(left), numberOf(right)];
      return a < b ? -1 : a > b ? 1 : a === b ? 0 : Number.isNaN(a) ? (Number.isNaN(b) ? 0 : 1) : -1;
    }
    return this.compareText(this.memory.textOf(left), this.memory.textOf(right));
  }

  compareText(left: string, right: string): number {
    const [a, b] = this.memory.ignoresCase ? [left.toLowerCase(), right.toLowerCase()] : [left, right];
    return a < b ? -1 : a > b ? 1 : 0;
  }

  private compares(operator: string, left: Scalar, right: Scalar): boolean {
    if (isNumeric(left) && isNumeric(right) && (Number.isNaN(numberOf(left)) || Number.isNaN(numberOf(right)))) return operator === '!=';
    const order = this.compare(left, right);
    switch (operator) {
      case '<': return order < 0;
      case '<=': return order <= 0;
      case '==': return order === 0;
      case '!=': return order !== 0;
      case '>': return order > 0;
      default: return order >= 0;
    }
  }

  private getline({ into, from }: Extract<Expression, { kind: 'getline' }>): Scalar {
    if (from === null) {
      if (this.currentRule === 'BEGINFILE' || this.currentRule === 'ENDFILE') throw new GawkFailure(`non-redirected \`getline' invalid inside \`${this.currentRule}' rule`);
      const place = into === null ? null : this.reference(into);
      const record = this.nextInput();
      if (record === null) return 0;
      if (place === null) this.memory.setRecord(record.text);
      else place.set(new UserInput(record.text, this.options.nonDecimal));
      return 1;
    }
    const name = this.text(from.name);
    const operator = from.kind === 'file' ? '<' : from.kind === 'command' ? '|' : '|&';
    if (this.options.sandbox) throw new GawkFailure('redirection not allowed in sandbox mode');
    if (name === '') throw new GawkFailure(`expression for \`${operator}' redirection has null string value`);
    const place = into === null ? null : this.reference(into);
    let record: GawkRecord | null | 'closed';
    try {
      record = this.streams.read(name, from.kind, this.memory.recordSeparator);
    } catch (error) {
      if (!(error instanceof RedirectionProblem)) throw error;
      this.recordError(error.reason);
      return -1;
    }
    if (record === 'closed') throw new GawkFailure('getline: attempt to read from closed read end of two-way pipe');
    if (record === null) return 0;
    if (!this.options.traditional) this.memory.setGlobal('RT', record.terminator);
    if (place === null) {
      this.memory.setRecord(record.text);
      if (from.kind !== 'file') this.memory.setGlobal('NR', this.memory.number('NR') + 1);
    } else {
      place.set(new UserInput(record.text, this.options.nonDecimal));
      if (from.kind !== 'file') this.memory.setGlobal('NR', this.memory.number('NR') + 1);
    }
    return 1;
  }

  sortedIn(): string | null {
    const wanted = this.options.posix || this.options.traditional ? undefined : this.procinfo.get('sorted_in');
    return wanted === undefined || wanted instanceof GawkArray ? null : this.memory.textOf(wanted);
  }

  private call({ name, args, indirect, place }: Extract<Expression, { kind: 'call' }>): Value {
    let wanted = name;
    if (indirect) {
      const value = this.slotValue(name);
      if (value instanceof GawkArray) throw new GawkFailure('indirect function call requires a simple scalar value');
      wanted = this.memory.textOf(value).replace(/^awk::/, '');
      if (!this.program.functions.has(wanted) && reservedWord(wanted, this.options)?.class.match(/^(builtin|length)$/)) {
        if ((wanted === 'sub' || wanted === 'gsub') && args.length !== 2) throw new GawkFailure(`${wanted}: can be called indirectly only with two arguments`);
        if ((wanted === 'split' || wanted === 'patsplit') && args.length < 2) throw new GawkFailure(`indirect call to ${wanted} requires at least two arguments`);
        return runBuiltin(this, { kind: 'builtin', name: wanted, args, place });
      }
    }
    const called = this.program.functions.get(wanted);
    this.here = place;
    if (called === undefined && Object.prototype.hasOwnProperty.call(this.natives, wanted)) return this.natives[wanted](this, args.map((argument) => this.scalar(argument)));
    if (called === undefined) throw new GawkFailure(indirect ? (this.memory.globals.has(wanted) ? `function called indirectly through \`${name}' does not exist` : `\`${wanted}' is not a function, so it cannot be called indirectly`) : `function \`${wanted}' not defined`);
    const given = args.map((argument, at) => this.argumentSlot(argument, called.parameters[at] ?? ''));
    this.here = place;
    if (args.length > called.parameters.length) this.warn(`function \`${wanted}' called with more arguments than declared`);
    return this.invoke(called, given, place);
  }

  private argumentSlot(argument: Expression, name: string): Slot {
    if (argument.kind === 'var') {
      const slot = this.slot(argument.name);
      if (slot.scalar === null) return new Slot(name, slot);
    }
    const value = this.evaluate(argument);
    return value instanceof GawkArray ? new Slot(name, value) : Slot.holding(name, value);
  }

  invoke(called: UserFunction, given: readonly Slot[], place: Place): Scalar {
    if (this.frames.length > MAXIMUM_DEPTH) throw new GawkFailure('function call nesting too deep');
    const frame: Frame = { name: called.name, slots: new Map(called.parameters.map((name, at) => [name, given[at] ?? new Slot(name)])), result: UNASSIGNED };
    this.frames.push(frame);
    try {
      this.execute(called.body);
    } finally {
      this.frames.pop();
    }
    this.here = place;
    return frame.result;
  }
}
