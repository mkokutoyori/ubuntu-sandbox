/**
 * Text processing commands: grep, head, tail, wc, sort, cut, uniq, tr, awk
 */

import { accessAclOf } from './acl/PosixAcl';
import { fileTextToBytes } from '@/crypto/encoding';
import { ShellContext, expandGlob, actorOf } from './LinuxFileCommands';
import { coreutilsIO } from './coreutils/CoreutilsFiles';
import { createTemporaryFile } from './TemporaryFile';
import type { PathActor } from './VfsPath';
import { runSed, type SedFileIO } from './sed';
import { compilePosix } from './regex/PosixRegex';
import { PosixRegexError } from './regex/PosixEre';
import { shortOptions } from './commands/Getopt';
import { GNU_OPTION_SETS } from './GnuOptionGuard';

export type GrepVariant = 'grep' | 'egrep' | 'fgrep';

interface GrepFlags {
  caseInsensitive: boolean; countOnly: boolean; recursive: boolean; invert: boolean;
  lineNumbers: boolean; filesOnly: boolean; filesWithout: boolean; wholeWord: boolean;
  wholeLine: boolean; onlyMatching: boolean; quiet: boolean; suppressErrors: boolean;
  forceFilename: boolean | null; extended: boolean; fixed: boolean; perl: boolean;
  maxCount: number; after: number; before: number;
  includeGlobs: string[]; excludeGlobs: string[];
  excludeDirGlobs: string[];
  nullSeparator: boolean; byteOffset: boolean; label: string; directories: 'read' | 'skip' | 'recurse';
  binaryFiles: 'binary' | 'text' | 'without-match'; nullData: boolean; initialTab: boolean;
  contextGiven: boolean; groupSeparator: string | null;
  /**
   * `--color` etait analyse puis JETE — un `continue` sans rien
   * stocker — donc `grep --color=always` rendait exactement la meme
   * sortie que sans, et le motif trouve ne se distinguait de rien.
   */
  color: boolean;
}

/**
 * Ce que GNU grep met autour d'une correspondance : `ms=01;31` dans
 * GREP_COLORS, c'est-a-dire gras rouge. La sequence de fin est `\e[m`
 * (et non `\e[0m`), comme le vrai binaire l'ecrit.
 */
const GREP_MATCH_ON = '\u001b[01;31m\u001b[K';
const GREP_MATCH_OFF = '\u001b[m\u001b[K';

/** Entoure chaque correspondance de la ligne, sans toucher au reste. */
function coloursWhen(when: string, toTerminal: boolean): boolean {
  return ['always', 'yes', 'force'].includes(when) || (['auto', 'tty', 'if-tty'].includes(when) && toTerminal);
}

function colorierCorrespondances(ligne: string, matchers: RegExp[]): string {
  const bornes: Array<[number, number]> = [];
  for (const re of matchers) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(ligne)) !== null) {
      if (m[0] !== '') bornes.push([m.index, m.index + m[0].length]);
      else re.lastIndex++;
      if (!re.global) break;
    }
  }
  if (bornes.length === 0) return ligne;
  // Plusieurs motifs (`-e a -e b`) peuvent se recouvrir : les fusionner
  // evite d'imbriquer deux sequences sur les memes caracteres.
  bornes.sort((a, b) => a[0] - b[0]);
  const fusion: Array<[number, number]> = [];
  for (const [d, f] of bornes) {
    const dernier = fusion[fusion.length - 1];
    if (dernier && d <= dernier[1]) dernier[1] = Math.max(dernier[1], f);
    else fusion.push([d, f]);
  }
  let out = '';
  let pos = 0;
  for (const [d, f] of fusion) {
    out += ligne.slice(pos, d) + GREP_MATCH_ON + ligne.slice(d, f) + GREP_MATCH_OFF;
    pos = f;
  }
  return out + ligne.slice(pos);
}

