import type { Expression, Lvalue } from './GawkAst';
import { GawkArray } from './GawkArray';
import type { GawkInterpreter } from './GawkInterpreter';
import { GawkFailure } from './GawkMemory';
import type { GawkRegex } from './GawkRegex';
import { sortedElements } from './GawkSorting';
import { TypedRegex, UNASSIGNED, Unassigned, UserInput, isNumeric, leadingNumber, nonDecimalPrefix, numberOf, truthOf, type Scalar, type Value } from './GawkValues';

type Call = Extract<Expression, { kind: 'builtin' }>;
type Builtin = (machine: GawkInterpreter, args: readonly Expression[], name: string) => Value;

const FRACTION_BITS = 53n;
const WORD_MASK = (1n << 64n) - 1n;
const LOCALE_DIRECTORY = '/usr/share/locale';
const SIGNAL_STATUS_BASE = 256;
const SURROGATES = /[\ud800-\udfff]/;

const characters = (text: string): readonly string[] | string => (SURROGATES.test(text) ? Array.from(text) : text);
const lengthOf = (text: string): number => characters(text).length;
const sliceOf = (text: string, from: number, to: number): string => {
  const units = characters(text);
  return typeof units === 'string' ? units.slice(from, to) : units.slice(from, to).join('');
};
const characterOffset = (text: string, offset: number): number => lengthOf(text.slice(0, offset));

function arrayArgument(machine: GawkInterpreter, argument: Expression, complaint: string): GawkArray {
  const inner = argument.kind === 'group' ? argument.inner : argument;
  if (inner.kind === 'var') {
    const value = machine.slotOf(inner.name);
    if (value.existingArray === null && !value.isUntyped) throw new GawkFailure(complaint);
    return machine.arrayOf(inner);
  }
  if (inner.kind !== 'index') throw new GawkFailure(complaint);
  return machine.arrayOf(inner);
}

function warnNegative(machine: GawkInterpreter, name: string, value: number): void {
  if (value < 0) machine.warn(`${name}: received negative argument ${machine.memory.formatted('%g', [value])}`);
}

const mathematics = (compute: (value: number) => number, check?: (machine: GawkInterpreter, name: string, value: number, result: number) => void): Builtin => (machine, args, name) => {
  const value = machine.number(args[0]);
  const result = compute(value);
  check?.(machine, name, value, result);
  return result;
};

function representable(value: bigint): number {
  if (value === 0n) return 0;
  let trailing = 0n;
  while (((value >> trailing) & 1n) === 0n) trailing++;
  return Number(value & ((1n << (trailing + FRACTION_BITS)) - 1n));
}

const bits = (value: number): bigint => (Number.isFinite(value) ? BigInt(Math.trunc(value)) & WORD_MASK : 0n);

const bitwise = (combine: (left: bigint, right: bigint) => bigint): Builtin => (machine, args, name) => {
  if (args.length < 2) throw new GawkFailure(`${name}: called with less than two arguments`);
  const values = args.map((argument) => machine.number(argument));
  for (let at = values.length - 1; at >= 0; at--) {
    if (values[at] < 0) throw new GawkFailure(`${name}: argument ${at + 1} negative value ${machine.memory.formatted('%g', [values[at]])} is not allowed`);
  }
  return representable(values.map(bits).reduce(combine));
};

const shift = (move: (value: bigint, by: bigint) => bigint): Builtin => (machine, args, name) => {
  const [value, by] = [machine.number(args[0]), machine.number(args[1])];
  if (value < 0 || by < 0) throw new GawkFailure(`${name}(${machine.memory.formatted('%f, %f', [value, by])}): negative values are not allowed`);
  return representable(move(bits(value), bits(by) % 64n) & WORD_MASK);
};

function complement(machine: GawkInterpreter, args: readonly Expression[]): number {
  const value = machine.number(args[0]);
  if (value < 0) throw new GawkFailure(`compl(${machine.memory.formatted('%f', [value])}): negative value is not allowed`);
  return representable(~bits(value) & WORD_MASK);
}

const mapped = (convert: (character: string) => string): Builtin => (machine, args) => Array.from(machine.text(args[0]), (character) => {
  const converted = convert(character);
  return Array.from(converted).length === 1 ? converted : character;
}).join('');

function substring(machine: GawkInterpreter, args: readonly Expression[]): string {
  const text = machine.text(args[0]);
  const wantedStart = machine.number(args[1]);
  const wantedLength = args.length === 3 ? machine.number(args[2]) : Infinity;
  if (!(wantedLength >= 1)) return '';
  const start = Math.trunc((wantedStart >= 1 ? wantedStart : 1) - 1);
  return sliceOf(text, start, start + Math.trunc(wantedLength));
}

