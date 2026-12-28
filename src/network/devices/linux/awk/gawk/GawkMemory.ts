import type { Place } from './GawkAst';
import { GawkArray } from './GawkArray';
import { splitBlanks, splitByContent, splitByRegex, splitByWidths, splitCharacters, splitOn, readFieldWidths, WidthProblem, type Splitter } from './GawkFields';
import { FormatFailure, formatText, type FormatContext } from './GawkFormat';
import type { RegexCache } from './GawkRegex';
import type { RecordSeparator } from './GawkStreams';
import { NULL_FIELD, TypedRegex, UNASSIGNED, Unassigned, UserInput, integerText, magicText, numberOf, truthOf, type Scalar } from './GawkValues';

export class GawkFailure extends Error {
  constructor(message: string, readonly place: Place | null = null) {
    super(message);
  }
}

export class Slot {
  array: GawkArray | null = null;
  scalar: Scalar | null = null;

  constructor(readonly name: string, private readonly origin: Slot | GawkArray | null = null) {}

  static holding(name: string, value: Scalar | GawkArray): Slot {
    const slot = new Slot(name);
    if (value instanceof GawkArray) slot.array = value;
    else slot.scalar = value;
    return slot;
  }

  get isUntyped(): boolean {
    return this.existingArray === null && this.scalar === null;
  }

  get existingArray(): GawkArray | null {
    if (this.array !== null || this.scalar !== null) return this.array;
    return this.origin instanceof GawkArray ? this.origin : this.origin?.existingArray ?? null;
  }

  private get root(): Slot {
    return this.origin instanceof Slot ? this.origin.root : this;
  }

  get holdsScalar(): boolean {
    return this.scalar !== null || (this.array === null && this.root.scalar !== null);
  }

  noteRead(): void {
    const { root } = this;
    if (root.scalar === null && root.array === null) root.scalar = UNASSIGNED;
    else if (this.array === null) this.scalar ??= UNASSIGNED;
  }

  becomeScalar(): void {
    this.scalar ??= UNASSIGNED;
    this.root.scalar ??= UNASSIGNED;
  }

  get displayName(): string {
    if (this.array !== null) return this.array.displayName;
    const names = [this.name];
    let at = this.origin;
    while (at instanceof Slot && at.array === null && at.origin !== null) {
      names.push(at.name);
      at = at.origin;
    }
    const last = at instanceof Slot ? at.array?.displayName ?? at.name : at?.displayName;
    if (last !== undefined) names.push(last);
    return names.length === 1 ? names[0] : `${names[0]} (${names.slice(1).map((name) => `from ${name}`).join(', ')})`;
  }

  becomeArray(): GawkArray {
    const existing = this.existingArray;
    if (existing !== null) return existing;
    if (this.origin instanceof Slot) return this.origin.becomeArray();
    this.array = new GawkArray(this.name);
    return this.array;
  }
}

type FieldMode = 'FS' | 'FIELDWIDTHS' | 'FPAT';

const DEFAULTS: Readonly<Record<string, Scalar>> = {
  BINMODE: 0, CONVFMT: '%.6g', ERRNO: '', FIELDWIDTHS: '', FILENAME: '', FNR: 0, FS: ' ', FPAT: '[^[:space:]]+', IGNORECASE: 0, LINT: 0, PREC: 53, NR: 0, OFMT: '%.6g', OFS: ' ', ORS: '\n',
  ARGIND: 0, NF: 0, RLENGTH: 0, ROUNDMODE: 'N', RS: '\n', RSTART: 0, RT: '', SUBSEP: '\x1c', TEXTDOMAIN: 'messages',
};

export interface MemoryOptions {
  readonly traditional: boolean;
  readonly posix: boolean;
  readonly nonDecimal: boolean;
  readonly thousands: string;
}