/**
 * `-P` (Perl-compatible regex): JS's native RegExp already covers the
 * common PCRE subset (character classes, quantifiers, groups,
 * alternation, lookaheads/lookbehinds). The one construct it lacks that
 * real-world one-liners actually reach for is `\K` ("keep": discard the
 * match so far, keep matching from here) — translated into the
 * equivalent lookbehind, which JS supports natively (including
 * variable-length lookbehinds).
 */
function compilePcre(
  pattern: string,
  opts: { ignoreCase: boolean; wholeWord: boolean; wholeLine: boolean; global: boolean },
): RegExp {
  let p = pattern;
  const kIndex = p.indexOf('\\K');
  if (kIndex !== -1) {
    p = `(?<=${p.slice(0, kIndex)})${p.slice(kIndex + 2)}`;
  }
  if (opts.wholeWord) p = `\\b(?:${p})\\b`;
  if (opts.wholeLine) p = `^(?:${p})$`;
  let flags = '';
  if (opts.global) flags += 'g';
  if (opts.ignoreCase) flags += 'i';
  return new RegExp(p, flags);
}

const GREP_VERSION = `grep (GNU grep) 3.7
Copyright (C) 2021 Free Software Foundation, Inc.
License GPLv3+: GNU GPL version 3 or later <https://gnu.org/licenses/gpl.html>.
This is free software: you are free to change and redistribute it.
There is NO WARRANTY, to the extent permitted by law.

Written by Mike Haertel and others; see
<https://git.sv.gnu.org/cgit/grep.git/tree/AUTHORS>.`;

const GREP_HELP = `Usage: grep [OPTION]... PATTERNS [FILE]...
Search for PATTERNS in each FILE.
Example: grep -i 'hello world' menu.h main.c
PATTERNS can contain multiple patterns separated by newlines.

Pattern selection and interpretation:
  -E, --extended-regexp     PATTERNS are extended regular expressions
  -F, --fixed-strings       PATTERNS are strings
  -G, --basic-regexp        PATTERNS are basic regular expressions
  -P, --perl-regexp         PATTERNS are Perl regular expressions
  -e, --regexp=PATTERNS     use PATTERNS for matching
  -f, --file=FILE           take PATTERNS from FILE
  -i, --ignore-case         ignore case distinctions in patterns and data
      --no-ignore-case      do not ignore case distinctions (default)
  -w, --word-regexp         match only whole words
  -x, --line-regexp         match only whole lines
  -z, --null-data           a data line ends in 0 byte, not newline

Miscellaneous:
  -s, --no-messages         suppress error messages
  -v, --invert-match        select non-matching lines
  -V, --version             display version information and exit
      --help                display this help text and exit

Output control:
  -m, --max-count=NUM       stop after NUM selected lines
  -b, --byte-offset         print the byte offset with output lines
  -n, --line-number         print line number with output lines
      --line-buffered       flush output on every line
  -H, --with-filename       print file name with output lines
  -h, --no-filename         suppress the file name prefix on output
      --label=LABEL         use LABEL as the standard input file name prefix
  -o, --only-matching       show only nonempty parts of lines that match
  -q, --quiet, --silent     suppress all normal output
      --binary-files=TYPE   assume that binary files are TYPE;
                            TYPE is 'binary', 'text', or 'without-match'
  -a, --text                equivalent to --binary-files=text
  -I                        equivalent to --binary-files=without-match
  -d, --directories=ACTION  how to handle directories;
                            ACTION is 'read', 'recurse', or 'skip'
  -D, --devices=ACTION      how to handle devices, FIFOs and sockets;
                            ACTION is 'read' or 'skip'
  -r, --recursive           like --directories=recurse
  -R, --dereference-recursive  likewise, but follow all symlinks
      --include=GLOB        search only files that match GLOB (a file pattern)
      --exclude=GLOB        skip files that match GLOB
      --exclude-from=FILE   skip files that match any file pattern from FILE
      --exclude-dir=GLOB    skip directories that match GLOB
  -L, --files-without-match  print only names of FILEs with no selected lines
  -l, --files-with-matches  print only names of FILEs with selected lines
  -c, --count               print only a count of selected lines per FILE
  -T, --initial-tab         make tabs line up (if needed)
  -Z, --null                print 0 byte after FILE name

Context control:
  -B, --before-context=NUM  print NUM lines of leading context
  -A, --after-context=NUM   print NUM lines of trailing context
  -C, --context=NUM         print NUM lines of output context
  -NUM                      same as --context=NUM
      --color[=WHEN],
      --colour[=WHEN]       use markers to highlight the matching strings;
                            WHEN is 'always', 'never', or 'auto'
  -U, --binary              do not strip CR characters at EOL (MSDOS/Windows)

When FILE is '-', read standard input.  With no FILE, read '.' if
recursive, '-' otherwise.  With fewer than two FILEs, assume -h.
Exit status is 0 if any line is selected, 1 otherwise;
if any error occurs and -q is not given, the exit status is 2.

Report bugs to: bug-grep@gnu.org
GNU grep home page: <https://www.gnu.org/software/grep/>
General help using GNU software: <https://www.gnu.org/gethelp/>`;

