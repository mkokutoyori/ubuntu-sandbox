import type { AliasTable } from './AliasTable';
import { builtinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import { builtinUsage } from './HelpBuiltin';

const ILLEGAL_ALIAS_CHARACTER = /[\s()<>;&|"'\\$`/]/;

function finished(output: string, errors: string): BuiltinResult {
  return { output, exitCode: errors === '' ? 0 : 1, ...(errors === '' ? {} : { stderr: errors }) };
}

export function runAlias(args: readonly string[], aliases: AliasTable | undefined): BuiltinResult {
  if (aliases === undefined) return finished('', '');
  const { operands, letters } = builtinCall('alias', args);
  let output = operands.length === 0 || letters.has('p') ? aliases.list().map((alias) => `${alias.format()}\n`).join('') : '';
  let errors = '';
  for (const word of operands) {
    const separator = word.indexOf('=');
    if (separator > 0) {
      const name = word.slice(0, separator);
      if (ILLEGAL_ALIAS_CHARACTER.test(name)) errors += `bash: alias: \`${name}': invalid alias name\n`;
      else aliases.define(name, word.slice(separator + 1));
      continue;
    }
    const known = aliases.get(word);
    if (known === undefined) errors += `bash: alias: ${word}: not found\n`;
    else output += `${known.format()}\n`;
  }
  return finished(output, errors);
}

export function runUnalias(args: readonly string[], aliases: AliasTable | undefined): BuiltinResult {
  const { operands, letters } = builtinCall('unalias', args);
  if (letters.has('a')) {
    aliases?.clear();
    return finished('', '');
  }
  if (operands.length === 0) return { output: '', stderr: `unalias: usage: ${builtinUsage('unalias')}\n`, exitCode: 2 };
  return finished('', operands.filter((name) => aliases?.remove(name) !== true).map((name) => `bash: unalias: ${name}: not found\n`).join(''));
}
