import { RMAN_GRAMMAR_LISTS, RMAN_GRAMMAR_ROWS, RMAN_GRAMMAR_STATES, RMAN_GRAMMAR_TERMINALS, RMAN_GRAMMAR_ROOTS } from './rmanGrammarTable';

export type RmanGrammarRoot = 'prompt' | 'block';

const RADIX = 36;

const CONNECT_OPERAND = 'connect';
const CHANNEL_OPERAND_READ_LIKE_CONNECT = 'parms';

const TERMINALS = RMAN_GRAMMAR_TERMINALS.split('|');
const LISTS = RMAN_GRAMMAR_LISTS.split('|');
const STATES = RMAN_GRAMMAR_STATES.split('|');
const ROWS = RMAN_GRAMMAR_ROWS.split('|');

const decodedRows = new Map<number, ReadonlyMap<string, number>>();
const decodedLists = new Map<number, string>();

function numbers(encoded: string): number[] {
  return encoded === '' ? [] : encoded.split(' ').map(digits => parseInt(digits, RADIX));
}

function row(index: number): ReadonlyMap<string, number> {
  const known = decodedRows.get(index);
  if (known !== undefined) return known;
  const values = numbers(ROWS[index]);
  const decoded = new Map<string, number>();
  for (let at = 0; at < values.length; at += 2) decoded.set(TERMINALS[values[at]], values[at + 1]);
  decodedRows.set(index, decoded);
  return decoded;
}

function list(index: number): string {
  const known = decodedLists.get(index);
  if (known !== undefined) return known;
  const decoded = numbers(LISTS[index]).map(terminal => TERMINALS[terminal]).join(', ');
  decodedLists.set(index, decoded);
  return decoded;
}

export function rootState(root: RmanGrammarRoot): number {
  return RMAN_GRAMMAR_ROOTS[root];
}

function transitionsOf(state: number): ReadonlyMap<string, number> {
  const learned = row(numbers(STATES[state])[1]);
  const operand = learned.get(CHANNEL_OPERAND_READ_LIKE_CONNECT);
  if (operand === undefined || learned.has(CONNECT_OPERAND) || !expectedAt(state).split(', ').includes(CONNECT_OPERAND)) return learned;
  return new Map([...learned, [CONNECT_OPERAND, operand]]);
}

export function expectedAt(state: number): string {
  return list(numbers(STATES[state])[0]);
}

export function stateAfter(state: number, terminal: string): number | undefined {
  return transitionsOf(state).get(terminal);
}

export function terminalsAt(state: number): Iterable<string> {
  return transitionsOf(state).keys();
}