export function cmdGrep(
  ctx: ShellContext, args: string[], stdin?: string, variant: GrepVariant = 'grep',
): GrepOutcome {
  const fl: GrepFlags = {
    caseInsensitive: false, countOnly: false, recursive: false, invert: false,
    lineNumbers: false, filesOnly: false, filesWithout: false, wholeWord: false,
    wholeLine: false, onlyMatching: false, quiet: false, suppressErrors: false,
    forceFilename: null, extended: variant === 'egrep', fixed: variant === 'fgrep', perl: false,
    maxCount: Infinity, after: 0, before: 0, includeGlobs: [], excludeGlobs: [], color: false,
    excludeDirGlobs: [], nullSeparator: false, byteOffset: false, label: '(standard input)', directories: 'read',
    binaryFiles: 'binary', nullData: false, initialTab: false, contextGiven: false, groupSeparator: '--',
  };
  const patterns: string[] = [];
  const operands: string[] = [];
  let patternGiven = false;
  let previousWasDigit = false;
  const set = GNU_OPTION_SETS.grep;

  for (const item of shortOptions(args, set.optstring, set.long)) {
    if (item.kind === 'operand') { operands.push(item.value); previousWasDigit = false; continue; }
    if (item.kind !== 'option') continue;
    const value = item.argument ?? '';
    const isDigit = /^[0-9]$/.test(item.letter);
    if (isDigit) {
      const digits = (previousWasDigit ? String(fl.after) : '') + item.letter;
      fl.after = fl.before = parseInt(digits, 10);
      fl.contextGiven = true;
    }
    previousWasDigit = isDigit;
    if (isDigit) continue;
    if (item.letter === '') {
      switch (item.long) {
        case 'help': return { output: GREP_HELP, exitCode: 0 };
        case 'no-ignore-case': fl.caseInsensitive = false; break;
        case 'color': case 'colour': fl.color = coloursWhen(item.argument ?? 'auto', ctx.color === true && ctx.isPiped !== true); break;
        case 'label': fl.label = value; break;
        case 'group-separator': fl.groupSeparator = value; break;
        case 'no-group-separator': fl.groupSeparator = null; break;
        case 'binary-files': {
          if (value !== 'binary' && value !== 'text' && value !== 'without-match') return { output: 'grep: unknown binary-files type', exitCode: 2 };
          fl.binaryFiles = value;
          break;
        }
        case 'exclude': fl.excludeGlobs.push(value); break;
        case 'include': fl.includeGlobs.push(value); break;
        case 'exclude-dir': fl.excludeDirGlobs.push(value); break;
        case 'exclude-from': {
          const text = ctx.vfs.readFile(ctx.vfs.normalizePath(value, ctx.cwd));
          if (text === null) return { output: `grep: ${value}: ${unreadable(ctx, value)}`, exitCode: 2 };
          fl.excludeGlobs.push(...splitInputLines(text));
          break;
        }
        default: break;
      }
      continue;
    }
    switch (item.letter) {
      case 'e': patterns.push(value); patternGiven = true; break;
      case 'f': {
        const text = ctx.vfs.readFile(ctx.vfs.normalizePath(value, ctx.cwd));
        if (text === null) return { output: `grep: ${value}: ${unreadable(ctx, value)}`, exitCode: 2 };
        addPatternsFromFile(ctx, value, patterns);
        patternGiven = true;
        break;
      }
      case 'm':
        if (!/^[+-]?\d+$/.test(value)) return { output: 'grep: invalid max count', exitCode: 2 };
        fl.maxCount = parseInt(value, 10);
        break;
      case 'A': case 'B': case 'C': {
        if (!/^\+?\d+$/.test(value)) return { output: `grep: ${value}: invalid context length argument`, exitCode: 2 };
        const length = parseInt(value, 10);
        if (item.letter !== 'B') fl.after = length;
        if (item.letter !== 'A') fl.before = length;
        fl.contextGiven = true;
        break;
      }
      case 'a': fl.binaryFiles = 'text'; break;
      case 'I': fl.binaryFiles = 'without-match'; break;
      case 'z': fl.nullData = true; break;
      case 'T': fl.initialTab = true; break;
      case 'd':
        if (value !== 'read' && value !== 'skip' && value !== 'recurse') return { output: `grep: invalid argument '${value}' for '--directories'\nValid arguments are:\n  - 'read'\n  - 'recurse'\n  - 'skip'\nUsage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.`, exitCode: 2 };
        fl.directories = value;
        if (value === 'recurse') fl.recursive = true;
        break;
      case 'y': fl.caseInsensitive = true; break;
      case 'Z': fl.nullSeparator = true; break;
      case 'b': fl.byteOffset = true; break;
      case 'V': return { output: GREP_VERSION, exitCode: 0 };
      default: applyShortFlags(item.letter, fl);
    }
  }
  const files: string[] = [];
  const remaining = [...operands];
  if (!patternGiven && remaining.length > 0) { patterns.push(remaining.shift() as string); patternGiven = true; }
  for (const operand of remaining) files.push(...expandGlob(ctx, operand));

  if (!patternGiven) return { output: "Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.", exitCode: 2 };

  let matchers: RegExp[];
  try {
    matchers = patterns.map(p => fl.perl
      ? compilePcre(p, { ignoreCase: fl.caseInsensitive, wholeWord: fl.wholeWord, wholeLine: fl.wholeLine, global: true })
      : compilePosix(p, {
          extended: fl.extended, fixed: fl.fixed, ignoreCase: fl.caseInsensitive,
          wholeWord: fl.wholeWord, wholeLine: fl.wholeLine, global: true,
        }));
  } catch (error) {
    if (error instanceof PosixRegexError) return { output: `grep: ${error.message}`, exitCode: 2 };
    throw error;
  }
  const lineMatches = (line: string): boolean => {
    const hit = matchers.some(re => { re.lastIndex = 0; return re.test(line); });
    return hit !== fl.invert;
  };

  if (fl.recursive && files.length === 0) files.push('.');

  const run: GrepRun = { fl, matchers, lineMatches, showFilename: false, out: '', errors: '', transcript: '', printedAny: false };
  let anyMatch = false;
  let errorCount = 0;
  const failWith = (message: string): void => {
    errorCount++;
    if (fl.suppressErrors) return;
    run.errors += `${message}\n`;
    run.transcript += `${message}\n`;
  };
  const closed = (text: string): string => (fl.nullData ? text : text.replace(/\n$/, ''));
  const finish = (): GrepOutcome => ({
    output: closed(run.out),
    ...(run.errors === '' ? {} : { stderr: run.errors.replace(/\n$/, ''), interleaved: closed(run.transcript) }),
    exitCode: anyMatch && fl.quiet ? 0 : errorCount > 0 ? 2 : anyMatch ? 0 : 1,
  });
  const listName = (name: string): string => `${grepPaint(fl.color, GREP_FILENAME, name)}${fl.nullSeparator ? '\0' : '\n'}`;

  if (files.length === 0) {
    run.showFilename = fl.forceFilename === true;
    const content = stdin ?? '';
    if (fl.quiet) {
      const lines = splitInputLines(content);
      return { output: '', exitCode: lines.some(lineMatches) ? 0 : 1 };
    }
    if (fl.filesOnly || fl.filesWithout) {
      const has = splitInputLines(content).some(lineMatches);
      if (has) anyMatch = true;
      if ((fl.filesOnly && has) || (fl.filesWithout && !has)) grepWrite(run, listName(fl.label));
      return finish();
    }
    if (grepStream(run, content, fl.label) > 0) anyMatch = true;
    return finish();
  }

  const fileList: string[] = [];
  for (const f of files) {
    const absPath = ctx.vfs.normalizePath(f, ctx.cwd);
    const isDirectory = ctx.vfs.getType(absPath) === 'directory';
    if (fl.recursive && isDirectory) collectFiles(ctx, absPath, f, fileList, fl.excludeDirGlobs, (display) => failWith(`grep: ${display}: Permission denied`));
    else if (isDirectory && fl.directories === 'skip') continue;
    else if (isDirectory) { failWith(`grep: ${f}: Is a directory`); continue; }
    else fileList.push(f);
  }
  const filtered = fileList.filter(f => includeExcludeOk(baseName(f), fl));
  const directoryOperand = files.some((f) => ctx.vfs.getType(ctx.vfs.normalizePath(f, ctx.cwd)) === 'directory');
  run.showFilename = fl.forceFilename !== null ? fl.forceFilename : (files.length > 1 || (fl.recursive && directoryOperand));

  for (const f of filtered) {
    const content = ctx.vfs.readFile(ctx.vfs.normalizePath(f, ctx.cwd));
    if (content === null) {
      failWith(`grep: ${f}: ${unreadable(ctx, f)}`);
      continue;
    }
    if (fl.quiet) {
      if (splitInputLines(content).some(lineMatches)) return { output: '', exitCode: 0 };
      continue;
    }
    if (fl.filesOnly || fl.filesWithout) {
      const has = splitInputLines(content).some(lineMatches);
      if (has) anyMatch = true;
      if ((fl.filesOnly && has) || (fl.filesWithout && !has)) grepWrite(run, listName(f));
      continue;
    }
    if (grepStream(run, content, f) > 0) anyMatch = true;
  }
  return finish();
}

