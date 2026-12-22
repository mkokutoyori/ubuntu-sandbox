export interface DpkgOption {
  readonly long: string | null;
  readonly short?: string;
  readonly action?: boolean;
  readonly value?: 'required' | 'suffix';
}

export interface DpkgCommandLine {
  readonly action: DpkgOption | null;
  readonly settings: ReadonlyArray<{ readonly option: DpkgOption; readonly value: string }>;
  readonly operands: readonly string[];
}

export class DpkgUsageError extends Error {}

function described(option: DpkgOption): string {
  return option.short === undefined ? `--${option.long}` : `-${option.short} (--${option.long})`;
}

export function parseDpkgOptions(args: readonly string[], options: readonly DpkgOption[]): DpkgCommandLine {
  let action: DpkgOption | null = null;
  const settings: Array<{ option: DpkgOption; value: string }> = [];
  const take = (option: DpkgOption, value: string): void => {
    if (option.action !== true) { settings.push({ option, value }); return; }
    if (action !== null) throw new DpkgUsageError(`conflicting actions ${described(option)} and ${described(action)}`);
    action = option;
  };
  let index = 0;
  while (index < args.length && args[index].startsWith('-') && args[index] !== '-') {
    const word = args[index++];
    if (word === '--') break;
    if (word.startsWith('--')) {
      const text = word.slice(2);
      const suffixed = options.find((option) => option.value === 'suffix' && option.long !== null
        && (text === option.long || text.startsWith(`${option.long}-`) || text.startsWith(`${option.long}=`)));
      if (suffixed) { take(suffixed, text.slice(suffixed.long!.length + 1)); continue; }
      const equals = text.indexOf('=');
      const name = equals < 0 ? text : text.slice(0, equals);
      const option = options.find((known) => known.long === name);
      if (option === undefined) throw new DpkgUsageError(`unknown option --${text}`);
      if (option.value !== 'required') {
        if (equals >= 0) throw new DpkgUsageError(`--${name} option does not take a value`);
        take(option, '');
      } else if (equals >= 0) {
        take(option, text.slice(equals + 1));
      } else {
        if (index >= args.length) throw new DpkgUsageError(`--${name} option takes a value`);
        take(option, args[index++]);
      }
      continue;
    }
    let letters = word.slice(1);
    while (letters !== '') {
      const letter = letters[0];
      letters = letters.slice(1);
      const option = options.find((known) => known.short === letter);
      if (option === undefined) throw new DpkgUsageError(`unknown option -${letter}`);
      if (option.value !== 'required') {
        if (letters.startsWith('=')) throw new DpkgUsageError(`-${letter} option does not take a value`);
        take(option, '');
        continue;
      }
      if (letters === '' && index >= args.length) throw new DpkgUsageError(`-${letter} option takes a value`);
      take(option, letters === '' ? args[index++] : letters.replace(/^=/, ''));
      letters = '';
    }
  }
  return { action, settings, operands: args.slice(index) };
}

const PACKAGE_NAME_EXTRAS = '-+._';

function packageNameProblem(name: string): string | null {
  if (name === '') return 'may not be empty string';
  if (!/^[A-Za-z0-9]/.test(name)) return 'must start with an alphanumeric character';
  const wrong = [...name].find((char) => !/[A-Za-z0-9]/.test(char) && !PACKAGE_NAME_EXTRAS.includes(char));
  return wrong === undefined ? null : `character '${wrong}' not allowed (only letters, digits and characters '${PACKAGE_NAME_EXTRAS}')`;
}

export interface PackageSpecifier {
  readonly name: string;
  readonly architecture: string | null;
}

export function parsePackageSpecifier(action: string, text: string): PackageSpecifier {
  const colon = text.indexOf(':');
  const name = colon < 0 ? text : text.slice(0, colon);
  const problem = packageNameProblem(name);
  if (problem !== null) {
    throw new DpkgUsageError(`--${action} needs a valid package name but '${text}' is not: illegal package name in specifier '${text}': ${problem}`);
  }
  return { name, architecture: colon < 0 ? null : text.slice(colon + 1) };
}