export class GawkMemory implements FormatContext {
  readonly globals = new Map<string, Slot>();
  readonly nonDecimal: boolean;
  readonly thousands: string;
  ignoresCase = false;
  outputFormat = '%.6g';
  outputSeparator = ' ';
  recordEnd = '\n';
  subscriptSeparator = '\x1c';
  private conversion = '%.6g';
  private record = '';
  private wholeRecord: Scalar | null = NULL_FIELD;
  private recordIsStale = false;
  private fields: Scalar[] | null = [];
  private count = 0;
  private mode: FieldMode = 'FS';
  private splitter: Splitter = splitBlanks;
  private readonly onModeChange: (mode: FieldMode) => void;

  constructor(readonly options: MemoryOptions, readonly regexes: RegexCache, onModeChange: (mode: FieldMode) => void) {
    this.nonDecimal = options.nonDecimal;
    this.thousands = options.thousands;
    this.onModeChange = onModeChange;
    for (const [name, value] of Object.entries(DEFAULTS)) this.globals.set(name, Slot.holding(name, value));
  }

  text(name: string): string {
    return this.textOf(this.globals.get(name)?.scalar ?? '');
  }

  number(name: string): number {
    return numberOf(this.globals.get(name)?.scalar ?? 0);
  }

  textOf(value: Scalar, format = this.conversion): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return this.numberText(value, format);
    if (value instanceof UserInput || value instanceof TypedRegex) return value.text;
    return '';
  }

  private numberText(value: number, format: string): string {
    if (Number.isInteger(value)) return integerText(value);
    const special = magicText(value);
    if (special !== null) return special;
    if (format === '%d' || format === '%i') return integerText(Math.trunc(value));
    return this.formatted(format, [value]);
  }

  formatted(format: string, args: readonly Scalar[]): string {
    try {
      return formatText(format, args, this);
    } catch (error) {
      if (error instanceof FormatFailure) throw new GawkFailure(error.message);
      throw error;
    }
  }

  global(name: string): Slot {
    const known = this.globals.get(name);
    if (known !== undefined) return known;
    const made = new Slot(name);
    this.globals.set(name, made);
    return made;
  }

  read(slot: Slot): Scalar {
    if (slot.name === 'NF' && slot === this.globals.get('NF')) return this.fieldCount;
    return slot.scalar ?? UNASSIGNED;
  }

  assign(slot: Slot, value: Scalar): void {
    slot.scalar = value;
    if (slot === this.globals.get(slot.name)) this.changed(slot.name, value);
  }

  setGlobal(name: string, value: Scalar): void {
    this.assign(this.global(name), value);
  }

  private changed(name: string, value: Scalar): void {
    switch (name) {
      case 'CONVFMT': this.conversion = this.textOf(value); break;
      case 'OFMT': this.outputFormat = this.textOf(value); break;
      case 'OFS':
        this.freshen();
        this.outputSeparator = this.textOf(value);
        break;
      case 'ORS': this.recordEnd = this.textOf(value); break;
      case 'SUBSEP': this.subscriptSeparator = this.textOf(value); break;
      case 'NF': this.resize(Math.trunc(numberOf(value))); break;
      case 'IGNORECASE': if (!this.options.traditional) { this.ignoresCase = truthOf(value); this.chooseSplitter(); } break;
      case 'FS': this.split(); this.mode = 'FS'; this.chooseSplitter(); break;
      case 'RS': if (this.mode === 'FS') { this.split(); this.chooseSplitter(); } break;
      case 'FIELDWIDTHS': case 'FPAT':
        if (this.options.traditional) break;
        this.split();
        this.mode = name;
        this.chooseSplitter();
        break;
      default:
    }
  }

  private chooseSplitter(): void {
    this.onModeChange(this.mode);
    if (this.mode === 'FPAT') this.splitter = splitByContent(this.regexes.get(this.text('FPAT'), this.ignoresCase));
    else if (this.mode === 'FIELDWIDTHS') {
      try {
        this.splitter = splitByWidths(readFieldWidths(this.text('FIELDWIDTHS')));
      } catch (error) {
        if (error instanceof WidthProblem) throw new GawkFailure(error.message);
        throw error;
      }
    } else this.splitter = this.separatorSplitter(this.globals.get('FS')?.scalar ?? ' ');
  }

  private separatorSplitter(value: Scalar): Splitter {
    const text = this.textOf(value);
    const newlineToo = this.text('RS') === '';
    if (text === '') return this.options.traditional ? (whole) => ({ fields: whole === '' ? [] : [whole], separators: [] }) : splitCharacters;
    if (text.length > 1 || value instanceof TypedRegex) return splitByRegex(this.regexes.get(text, this.ignoresCase));
    if (text === ' ') return newlineToo ? splitByRegex(this.regexes.get('[ \t\n]+', false), true) : splitBlanks;
    if (newlineToo && text !== '\n') return splitByRegex(this.regexes.get(text === '\\' ? '[\\\\\n]' : `[${text}\n]`, false));
    return splitOn(text);
  }

  splitterFor(separator: Scalar | null, isConstant: boolean): Splitter {
    if (separator === null) {
      return this.mode === 'FS' && this.text('RS') !== '' ? this.splitter : this.separatorSplitterWithoutNewline(this.globals.get('FS')?.scalar ?? ' ');
    }
    const text = this.textOf(separator);
    if (text === '') return splitCharacters;
    if (text.length === 1 && !isConstant && !(separator instanceof TypedRegex)) return text === ' ' ? splitBlanks : splitOn(text);
    return splitByRegex(this.regexes.get(text, this.ignoresCase));
  }

  contentSplitter(pattern: string): Splitter {
    return splitByContent(this.regexes.get(pattern, this.ignoresCase));
  }

  private separatorSplitterWithoutNewline(value: Scalar): Splitter {
    const text = this.textOf(value);
    if (text === '') return splitCharacters;
    if (text === ' ') return splitBlanks;
    return text.length === 1 ? splitOn(text) : splitByRegex(this.regexes.get(text, this.ignoresCase));
  }

  get recordSeparator(): RecordSeparator {
    const slot = this.globals.get('RS')?.scalar ?? '\n';
    const text = this.textOf(slot);
    if (text === '') return { kind: 'paragraph' };
    if ((text.length === 1 && !(this.ignoresCase && /[A-Za-z]/.test(text)) && !(slot instanceof TypedRegex)) || this.options.traditional) return { kind: 'character', character: text[0] };
    return { kind: 'regex', regex: this.regexes.get(text, this.ignoresCase) };
  }

  setRecord(text: string, value: Scalar | null = null): void {
    this.record = text;
    this.wholeRecord = value;
    this.recordIsStale = false;
    this.fields = null;
  }

  private split(): Scalar[] {
    if (this.fields === null) {
      this.fields = this.splitter(this.record).fields.map((field) => new UserInput(field, this.nonDecimal));
      this.count = this.fields.length;
    }
    return this.fields;
  }

  private freshen(): void {
    if (!this.recordIsStale) return;
    this.record = (this.fields ?? []).slice(0, this.count).map((field) => this.textOf(field)).join(this.outputSeparator);
    this.wholeRecord = null;
    this.recordIsStale = false;
  }

  get fieldCount(): number {
    this.split();
    return this.count;
  }

  private resize(count: number): void {
    if (count < 0) throw new GawkFailure('NF set to negative value');
    const fields = this.split();
    while (fields.length < count) fields.push(NULL_FIELD);
    fields.length = count;
    this.count = count;
    this.recordIsStale = true;
  }

  field(index: number): Scalar {
    if (index < 0) throw new GawkFailure(`attempt to access field ${index}`);
    if (index === 0) {
      this.freshen();
      return this.wholeRecord ?? new UserInput(this.record, this.nonDecimal);
    }
    return this.split()[index - 1] ?? NULL_FIELD;
  }

  recordText(): string {
    this.freshen();
    return this.record;
  }

  assignField(index: number, value: Scalar): void {
    if (index < 0) throw new GawkFailure(`attempt to access field ${index}`);
    if (index === 0) { this.setRecord(this.textOf(value), value); return; }
    const fields = this.split();
    if (index > this.count) this.resize(index);
    fields[index - 1] = value === NULL_FIELD ? '' : value;
    this.recordIsStale = true;
  }
}
