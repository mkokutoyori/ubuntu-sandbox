import { BashLexer } from '@/bash/lexer/BashLexer';
import { TokenType } from '@/bash/lexer/Token';
import { parseScript, quotedSubstitutions } from './ParseScript';

export type StringDump = 'plain' | 'po';

export interface TranslatableString {
  readonly text: string;
  readonly line: number;
}

const PARSED_SUBSTITUTIONS: ReadonlySet<TokenType> = new Set([
  TokenType.CMD_SUB, TokenType.PROC_SUB_IN, TokenType.PROC_SUB_OUT, TokenType.VAR_BRACED,
]);

export function translatableStrings(source: string, firstLine = 1): TranslatableString[] {
  const found: TranslatableString[] = [];
  for (const token of new BashLexer().tokenizeRecovering(source, true, firstLine).tokens) {
    if (token.translatable === true) found.push({ text: token.value, line: token.position.line });
    if (token.type === TokenType.DOUBLE_QUOTED) {
      for (const { body } of quotedSubstitutions(token.value)) found.push(...translatableStrings(body, token.position.line));
    } else if (PARSED_SUBSTITUTIONS.has(token.type)) {
      found.push(...translatableStrings(token.value, token.position.line));
    }
  }
  return found;
}

function poEntry(entry: TranslatableString, inputName: string): string {
  const quoted = entry.text.replace(/["\\]/g, (character) => `\\${character}`).replace(/\n/g, '\\n"\n"');
  const opening = entry.text.includes('\n') ? '""\n' : '';
  return `#: ${inputName}:${entry.line}\nmsgid ${opening}"${quoted}"\nmsgstr ""\n`;
}

export function dumpTranslatableStrings(source: string, inputName: string, format: StringDump): string {
  const throughLine = parseScript(source).syntaxFailure?.line ?? Infinity;
  return translatableStrings(source)
    .filter((entry) => entry.line <= throughLine)
    .map((entry) => (format === 'po' ? poEntry(entry, inputName) : `"${entry.text}"\n`))
    .join('');
}