function indexOf(machine: GawkInterpreter, args: readonly Expression[]): number {
  const [text, sought] = [machine.text(args[0]), machine.text(args[1])];
  if (sought === '') return 1;
  const at = machine.memory.ignoresCase ? text.toLowerCase().indexOf(sought.toLowerCase()) : text.indexOf(sought);
  return at < 0 ? 0 : characterOffset(text, at) + 1;
}

function measure(machine: GawkInterpreter, args: readonly Expression[]): number {
  if (args.length === 0) return lengthOf(machine.memory.recordText());
  const value = machine.evaluate(args[0]);
  if (!(value instanceof GawkArray)) return lengthOf(machine.memory.textOf(value));
  if (machine.isPosix) throw new GawkFailure('length: received array argument');
  return value.size;
}

function findMatch(machine: GawkInterpreter, args: readonly Expression[]): number {
  const text = machine.text(args[0]);
  const regex = machine.regexOf(args[1]);
  const groups = args.length === 3 ? arrayArgument(machine, args[2], 'match: third argument is not an array') : null;
  groups?.clear();
  const found = regex.search(text);
  const { memory } = machine;
  if (found === null) {
    memory.setGlobal('RSTART', 0);
    memory.setGlobal('RLENGTH', -1);
    return 0;
  }
  const start = characterOffset(text, found.index) + 1;
  [[found.index, found.end] as const, ...found.groups].forEach((group, at) => {
    if (groups === null || group === null) return;
    const inside = text.slice(group[0], group[1]);
    groups.set(String(at), new UserInput(inside));
    groups.set(`${at}${memory.subscriptSeparator}start`, characterOffset(text, group[0]) + 1);
    groups.set(`${at}${memory.subscriptSeparator}length`, lengthOf(inside));
  });
  memory.setGlobal('RSTART', start);
  memory.setGlobal('RLENGTH', lengthOf(text.slice(found.index, found.end)));
  return start;
}

type Expansion = (matched: string, groups: readonly (readonly [number, number] | null)[], text: string) => string;

function expandSub(replacement: string, posix: boolean): Expansion {
  const pieces: (string | null)[] = [];
  for (let at = 0; at < replacement.length; at++) {
    const rest = replacement.slice(at);
    if (rest[0] === '&') pieces.push(null);
    else if (rest[0] !== '\\') pieces.push(rest[0]);
    else if (posix) {
      if (rest[1] === '&' || rest[1] === '\\') at++;
      pieces.push(replacement[at]);
    } else if (rest.startsWith('\\\\\\&') || rest.startsWith('\\\\\\\\')) {
      pieces.push('\\', rest[3]);
      at += 3;
    } else if (rest.startsWith('\\\\&')) {
      pieces.push('\\', null);
      at += 2;
    } else if (rest[1] === '&') {
      pieces.push('&');
      at++;
    } else pieces.push('\\');
  }
  return (matched) => pieces.map((piece) => piece ?? matched).join('');
}

function expandGensub(replacement: string): Expansion {
  const pieces: (string | number)[] = [];
  for (let at = 0; at < replacement.length; at++) {
    if (replacement[at] === '&') pieces.push(0);
    else if (replacement[at] !== '\\') pieces.push(replacement[at]);
    else {
      at++;
      const letter = replacement[at] ?? '';
      pieces.push(/^\d$/.test(letter) ? Number(letter) : letter);
    }
  }
  return (_matched, groups, text) => pieces.map((piece) => {
    if (typeof piece === 'string') return piece;
    const group = groups[piece] ?? null;
    return group === null ? '' : text.slice(group[0], group[1]);
  }).join('');
}

function substitute(text: string, regex: GawkRegex, expansion: Expansion, wanted: number): { readonly text: string; readonly count: number } {
  let found = regex.search(text);
  if (found === null) return { text, count: 0 };
  let out = '';
  let at = 0;
  let count = 0;
  let followsReplacement = false;
  for (let current = 1; found !== null; current++) {
    count++;
    const isEmpty = found.index === found.end;
    const matched = text.slice(found.index, found.end);
    out += text.slice(at, found.index);
    if (wanted < 0 || current === wanted) {
      if (isEmpty && followsReplacement && found.index === at) {
        followsReplacement = false;
        count--;
      } else {
        out += expansion(matched, [[found.index, found.end], ...found.groups], text);
        if (!isEmpty) followsReplacement = true;
      }
    } else out += matched;
    at = found.end;
    let hasAdvanced = !isEmpty;
    if (isEmpty && at < text.length) {
      const step = text.codePointAt(at)! > 0xffff ? 2 : 1;
      out += text.slice(at, at + step);
      at += step;
      hasAdvanced = true;
    }
    if ((wanted >= 0 && current >= wanted) || (at >= text.length && !hasAdvanced)) break;
    found = regex.search(text, at, at > 0);
  }
  return { text: out + text.slice(at), count };
}

