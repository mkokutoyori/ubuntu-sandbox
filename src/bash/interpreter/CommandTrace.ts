import { shellQuote } from '@/bash/runtime/ParameterExpansion';
import type { Assignment, CaseClause, ForClause } from '@/bash/parser/ASTNode';
import { wordSource } from './Unparse';

const SHELL_META = /[ \t\n'"\\|&;()<>!{}*[?\]^$`]|(^|[=:])~|^#/;
const UNPRINTABLE = /[\x00-\x1f\x7f]/;

function quoted(text: string): string {
  if (text === "'") return "\\'";
  return SHELL_META.test(text) ? singleQuoted(text) : UNPRINTABLE.test(text) ? shellQuote(text) : text;
}

export function singleQuoted(text: string): string {
  return `'${text.replace(/'/g, "'\\''")}'`;
}

export function tracedWord(word: string): string {
  return word === '' ? "''" : quoted(word);
}

export function tracedAssignment(assign: Assignment, value: string): string {
  return `${assignmentTarget(assign)}${assign.append ? '+=' : '='}${quoted(value)}`;
}

export function assignmentTarget(assign: Assignment): string {
  return assign.subscript === undefined ? assign.name : `${assign.name}[${assign.subscript}]`;
}

export function tracedList(assign: Assignment, elements: readonly string[] | null): string {
  const listed = elements === null ? (assign.arrayElements ?? []).map(wordSource) : elements.map(declaredElement);
  return `${assign.name}${assign.append ? '+=' : '='}(${listed.join(' ')})`;
}

function declaredElement(element: string): string {
  const keyed = /^\[([^\]]*)\]=(.*)$/s.exec(element);
  return keyed === null ? singleQuoted(element) : `[${singleQuoted(keyed[1])}]=${singleQuoted(keyed[2])}`;
}

export function tracedLoopHead(node: ForClause): string {
  const words = node.words === null || node.words === undefined ? ['"$@"'] : node.words.map(wordSource);
  return `${node.select === true ? 'select' : 'for'} ${node.variable} in ${words.join(' ')}`;
}

export function tracedCaseHead(node: CaseClause): string {
  return `case ${wordSource(node.word)} in`;
}

export function tracedCondition(inverted: boolean, words: readonly string[]): string {
  return `[[ ${inverted ? '! ' : ''}${words.map((word) => word || "''").join(' ')} ]]`;
}