function applyShortFlags(flagChars: string, fl: GrepFlags): boolean {
  for (const f of flagChars) {
    switch (f) {
      case 'i': fl.caseInsensitive = true; break;
      case 'c': fl.countOnly = true; break;
      case 'r': case 'R': fl.recursive = true; break;
      case 'E': fl.extended = true; break;
      case 'G': fl.extended = false; break;
      case 'P': fl.perl = true; break;
      case 'F': fl.fixed = true; break;
      case 'v': fl.invert = true; break;
      case 'n': fl.lineNumbers = true; break;
      case 'l': fl.filesOnly = true; break;
      case 'L': fl.filesWithout = true; break;
      case 'w': fl.wholeWord = true; break;
      case 'x': fl.wholeLine = true; break;
      case 'o': fl.onlyMatching = true; break;
      case 'q': fl.quiet = true; break;
      case 's': fl.suppressErrors = true; break;
      case 'H': fl.forceFilename = true; break;
      case 'h': fl.forceFilename = false; break;
      default: return false;
    }
  }
  return true;
}

function addPatternsFromFile(ctx: ShellContext, path: string, patterns: string[]): void {
  const content = ctx.vfs.readFile(ctx.vfs.normalizePath(path, ctx.cwd));
  if (content === null) return;
  if (content === '') return;
  const lines = content.split('\n');
  // A trailing newline must not introduce an empty (match-everything) pattern.
  if (lines.length > 0 && lines[lines.length - 1] === '' && content.endsWith('\n')) lines.pop();
  for (const line of lines) patterns.push(line);
}