const replacing = (everywhere: boolean): Builtin => (machine, args) => {
  const regex = machine.regexOf(args[0]);
  const expansion = expandSub(machine.text(args[1]), machine.isPosix);
  const wanted = args.length === 3 ? (args[2].kind === 'group' ? args[2].inner : args[2]) : null;
  const isPlace = wanted === null || wanted.kind === 'var' || wanted.kind === 'index' || wanted.kind === 'field';
  const place = isPlace ? machine.reference((wanted ?? { kind: 'field', index: { kind: 'number', value: 0, text: '0' }, place: machine.place }) as Lvalue) : null;
  const before = place === null ? machine.text(wanted as Expression) : machine.memory.textOf(place.get());
  const { text, count } = substitute(before, regex, expansion, everywhere ? -1 : 1);
  if (count > 0) place?.set(text);
  return count;
};

function gensub(machine: GawkInterpreter, args: readonly Expression[]): string {
  const regex = machine.regexOf(args[0]);
  const expansion = expandGensub(machine.text(args[1]));
  const which = machine.scalar(args[2]);
  const target = args.length === 4 ? machine.text(args[3]) : machine.memory.recordText();
  const shown = machine.memory.textOf(which);
  if (typeof which !== 'number' && /^[gG]/.test(shown)) return substitute(target, regex, expansion, -1).text;
  const wanted = numberOf(which);
  if (wanted <= 0) machine.warn(`gensub: third argument \`${shown}' treated as 1`);
  return substitute(target, regex, expansion, wanted < 1 ? 1 : Math.trunc(wanted)).text;
}

function distinctTables(name: string, table: GawkArray, separators: GawkArray | null): void {
  if (separators === null) return;
  if (separators === table) throw new GawkFailure(`${name}: cannot use the same array for second and fourth args`);
  if (separators.isInside(table)) throw new GawkFailure(`${name}: cannot use a subarray of second arg for fourth arg`);
  if (table.isInside(separators)) throw new GawkFailure(`${name}: cannot use a subarray of fourth arg for second arg`);
  separators.clear();
}

function fill(machine: GawkInterpreter, table: GawkArray, separators: GawkArray | null, pieces: { readonly fields: readonly string[]; readonly separators: readonly (string | null)[] }): number {
  pieces.fields.forEach((field, at) => table.set(String(at + 1), new UserInput(field, machine.memory.nonDecimal)));
  pieces.separators.forEach((separator, at) => { if (separator !== null) separators?.set(String(at), separator); });
  return pieces.fields.length;
}

function split(machine: GawkInterpreter, args: readonly Expression[]): number {
  if (args.length === 4 && (machine.isTraditional || machine.isPosix)) throw new GawkFailure('split: fourth argument is a gawk extension');
  const text = machine.text(args[0]);
  const table = arrayArgument(machine, args[1], 'split: second argument is not an array');
  const given = args[2] === undefined ? null : args[2].kind === 'regex' ? new TypedRegex(args[2].text) : machine.scalar(args[2]);
  const separators = args.length === 4 ? arrayArgument(machine, args[3], 'split: fourth argument is not an array') : null;
  distinctTables('split', table, separators);
  table.clear();
  return text === '' ? 0 : fill(machine, table, separators, machine.memory.splitterFor(given, args[2]?.kind === 'regex')(text));
}

function patsplit(machine: GawkInterpreter, args: readonly Expression[]): number {
  const text = machine.text(args[0]);
  const table = arrayArgument(machine, args[1], 'patsplit: second argument is not an array');
  const pattern = args[2] === undefined ? machine.memory.text('FPAT') : args[2].kind === 'regex' ? args[2].text : machine.text(args[2]);
  if (pattern === '') throw new GawkFailure('patsplit: third argument must be non-null');
  const separators = args.length === 4 ? arrayArgument(machine, args[3], 'patsplit: fourth argument is not an array') : null;
  distinctTables('patsplit', table, separators);
  table.clear();
  return text === '' ? 0 : fill(machine, table, separators, machine.memory.contentSplitter(pattern)(text));
}

