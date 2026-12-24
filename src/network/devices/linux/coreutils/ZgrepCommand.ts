import type { CmdResult } from './ArchiveCommands';

export interface ZgrepTools {
  readonly stdin: string | undefined;
  gzip(args: string[], stdin: string | undefined): CmdResult;
  grep(args: string[], stdin: string): CmdResult;
  isRegularFile(path: string): boolean;
  readFile(path: string): { readonly text: string } | { readonly refusal: string };
}

export type ZgrepVariant = 'zgrep' | 'zegrep' | 'zfgrep';

const PROGRAM = '/usr/bin/zgrep';

const VERSION = `zgrep (gzip) 1.12
Copyright (C) 2010-2018 Free Software Foundation, Inc.
This is free software.  You may redistribute copies of it under the terms of
the GNU General Public License <https://www.gnu.org/licenses/gpl.html>.
There is NO WARRANTY, to the extent permitted by law.

Written by Jean-loup Gailly.
`;

const USAGE = `Usage: ${PROGRAM} [OPTION]... [-e] PATTERN [FILE]...
Look for instances of PATTERN in the input FILEs, using their
uncompressed contents if they are compressed.

OPTIONs are the same as for 'grep', except that the following 'grep'
options are not supported: --dereference-recursive (-R), --directories (-d),
--exclude, --exclude-from, --exclude-dir, --include, --null (-Z),
--null-data (-z), and --recursive (-r).

Report bugs to <bug-gzip@gnu.org>.
`;

const BUNDLE = /^(-[0123456789EFGHIKLPRTUVZabchilnoqrsuvwxyz]\d*)(.*[^0-9].*)$/s;
const CARRIES_ITS_VALUE = /^(--binary-.*=.*|--[lm]a.*=.*|--reg.*=.*)$/s;
const TAKES_THE_NEXT_WORD = /^(-[ABCDXdefm]|--binary-.*|--file|--[lm]a.*|--reg.*)$/s;
const UNSUPPORTED = /^(-[drRzZ]|--di.*|--exc.*|--inc.*|--rec.*|--nu.*)$/s;
const STANDARD_INPUT_NAMES: ReadonlySet<string> = new Set(['-', '/dev/stdin', '/dev/fd/0']);

const abbreviates = (option: string, name: string, shortest: string): boolean =>
  option.startsWith(shortest) && name.startsWith(option);

interface ParsedLine {
  readonly grepArgs: string[];
  readonly operands: string[];
  readonly filesWithMatches: boolean;
  readonly filesWithoutMatches: boolean;
  readonly withFilename: boolean;
}

function failure(text: string): CmdResult {
  return { output: '', stderr: `${text}\n`, exitCode: 2 };
}

function parse(argv: readonly string[], tools: ZgrepTools): ParsedLine | CmdResult {
  const words = [...argv];
  const grepArgs: string[] = [];
  const operands: string[] = [];
  let patternGiven = false;
  let filesWithMatches = false;
  let filesWithoutMatches = false;
  let noFilename = false;
  let withFilename = false;

  while (words.length > 0) {
    let option = words.shift() as string;
    let value: string | null = null;
    const bundle = BUNDLE.exec(option);
    if (bundle !== null) {
      option = bundle[1];
      words.unshift(`-${bundle[2]}`);
    } else if (CARRIES_ITS_VALUE.test(option)) {
      value = null;
    } else if (TAKES_THE_NEXT_WORD.test(option)) {
      const next = words.shift();
      if (next === undefined) return failure(`${PROGRAM}: 75: 1: ${option} option requires an argument`);
      value = next;
    } else if (/^-f./s.test(option)) {
      value = option.slice(2);
      option = '-f';
    } else if (option.startsWith('--file=')) {
      value = option.slice('--file='.length);
      option = '--file';
    } else if (option === '--') {
      break;
    } else if (!/^-./s.test(option)) {
      operands.push(option);
      continue;
    }

    if (UNSUPPORTED.test(option)) return failure(`${PROGRAM}: ${option}: option not supported`);
    if (/^(-e|--reg)/.test(option)) patternGiven = true;
    else if (option === '-f' || option === '--file') {
      patternGiven = true;
      const file = value as string;
      const fromInput = STANDARD_INPUT_NAMES.has(file);
      if (fromInput || !tools.isRegularFile(file)) {
        const read = fromInput ? { text: tools.stdin ?? '' } : tools.readFile(file);
        if ('refusal' in read) return failure(`cat: ${file}: ${read.refusal}`);
        for (const pattern of read.text.replace(/\n$/, '').split('\n')) grepArgs.push('-e', pattern);
        continue;
      }
    } else if (abbreviates(option, '--help', '--h')) return { output: USAGE, exitCode: 0 };
    else if (option === '-H' || abbreviates(option, '--with-filename', '--wi')) {
      withFilename = true;
      continue;
    } else if (option === '-l' || option.startsWith('--files-with-')) filesWithMatches = true;
    else if (option === '-L' || option.startsWith('--files-witho')) filesWithoutMatches = true;
    else if (option === '-h' || option.startsWith('--no-f')) noFilename = true;
    else if (option === '-V' || abbreviates(option, '--version', '--v')) return { output: VERSION, exitCode: 0 };
    grepArgs.push(option);
    if (value !== null) grepArgs.push(value);
  }

  operands.push(...words);
  if (!patternGiven) {
    const pattern = operands.shift();
    if (pattern === undefined) return failure(`${PROGRAM}: 188: 1: missing pattern; try \`${PROGRAM} --help' for help`);
    grepArgs.push('--', pattern);
  }
  if (operands.length === 0) operands.push('-');
  else if (operands.length > 1 && !noFilename) withFilename = true;
  return { grepArgs, operands, filesWithMatches, filesWithoutMatches, withFilename };
}

function moreSerious(current: number, next: number): number {
  if (next <= 1 && current <= 1) return next < current ? next : current;
  return Math.max(current, next);
}

export function cmdZgrep(argv: readonly string[], tools: ZgrepTools, variant: ZgrepVariant = 'zgrep'): CmdResult {
  const imposed = variant === 'zegrep' ? ['-E'] : variant === 'zfgrep' ? ['-F'] : [];
  const line = parse([...imposed, ...argv], tools);
  if ('exitCode' in line) return line;

  let output = '';
  let stderr = '';
  let interleaved = '';
  let exitCode = 1;
  let input = tools.stdin;
  for (const name of line.operands) {
    const unpacked = tools.gzip(['-cdfq', '--', name], name === '-' ? input : undefined);
    if (name === '-') input = '';
    const label = name === '-' ? [] : [`--label=${name}`];
    const found = tools.grep([...(line.withFilename ? ['-H'] : []), ...label, ...line.grepArgs], unpacked.output);
    const messages = (unpacked.stderr ?? '') + (found.stderr ?? '');
    const answer = line.filesWithMatches ? (found.exitCode === 0 ? `${name}\n` : '')
      : line.filesWithoutMatches ? (found.exitCode === 1 ? `${name}\n` : '')
        : found.output;
    stderr += messages;
    output += answer;
    interleaved += messages + answer;
    const unpackingStatus = unpacked.exitCode === 2 ? 0 : unpacked.exitCode === 1 ? 2 : unpacked.exitCode;
    exitCode = moreSerious(exitCode, Math.max(found.exitCode, unpackingStatus));
  }
  return { output, stderr, exitCode, interleaved };
}