function splitInputLines(content: string): string[] {
  const lines = content.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '' && content.endsWith('\n')) lines.pop();
  return lines;
}

function baseName(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx >= 0 ? p.slice(idx + 1) : p;
}

function globToRegExp(glob: string): RegExp {
  let re = '';
  for (const c of glob) {
    if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function includeExcludeOk(name: string, fl: GrepFlags): boolean {
  if (fl.excludeGlobs.some(g => globToRegExp(g).test(name))) return false;
  if (fl.includeGlobs.length > 0) return fl.includeGlobs.some(g => globToRegExp(g).test(name));
  return true;
}

const GREP_SELECTED = '01;31';
const GREP_FILENAME = '35';
const GREP_NUMBER = '32';
const GREP_SEPARATOR = '36';

const grepPaint = (enabled: boolean, code: string, text: string): string =>
  (enabled ? `\u001b[${code}m\u001b[K${text}\u001b[m\u001b[K` : text);

interface GrepRun {
  readonly fl: GrepFlags;
  readonly matchers: RegExp[];
  readonly lineMatches: (line: string) => boolean;
  showFilename: boolean;
  out: string;
  errors: string;
  transcript: string;
  printedAny: boolean;
}

export interface GrepOutcome {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
  readonly interleaved?: string;
}

function grepWrite(run: GrepRun, text: string): void {
  run.out += text;
  run.transcript += text;
}

function grepEmit(run: GrepRun, record: string): void {
  grepWrite(run, `${record}${run.fl.nullData ? '\0' : '\n'}`);
  run.printedAny = true;
}

function onlyMatchingHits(line: string, matchers: RegExp[]): Array<{ index: number; text: string }> {
  const hits: Array<{ index: number; text: string }> = [];
  let position = 0;
  while (position <= line.length) {
    let best: { index: number; text: string } | null = null;
    for (const re of matchers) {
      re.lastIndex = position;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line)) !== null && m[0] === '') re.lastIndex = m.index + 1;
      if (m !== null && (best === null || m.index < best.index || (m.index === best.index && m[0].length > best.text.length))) {
        best = { index: m.index, text: m[0] };
      }
    }
    if (best === null) break;
    hits.push(best);
    position = best.index + best.text.length;
  }
  return hits;
}