function copied(value: Value, name: string, parent: GawkArray): Value {
  if (!(value instanceof GawkArray)) return value;
  const copy = new GawkArray(name, parent);
  for (const key of value.keys()) copy.set(key, copied(value.get(key) ?? UNASSIGNED, key, copy));
  return copy;
}

const sorting = (byValue: boolean): Builtin => (machine, args, name) => {
  const table = arrayArgument(machine, args[0], `${name}: first argument is not an array`);
  if (table.parent === null && (table.name === 'SYMTAB' || table.name === 'FUNCTAB')) throw new GawkFailure(`${name}: first argument cannot be ${table.name}`);
  const destination = args.length >= 2 ? arrayArgument(machine, args[1], `${name}: second argument is not an array`) : table;
  if (destination.isInside(table)) throw new GawkFailure(`${name}: cannot use a subarray of first argument for second argument`);
  if (table.isInside(destination)) throw new GawkFailure(`${name}: cannot use a subarray of second argument for first argument`);
  const order = args.length === 3 ? machine.text(args[2]) : '';
  const elements = sortedElements(machine, table, order === '' ? (byValue ? '@val_type_asc' : '@ind_str_asc') : order);
  const sorted = elements.map(({ key, value }, at) => (byValue ? copied(value, String(at + 1), destination) : key));
  destination.clear();
  sorted.forEach((value, at) => destination.set(String(at + 1), value));
  return sorted.length;
};

function closing(machine: GawkInterpreter, args: readonly Expression[]): number {
  const name = machine.text(args[0]);
  const end = args.length === 2 ? machine.text(args[1]).toLowerCase() : 'all';
  if (args.length === 2 && end !== 'to' && end !== 'from') throw new GawkFailure("close: second argument must be `to' or `from'");
  const status = machine.streams.close(name, end as 'all' | 'to' | 'from');
  if (status === null) {
    if (!machine.isTraditional) machine.memory.setGlobal('ERRNO', 'close of redirection that was never opened');
    return -1;
  }
  return machine.isPosix ? 0 : status;
}

function flushing(machine: GawkInterpreter, args: readonly Expression[]): number {
  const name = args.length === 0 ? '' : machine.text(args[0]);
  if (name === '') { machine.streams.flush(); return 0; }
  switch (machine.streams.flush(name)) {
    case 'flushed': return 0;
    case 'closed':
      machine.warn(`fflush: cannot flush: two-way pipe \`${name}' has closed write end`);
      return -1;
    case 'input':
      machine.warn(`fflush: cannot flush: file \`${name}' opened for reading, not writing`);
      return -1;
    default:
      if (/^\/dev\/(stdout|stderr)$/.test(name)) return 0;
      machine.warn(`fflush: \`${name}' is not an open file, pipe or co-process`);
      return -1;
  }
}

function system(machine: GawkInterpreter, args: readonly Expression[]): number {
  if (machine.isSandboxed) throw new GawkFailure("'system' function not allowed in sandbox mode");
  const command = machine.text(args[0]);
  if (command === '') { machine.streams.flush(); return 0; }
  const status = machine.streams.runCommand(command, null);
  return machine.isPosix ? status * SIGNAL_STATUS_BASE : status;
}

function toNumber(machine: GawkInterpreter, args: readonly Expression[]): number {
  const value = machine.scalar(args[0]);
  if (isNumeric(value)) return numberOf(value);
  const text = machine.memory.textOf(value);
  const found = /^0[0-7]*[.eE]/.test(text) ? null : nonDecimalPrefix(text);
  return found?.value ?? leadingNumber(text);
}

function reseed(machine: GawkInterpreter, args: readonly Expression[]): number {
  const seed = args.length === 0 ? Math.floor(machine.host.nowMs() / 1000) : Math.trunc(machine.number(args[0]));
  return machine.reseed(seed);
}

function makeTime(machine: GawkInterpreter, args: readonly Expression[]): number {
  const text = machine.text(args[0]);
  const utc = args.length === 2 && machine.truth(args[1]);
  const fields = /^\s*([+-]?\d+)\s+([+-]?\d+)\s+([+-]?\d+)\s+([+-]?\d+)\s+([+-]?\d+)\s+([+-]?\d+)(?:\s+([+-]?\d+))?/.exec(text);
  if (fields === null) return -1;
  const [year, month, day, hour, minute, second] = fields.slice(1, 7).map(Number);
  return machine.host.localEpoch(year, month, day, hour, minute, second, fields[7] === undefined ? -1 : Number(fields[7]), utc);
}

