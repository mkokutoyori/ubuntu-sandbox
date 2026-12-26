export interface OptparseOption { readonly long: string; readonly letter?: string; readonly takesValue?: boolean }

export type OptparseLine =
  | { readonly kind: 'parsed'; readonly values: ReadonlyMap<string, string>; readonly operands: readonly string[] }
  | { readonly kind: 'refused'; readonly stderr: string };

const HELP_OPTION: OptparseOption = { long: 'help', letter: 'h' };

export function parseOptparse(program: string, args: readonly string[], declared: readonly OptparseOption[]): OptparseLine {
  const refused = (message: string): OptparseLine => ({ kind: 'refused', stderr: `Usage: ${program} [options]\n\n${program}: error: ${message}\n` });
  const options = [HELP_OPTION, ...declared];
  const values = new Map<string, string>();
  const operands: string[] = [];
  const rest = [...args];
  while (rest.length > 0) {
    const word = rest.shift()!;
    if (word === '--') { operands.push(...rest); break; }
    if (!word.startsWith('-') || word === '-') { operands.push(word); continue; }
    if (word.startsWith('--')) {
      const equals = word.indexOf('=');
      const typed = equals < 0 ? word.slice(2) : word.slice(2, equals);
      const exact = options.find(({ long }) => long === typed);
      const matches = exact === undefined ? options.filter(({ long }) => long.startsWith(typed)) : [exact];
      if (matches.length === 0) return refused(`no such option: --${typed}`);
      if (matches.length > 1) return refused(`ambiguous option: --${typed} (${matches.map(({ long }) => `--${long}`).sort().join(', ')}?)`);
      const [option] = matches;
      if (option.takesValue !== true) {
        if (equals >= 0) return refused(`--${option.long} option does not take a value`);
        values.set(option.long, '');
        continue;
      }
      const value = equals >= 0 ? word.slice(equals + 1) : rest.shift();
      if (value === undefined) return refused(`--${option.long} option requires 1 argument`);
      values.set(option.long, value);
      continue;
    }
    for (let at = 1; at < word.length; at += 1) {
      const option = options.find(({ letter }) => letter === word[at]);
      if (option === undefined) return refused(`no such option: -${word[at]}`);
      if (option.takesValue !== true) { values.set(option.long, ''); continue; }
      const value = at + 1 < word.length ? word.slice(at + 1) : rest.shift();
      if (value === undefined) return refused(`-${word[at]} option requires 1 argument`);
      values.set(option.long, value);
      break;
    }
  }
  return { kind: 'parsed', values, operands };
}