function grepStream(run: GrepRun, content: string, name: string): number {
  const { fl } = run;
  const binary = !fl.nullData && fl.binaryFiles !== 'text' && content.includes('\0');
  if (binary && fl.binaryFiles === 'without-match') return 0;
  const lines = fl.nullData
    ? (content.endsWith('\0') ? content.slice(0, -1) : content).split('\0')
    : splitInputLines(content);
  const selected: number[] = [];
  for (let i = 0; i < lines.length && selected.length < fl.maxCount; i++) {
    if (run.lineMatches(lines[i])) selected.push(i);
  }
  const nameText = grepPaint(fl.color, GREP_FILENAME, name);
  const separator = (mark: string): string => (fl.nullSeparator ? '\0' : grepPaint(fl.color, GREP_SEPARATOR, mark));
  if (fl.countOnly) {
    grepWrite(run, `${run.showFilename ? `${nameText}${separator(':')}` : ''}${selected.length}\n`);
    return selected.length;
  }
  if (binary && selected.length > 0) {
    grepEmit(run, `grep: ${name}: binary file matches`);
    return selected.length;
  }
  const shown = new Set<number>();
  for (const index of selected) {
    for (let j = Math.max(0, index - fl.before); j <= Math.min(lines.length - 1, index + fl.after); j++) shown.add(j);
  }
  const order = [...shown].sort((a, b) => a - b);
  const selectedSet = new Set(selected);
  const offsets: number[] = [];
  if (fl.byteOffset) {
    let at = 0;
    for (const line of lines) { offsets.push(at); at += fileTextToBytes(line).length + 1; }
  }
  const width = fl.initialTab ? String(fileTextToBytes(content).length).length : 0;
  const number = (value: number): string => String(value).padStart(width);
  const head = (index: number, isSelected: boolean, offset: number): string => {
    const mark = isSelected ? ':' : '-';
    let text = '';
    if (run.showFilename) text += `${nameText}${separator(mark)}`;
    if (fl.lineNumbers) text += `${grepPaint(fl.color, GREP_NUMBER, number(index + 1))}${separator(mark)}`;
    if (fl.byteOffset) text += `${grepPaint(fl.color, GREP_NUMBER, number(offset))}${separator(mark)}`;
    return fl.initialTab && text !== '' ? `${text}\t` : text;
  };
  let previous: number | null = null;
  for (const index of order) {
    if (fl.contextGiven && fl.groupSeparator !== null && (previous === null ? run.printedAny : index !== previous + 1)) {
      grepEmit(run, grepPaint(fl.color, GREP_SEPARATOR, fl.groupSeparator));
    }
    previous = index;
    const line = lines[index];
    const isSelected = selectedSet.has(index);
    if (fl.onlyMatching) {
      if (!isSelected || fl.invert) continue;
      for (const hit of onlyMatchingHits(line, run.matchers)) {
        const offset = (offsets[index] ?? 0) + (fl.byteOffset ? fileTextToBytes(line.slice(0, hit.index)).length : 0);
        grepEmit(run, `${head(index, true, offset)}${grepPaint(fl.color, GREP_SELECTED, hit.text)}`);
      }
      continue;
    }
    const colourMatches = fl.color && (isSelected !== fl.invert);
    grepEmit(run, `${head(index, isSelected, offsets[index] ?? 0)}${colourMatches ? colorierCorrespondances(line, run.matchers) : line}`);
  }
  return selected.length;
}

