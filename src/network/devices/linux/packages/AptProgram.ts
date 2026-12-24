export const APT_BANNER = 'apt 2.4.5 (amd64)';

export interface AptVerb {
  readonly name: string;
  readonly help: string | null;
}

export interface AptProgramHelp {
  readonly usage: readonly string[];
  readonly verbs: readonly AptVerb[];
  readonly manual: string | null;
  readonly powers: string | null;
}

const CONFIGURATION_NOTES = [
  'Configuration options and syntax is detailed in apt.conf(5).',
  'Information about how to configure sources can be found in sources.list(5).',
  'Package and version choices can be expressed via apt_preferences(5).',
  'Security details are available in apt-secure(8).',
];

const POWERS_COLUMN = 70;

export function aptHelpText({ usage, verbs, manual, powers }: AptProgramHelp): string {
  return [
    APT_BANNER, ...usage, '', 'Most used commands:',
    ...verbs.filter((verb) => verb.help !== null).map((verb) => `  ${verb.name} - ${verb.help}`), '',
    manual === null ? '' : `See ${manual} for more information about the available commands.`,
    ...CONFIGURATION_NOTES, ...(powers === null ? [] : [powers.padStart(POWERS_COLUMN)]),
  ].join('\n');
}

export type AptCommandLine =
  | { readonly kind: 'run'; readonly operands: string[]; readonly settings: ReadonlyArray<readonly [name: string, value: string]>; readonly files: readonly string[]; readonly quiet: number }
  | { readonly kind: 'help' }
  | { readonly kind: 'version' }
  | { readonly kind: 'refused'; readonly message: string };

const isFlag = (word: string): boolean => word.startsWith('-') && word.length > 1;

export function readAptCommandLine(args: readonly string[]): AptCommandLine {
  const operands: string[] = [];
  const settings: Array<readonly [string, string]> = [];
  const files: string[] = [];
  let quiet = 0;
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (!isFlag(word)) { operands.push(word); continue; }
    if (word === '--') { operands.push(...args.slice(index + 1)); break; }
    if (word === '-h' || word === '--help') return { kind: 'help' };
    if (word === '-v' || word === '--version') return { kind: 'version' };
    if (/^-q+$/.test(word)) { quiet += word.length - 1; continue; }
    if (/^-q=\d+$/.test(word)) { quiet = Number(word.slice(3)); continue; }
    if (word === '--quiet' || word === '--silent') { quiet++; continue; }
    const valued = /^(-o|--option|-c|--config-file)(?:=(.*))?$/s.exec(word) ?? /^(-o|-c)(.+)$/s.exec(word);
    if (valued === null) {
      return { kind: 'refused', message: word.startsWith('--') ? `Command line option ${word} is not understood in combination with the other options` : `Command line option '${word[1]}' [from ${word}] is not understood in combination with the other options.` };
    }
    const value = valued[2] ?? args[++index];
    if (value === undefined) return { kind: 'refused', message: `Option ${word} requires an argument.` };
    if (valued[1] === '-c' || valued[1] === '--config-file') { files.push(value); continue; }
    const equals = value.indexOf('=');
    if (equals < 0) return { kind: 'refused', message: `Option ${word}: Configuration item specification must have an =<val>.` };
    settings.push([value.slice(0, equals), value.slice(equals + 1)]);
  }
  return { kind: 'run', operands, settings, files, quiet };
}
