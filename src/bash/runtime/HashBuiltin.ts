import { builtinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import type { HashedCommands } from './HashedCommands';
import { restrictedOperand } from './RestrictedShell';

export interface HashingShell {
  readonly table: HashedCommands;
  readonly enabled: boolean;
  readonly restricted: boolean;
  skipped(name: string): boolean;
  locate(name: string): string | null;
  isDirectory(path: string): boolean;
}

function complaint(message: string): BuiltinResult {
  return { output: '', stderr: `bash: hash: ${message}\n`, exitCode: 1 };
}

function targets(words: readonly string[], portable: boolean, table: HashedCommands): BuiltinResult {
  let output = '';
  let stderr = '';
  for (const word of words) {
    const path = table.use(word);
    if (path === undefined) stderr += `bash: hash: ${word}: not found\n`;
    else output += portable ? `builtin hash -p ${path} ${word}\n` : words.length > 1 ? `${word}\t${path}\n` : `${path}\n`;
  }
  return { output, exitCode: stderr === '' ? 0 : 1, ...(stderr === '' ? {} : { stderr }) };
}

function listing(portable: boolean, table: HashedCommands): BuiltinResult {
  const entries = table.entries();
  if (entries.length === 0) return { output: portable ? '' : 'hash: hash table empty\n', exitCode: 0 };
  const rows = entries.map(({ name, path, hits }) => (portable ? `builtin hash -p ${path} ${name}\n` : `${String(hits).padStart(4)}\t${path}\n`));
  return { output: `${portable ? '' : 'hits\tcommand\n'}${rows.join('')}`, exitCode: 0 };
}

export function runHash(args: readonly string[], shell: HashingShell): BuiltinResult {
  const { table } = shell;
  if (!shell.enabled) return complaint('hashing disabled');
  const { operands, letters, argumentOf } = builtinCall('hash', args);
  const pathname = argumentOf('p');
  const portable = letters.has('l');
  const [required] = ['d', 't'].filter((letter) => letters.has(letter));
  if (operands.length === 0) {
    if (required !== undefined) return complaint(`-${required}: option requires an argument`);
    if (!letters.has('r')) return listing(portable, table);
  }
  if (letters.has('r')) table.clear();
  if (letters.has('t')) return targets(operands, portable, table);
  if (pathname !== undefined && shell.restricted && pathname.includes('/')) return { output: '', stderr: `${restrictedOperand('hash', pathname)}\n`, exitCode: 1 };
  let stderr = '';
  for (const word of operands) {
    if (pathname !== undefined) {
      if (shell.isDirectory(pathname)) stderr += `bash: hash: ${pathname}: Is a directory\n`;
      else table.remember(word, pathname);
    } else if (word.includes('/')) continue;
    else if (letters.has('d')) {
      if (!table.forget(word)) stderr += `bash: hash: ${word}: not found\n`;
    } else if (!shell.skipped(word)) {
      const path = shell.locate(word);
      if (path === null) stderr += `bash: hash: ${word}: not found\n`;
      else table.remember(word, path);
    }
  }
  return { output: '', exitCode: stderr === '' ? 0 : 1, ...(stderr === '' ? {} : { stderr }) };
}