function formatTime(machine: GawkInterpreter, args: readonly Expression[]): string {
  const chosen = machine.timeFormat;
  const format = args.length > 0 ? machine.text(args[0]) : chosen;
  if (format === '') return '';
  const at = args.length >= 2 ? Math.trunc(machine.number(args[1])) : Math.floor(machine.host.nowMs() / 1000);
  const utc = args.length === 3 && truthOf(machine.scalar(args[2]));
  return Number.isFinite(at) ? machine.host.formatTime(format, at, utc) : '';
}

function untypedName(machine: GawkInterpreter, argument: Expression): boolean {
  const inner = argument.kind === 'group' ? argument.inner : argument;
  return inner.kind === 'var' && machine.slotOf(inner.name).isUntyped && !machine.functions.has(inner.name);
}

function describeType(machine: GawkInterpreter, args: readonly Expression[]): string {
  let details: GawkArray | null = null;
  if (args.length === 2) details = arrayArgument(machine, args[1], 'typeof: second argument is not an array');
  details?.clear();
  if (untypedName(machine, args[0])) return 'untyped';
  const value = args[0].kind === 'regex' && args[0].typed ? new TypedRegex(args[0].text) : machine.evaluate(args[0]);
  if (value instanceof GawkArray) {
    details?.set('array_type', value.kind);
    return 'array';
  }
  if (value instanceof Unassigned) return 'unassigned';
  if (value instanceof TypedRegex) return 'regexp';
  if (value instanceof UserInput) return value.number === null ? 'string' : 'strnum';
  return typeof value;
}

function isArray(machine: GawkInterpreter, args: readonly Expression[]): number {
  return !untypedName(machine, args[0]) && machine.evaluate(args[0]) instanceof GawkArray ? 1 : 0;
}

function formatted(machine: GawkInterpreter, args: readonly Expression[]): string {
  if (args.length === 0) throw new GawkFailure('sprintf: no arguments');
  const values: Scalar[] = args.map((argument) => machine.scalar(argument));
  return machine.memory.formatted(machine.memory.textOf(values[0]), values.slice(1));
}

const BUILTINS: Readonly<Record<string, Builtin>> = {
  and: bitwise((left, right) => left & right),
  asort: sorting(true),
  asorti: sorting(false),
  atan2: (machine, args) => Math.atan2(machine.number(args[0]), machine.number(args[1])),
  bindtextdomain: (machine, args) => machine.text(args[0]) || LOCALE_DIRECTORY,
  close: closing,
  compl: complement,
  cos: mathematics(Math.cos),
  dcgettext: (machine, args) => machine.text(args[0]),
  dcngettext: (machine, args) => machine.text(args[args[2] !== undefined && machine.number(args[2]) !== 1 ? 1 : 0]),
  exp: mathematics(Math.exp, (machine, _name, value, result) => {
    if (Number.isFinite(value) && (result === Infinity || result === 0)) machine.warn(`exp: argument ${machine.memory.formatted('%g', [value])} is out of range`);
  }),
  fflush: flushing,
  gensub,
  gsub: replacing(true),
  index: indexOf,
  int: mathematics(Math.trunc),
  isarray: isArray,
  length: measure,
  log: mathematics(Math.log, warnNegative),
  lshift: shift((value, by) => value << by),
  match: findMatch,
  mktime: makeTime,
  or: bitwise((left, right) => left | right),
  patsplit,
  rand: (machine) => machine.random.next(),
  rshift: shift((value, by) => value >> by),
  sin: mathematics(Math.sin),
  split,
  sprintf: formatted,
  sqrt: mathematics(Math.sqrt, warnNegative),
  srand: reseed,
  strftime: formatTime,
  strtonum: toNumber,
  sub: replacing(false),
  substr: substring,
  system,
  systime: (machine) => Math.floor(machine.host.nowMs() / 1000),
  tolower: mapped((character) => character.toLowerCase()),
  toupper: mapped((character) => character.toUpperCase()),
  typeof: describeType,
  xor: bitwise((left, right) => left ^ right),
};

export function runBuiltin(machine: GawkInterpreter, { name, args, place }: Call): Value {
  const outer = machine.place;
  machine.place = place;
  const value = BUILTINS[name](machine, args, name);
  machine.place = outer;
  return value;
}