function unreadable(ctx: ShellContext, name: string): string {
  return ctx.vfs.readRefusal(ctx.vfs.normalizePath(name, ctx.cwd)) ?? 'No such file or directory';
}

function collectFiles(ctx: ShellContext, absDir: string, displayDir: string, out: string[], excludeDirs: readonly string[] = [], refused?: (display: string) => void): void {
  const entries = ctx.vfs.listDirectory(absDir);
  if (!entries) { refused?.(displayDir); return; }
  for (const e of entries) {
    if (e.name === '.' || e.name === '..') continue;
    const childAbs = absDir + '/' + e.name;
    const childDisplay = displayDir + '/' + e.name;
    if (e.inode.type === 'directory') {
      if (excludeDirs.some((glob) => globToRegExp(glob).test(e.name))) continue;
      collectFiles(ctx, childAbs, childDisplay, out, excludeDirs, refused);
    } else if (e.inode.type === 'file') {
      out.push(childDisplay);
    }
  }
}

/** Version-sort comparator (GNU `sort -V`). Splits into runs of digits
 *  and non-digits, comparing numerically where both runs are numeric. */
export function versionCompare(a: string, b: string): number {
  const split = (s: string): string[] => s.match(/(\d+|\D+)/g) ?? [];
  const aa = split(a), bb = split(b);
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
    const x = aa[i] ?? '', y = bb[i] ?? '';
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) {
      const d = parseInt(x, 10) - parseInt(y, 10);
      if (d !== 0) return d;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export function expandShortOptionClusters(args: readonly string[], withValue: string): string[] {
  const expanded: string[] = [];
  for (const arg of args) {
    if (!/^-[A-Za-z]{2,}/.test(arg)) {
      expanded.push(arg);
      continue;
    }
    for (let index = 1; index < arg.length; index++) {
      const letter = arg[index];
      if (withValue.includes(letter)) {
        expanded.push(`-${letter}${arg.slice(index + 1)}`);
        break;
      }
      expanded.push(`-${letter}`);
    }
  }
  return expanded;
}

function copyInPlaceAttributes(ctx: ShellContext, actor: PathActor, from: string, to: string): void {
  const source = ctx.vfs.resolveInode(from, true);
  if (source === null) return;
  const groups = [actor.gid, ...(actor.gids ?? [])];
  if (actor.uid === 0) ctx.vfs.chown(to, source.uid, source.gid, false);
  else if (groups.includes(source.gid)) ctx.vfs.chown(to, actor.uid, source.gid, false);
  const temporary = ctx.vfs.resolveInode(to, false);
  const keepsSetGid = actor.uid === 0 || (temporary !== null && groups.includes(temporary.gid));
  ctx.vfs.chmod(to, source.permissions & (keepsSetGid ? 0o7777 : 0o5777));
  if (source.acl !== undefined) ctx.vfs.setAcl(to, 'access', accessAclOf(source));
}

export function cmdSed(
  ctx: ShellContext, args: string[], stdin?: string,
): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
  const actor = actorOf(ctx);
  const absolute = (p: string): string => ctx.vfs.normalizePath(p, ctx.cwd);
  const files = coreutilsIO(ctx, stdin);
  const io: SedFileIO = {
    read: (p) => files.read(p),
    writeFile: (p, content) => {
      const abs = absolute(p);
      if (ctx.vfs.resolveInode(abs, true)?.type === 'directory') return 'Is a directory';
      const directory = ctx.vfs.path(abs, '/', actor).parent().inode();
      if (directory === null) return 'No such file or directory';
      if (directory.type !== 'directory') return 'Not a directory';
      return ctx.vfs.writeFile(abs, content, ctx.uid, ctx.gid, 0o022) ? null : 'Permission denied';
    },
    appendFile: (p, content) => {
      const abs = absolute(p);
      ctx.vfs.writeFile(abs, (ctx.vfs.readFile(abs) ?? '') + content, ctx.uid, ctx.gid, 0o022);
    },
    inPlace: {
      lstat: (p) => {
        const node = ctx.vfs.resolveInode(absolute(p), false);
        return node === null ? null : node.type === 'symlink' ? 'symlink' : 'other';
      },
      readlink: (p) => {
        const node = ctx.vfs.resolveInode(absolute(p), false);
        return node === null ? '' : ctx.vfs.linkTarget(node);
      },
      isRegularFile: (p) => ctx.vfs.resolveInode(absolute(p), true)?.type === 'file',
      createTemporary: (stem) => createTemporaryFile(ctx.vfs, stem, '', ctx.cwd, actor),
      freeBytes: (path) => ctx.vfs.freeBytes(absolute(path)),
      write: (p, content) => { ctx.vfs.writeFile(absolute(p), content, ctx.uid, ctx.gid, 0); },
      copyAttributes: (from, to) => copyInPlaceAttributes(ctx, actor, absolute(from), absolute(to)),
      rename: (from, to) => {
        const source = ctx.vfs.path(from, ctx.cwd, actor);
        const refusal = source.renameRefusal(ctx.vfs.path(to, ctx.cwd, actor));
        if (refusal !== null) return refusal;
        return ctx.vfs.rename(source.value, absolute(to)) ? null : 'No such file or directory';
      },
      remove: (p) => { ctx.vfs.deleteFile(absolute(p)); },
    },
  };
  const r = runSed({ argv: args, stdin: stdin ?? '', io });
  if (r.error !== null) {
    if (r.exitCode === 0) return { output: `${r.error}\n`, exitCode: 0 };
    const diagnostic = `${r.error}\n`;
    return { output: '', stderr: diagnostic, interleaved: diagnostic, exitCode: r.exitCode };
  }
  if (r.stderr === '') return { output: r.output, exitCode: r.exitCode };
  return { output: r.output, stderr: r.stderr, interleaved: r.stderr + r.output, exitCode: r.exitCode };
}
