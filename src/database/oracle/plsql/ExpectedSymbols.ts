export const EXPRESSION_AFTER_ASSIGNMENT: readonly string[] = [
  '( - + case mod new not null <an identifier>',
  '<a double-quoted delimited-identifier> <a bind variable>',
  'continue avg count current exists max min prior sql stddev',
  'sum variance execute forall merge time timestamp interval',
  'date <a string literal with character set specification>',
  '<a number> <a single-quoted SQL string> pipe',
  '<an alternatively-quoted string literal with character set specification>',
  '<an alternatively',
];

export const EXPRESSION_AFTER_OPERATOR: readonly string[] = [
  '( - + case mod new null <an identifier>',
  '<a double-quoted delimited-identifier> <a bind variable>',
  'continue avg count current max min prior sql stddev sum',
  'variance execute forall merge time timestamp interval date',
  '<a string literal with character set specification>',
  '<a number> <a single-quoted SQL string> pipe',
  '<an alternatively-quoted string literal with character set specification>',
  '<an alternatively-quoted SQL',
];

export const AFTER_EXPRESSION_OPERAND: readonly string[] = [
  '* & = - + ; < / > at in is mod remainder not rem',
  '<an exponent (**)> <> or != or ~= >= <= <> and or like like2',
  'like4 likec between || multiset member submultiset',
];

export const AFTER_CALL_STATEMENT: readonly string[] = [':= . ( % ;'];

export const AFTER_CALL_NAME: readonly string[] = [':= . ( @ % ;'];

export const AFTER_END_OF_FILE: readonly string[] = ['; <an identifier> <a double-quoted delimited-identifier>'];

export const AFTER_SUBPROGRAM_END: readonly string[] = [...AFTER_END_OF_FILE, 'current delete exists prior <a single-quoted SQL string>'];

export const AFTER_OBJECT: readonly string[] = ['( not external java bound'];
export const AFTER_ATTRIBUTE_COMMA: readonly string[] = [
  'not pragma <an identifier>', '<a double-quoted delimited-identifier> final instantiable', 'persistable current delete exists order overriding prior', 'static member constructor map',
];
export const AFTER_TYPE_CHANGE: readonly string[] = ['not final instantiable persistable order overriding static', 'member constructor map attribute'];
export const AFTER_ATTRIBUTE_WORD: readonly string[] = ['( <an identifier> <a double-quoted delimited-identifier>', 'current delete exists prior'];
export const ATTRIBUTE_NAME: readonly string[] = ['<an identifier> <a double-quoted delimited-identifier>', 'current delete exists prior'];
export const AFTER_TYPE_PROPERTY: readonly string[] = ['; not alter final instantiable persistable invalidate cascade'];
export const AFTER_COLLECTION_TYPE: readonly string[] = ['. not persistable modify'];

export const AFTER_BLOCK_END: readonly string[] = ['; <an identifier> <a double-quoted delimited-identifier>'];
export const AFTER_PARAMETER_TYPE: readonly string[] = [':= . ) , @ % default character'];

export function ignoredSymbolMessage(symbol: string, expected: readonly string[]): string {
  return `${encounteredMessage(symbol, expected)}\nThe symbol "${symbol}" was ignored.`;
}

export const COMPOUND_SECTION_WORDS = ['before', 'after', 'instead'] as const;
export const EMPTY_COMPOUND_TRIGGER = [
  'function pragma procedure subtype type <an identifier>', '<a double-quoted delimited-identifier> current cursor delete', 'exists prior before after instead',
];

export function encounteredMessage(symbol: string, expected: readonly string[], substitute?: string): string {
  const lines = [`PLS-00103: Encountered the symbol "${symbol}" when expecting one of the following:`, ...expected];
  if (substitute !== undefined) lines.push(`The symbol "${substitute}" was substituted for "${symbol}" to continue.`);
  return lines.join('\n');
}

const TERMINATED = /;\s*(?:--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/|\s)*$/;
const COMMENTS = /--[^\n]*|\/\*[\s\S]*?\*\//g;

export interface MissingTerminator {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

export function missingTerminator(source: string, afterEnd: readonly string[] = AFTER_END_OF_FILE): MissingTerminator | null {
  if (TERMINATED.test(source)) return null;
  const lines = source.trimEnd().split('\n');
  const named = !/\bEND\s*$/i.test(source.replace(COMMENTS, ' '));
  return { line: lines.length, column: lines[lines.length - 1].length, message: encounteredMessage('end-of-file', named ? [';'] : afterEnd, ';') };
}

export function storedErrorText(message: string): string {
  const parts = /^(PLS-00103: Encountered the symbol [^\n]*following:)\n([\s\S]*?)(\nThe symbol [\s\S]*)?$/.exec(message);
  if (parts === null) return message;
  return `${parts[1]}\n\n${parts[2].split('\n').map(line => `   ${line}`).join('\n')}${parts[3] ?? ''}`;
}
