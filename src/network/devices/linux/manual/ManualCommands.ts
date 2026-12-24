import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { fnmatch } from '../fs/Glob';
import { ManualDatabase, whatisLine } from './ManualDatabase';
import type { ManualPage } from './ManualPages';
import { renderManual } from './ManualRenderer';

const MAN_VERSION = '2.10.2';
const EXIT_FAILURE = 1;
const EXIT_USAGE = 64;
const EXIT_NOT_FOUND = 16;

export interface ManualResult {
  output: string;
  exitCode: number;
  stderr?: string;
}

export interface ManualEnvironment {
  readonly database: ManualDatabase;
  readonly columns: number;
  readonly locale: string;
}

const long = (name: string, letter: string, takesArgument = false): LongOption => ({ name, letter, takesArgument });

const SEARCH_OPTIONS: readonly LongOption[] = [
  long('debug', 'd'), long('verbose', 'v'), long('regex', 'r'), long('exact', 'e'), long('wildcard', 'w'), long('and', 'a'), long('long', 'l'),
  long('sections', 's', true), long('section', 's', true), long('systems', 'm', true), long('manpath', 'M', true), long('locale', 'L', true),
  long('config-file', 'C', true), long('help', '?'), long('usage', 'U'), long('version', 'V'),
];

const MAN_OPTIONS: readonly LongOption[] = [
  long('config-file', 'C', true), long('debug', 'd'), long('default', 'D'), long('warnings', 'W'), long('whatis', 'f'), long('apropos', 'k'), long('global-apropos', 'K'),
  long('local-file', 'l'), long('where', 'w'), long('path', 'w'), long('location', 'w'), long('where-cat', 'c'), long('location-cat', 'c'), long('recode', 'R', true),
  long('locale', 'L', true), long('systems', 'm', true), long('manpath', 'M', true), long('sections', 's', true), long('extension', 'e', true),
  long('ignore-case', 'i'), long('match-case', 'I'), long('all', 'a'), long('update', 'u'), long('pager', 'P', true), long('prompt', 'r', true),
  long('ascii', '7'), long('encoding', 'E', true), long('help', '?'), long('usage', 'U'), long('version', 'V'),
];

const failure = (stderr: string, exitCode: number): ManualResult => ({ output: '', stderr, exitCode });
const usageHint = (program: string): string => `Try '${program} --help' or '${program} --usage' for more information.\n`;
const inSections = (page: ManualPage, sections: readonly string[]): boolean => sections.length === 0 || sections.some((section) => page.section.startsWith(section));

function searchHelp(program: 'apropos' | 'whatis'): string {
  const apropos = program === 'apropos';
  return [
    `Usage: ${program} [OPTION...] KEYWORD...`, '',
    '  -d, --debug                emit debugging messages', '  -v, --verbose              print verbose warning messages',
    ...(apropos ? ['  -e, --exact                search each keyword for exact match'] : []),
    '  -r, --regex                interpret each keyword as a regex', '  -w, --wildcard             the keyword(s) contain wildcards',
    ...(apropos ? ['  -a, --and                  require all keywords to match'] : []),
    '  -l, --long                 do not trim output to terminal width', '  -C, --config-file=FILE     use this user configuration file',
    '  -L, --locale=LOCALE        define the locale for this search', '  -m, --systems=SYSTEM       use manual pages from other systems',
    '  -M, --manpath=PATH         set search path for manual pages to PATH', '  -s, --sections=LIST, --section=LIST',
    '                             search only these sections (colon-separated)', '  -?, --help                 give this help list',
    '      --usage                give a short usage message', '  -V, --version              print program version', '',
    'Mandatory or optional arguments to long options are also mandatory or optional', 'for any corresponding short options.',
    ...(apropos ? ['', 'The --regex option is enabled by default.'] : []), '', 'Report bugs to cjwatson@debian.org.', '',
  ].join('\n');
}

type Matcher = (page: ManualPage) => boolean;

function matcherFor(program: 'apropos' | 'whatis', keyword: string, mode: 'regex' | 'wildcard' | 'exact'): Matcher | null {
  const lowered = keyword.toLowerCase();
  if (mode === 'wildcard') return (page) => fnmatch(keyword, page.name, { nocase: true }) || (program === 'apropos' && page.description.split(/\s+/).some((word) => fnmatch(keyword, word, { nocase: true })));
  if (mode === 'exact') return (page) => page.name.toLowerCase() === lowered || (program === 'apropos' && page.description.toLowerCase().split(/[^\w]+/).includes(lowered));
  try {
    const expression = new RegExp(keyword, 'i');
    return (page) => expression.test(page.name) || (program === 'apropos' && expression.test(page.description));
  } catch {
    return null;
  }
}

export function runManualSearch(program: 'apropos' | 'whatis', args: readonly string[], environment: ManualEnvironment): ManualResult {
  let mode: 'regex' | 'wildcard' | 'exact' = program === 'apropos' ? 'regex' : 'exact';
  let requiresAll = false;
  let untrimmed = false;
  let sections: string[] = [];
  const keywords: string[] = [];
  for (const item of shortOptions(args, 'dvrewals:m:M:L:C:?V', SEARCH_OPTIONS)) {
    if (item.kind === 'operand') { keywords.push(item.value); continue; }
    if (item.kind !== 'option') return failure(`${getoptDiagnostic(program, item)}\n${usageHint(program)}`, EXIT_USAGE);
    switch (item.letter) {
      case 'r': mode = 'regex'; break;
      case 'e': mode = 'exact'; break;
      case 'w': mode = 'wildcard'; break;
      case 'a': requiresAll = true; break;
      case 'l': untrimmed = true; break;
      case 's': sections = (item.argument ?? '').split(/[:,]/).filter(Boolean); break;
      case '?':
      case 'U': return { output: searchHelp(program), exitCode: 0 };
      case 'V': return { output: `${program} ${MAN_VERSION}\n`, exitCode: 0 };
    }
  }
  if (keywords.length === 0) return { output: `${program} what?\n`, exitCode: EXIT_FAILURE };
  const matchers = keywords.map((keyword) => matcherFor(program, keyword, mode));
  const broken = matchers.indexOf(null);
  if (broken >= 0) return failure(`${program}: fatal: regex \`${keywords[broken]}': Invalid regular expression\n`, EXIT_FAILURE);
  const usable = matchers as Matcher[];
  const found = environment.database.search((page) => inSections(page, sections) && (requiresAll ? usable.every((matches) => matches(page)) : usable.some((matches) => matches(page))));
  const missing = requiresAll ? (found.length === 0 ? keywords : []) : keywords.filter((_, index) => !found.some(usable[index]));
  const complaint = requiresAll && missing.length > 0 ? `${keywords.join(' ')}: nothing appropriate.\n` : missing.map((keyword) => `${keyword}: nothing appropriate.\n`).join('');
  return {
    output: found.map((page) => `${whatisLine(page, environment.columns, untrimmed)}\n`).join(''), exitCode: found.length === 0 ? EXIT_NOT_FOUND : 0,
    ...(complaint === '' ? {} : { stderr: complaint }),
  };
}

const looksLikeSection = (word: string): boolean => /^(\d\w*|[nl])$/.test(word);

export function runManual(args: readonly string[], environment: ManualEnvironment): ManualResult {
  const words: string[] = [];
  let sections: string[] = [];
  let everyPage = false;
  let locates = false;
  for (let index = 0; index < args.length; index++) if (args[index] === '-k' || args[index] === '--apropos') return runManualSearch('apropos', args.filter((_, at) => at !== index), environment);
  for (let index = 0; index < args.length; index++) if (args[index] === '-f' || args[index] === '--whatis') return runManualSearch('whatis', args.filter((_, at) => at !== index), environment);
  for (const item of shortOptions(args, 'C:dDW::lwcR:L:m:M:s:S:e:iIauP:r:7E:p:tT::H::X::Zh?V', MAN_OPTIONS)) {
    if (item.kind === 'operand') { words.push(item.value); continue; }
    if (item.kind !== 'option') return failure(`${getoptDiagnostic('man', item)}\n${usageHint('man')}`, EXIT_USAGE);
    if (item.letter === 'V') return { output: `man ${MAN_VERSION}\n`, exitCode: 0 };
    if (item.letter === 'a') everyPage = true;
    if (item.letter === 'w') locates = true;
    if (item.letter === 's' || item.letter === 'S') sections = (item.argument ?? '').split(/[:,]/).filter(Boolean);
  }
  let section: string | null = null;
  if (words.length > 0 && looksLikeSection(words[0]) && sections.length === 0) section = words.shift() ?? null;
  if (words.length === 0) {
    const asked = section === null ? 'What manual page do you want?\n'
      : `No manual entry for ${section}\n(Alternatively, what manual page do you want from section ${section}?)\n`;
    return failure(`${asked}For example, try 'man man'.\n`, EXIT_FAILURE);
  }
  const rendered: string[] = [];
  let complaint = '';
  for (const word of words) {
    const qualified = /^(.+)[.(](\d\w*)\)?$/.exec(word);
    const direct = environment.database.pagesNamed(word, section).filter((page) => inSections(page, sections));
    const pages = direct.length > 0 || qualified === null ? direct : environment.database.pagesNamed(qualified[1], qualified[2]);
    if (pages.length === 0) complaint += `No manual entry for ${word}${section === null ? '' : ` in section ${section}`}\n`;
    for (const page of everyPage ? pages : pages.slice(0, 1)) {
      rendered.push(locates ? `/usr/share/man/man${page.section[0]}/${page.name}.${page.section}.gz` : renderManual(page, environment.database.bodyOf(page), environment.columns));
    }
  }
  return { output: rendered.length === 0 ? '' : `${rendered.join('\n')}\n`, exitCode: complaint === '' ? 0 : EXIT_NOT_FOUND, ...(complaint === '' ? {} : { stderr: complaint }) };
}

export const MANUAL_PATH = '/usr/local/man:/usr/local/share/man:/usr/share/man';

const MANDB_OPTIONS: readonly LongOption[] = [
  long('debug', 'd'), long('quiet', 'q'), long('no-straycats', 's'), long('no-purge', 'p'), long('user-db', 'u'), long('create', 'c'), long('test', 't'),
  long('filename', 'f', true), long('config-file', 'C', true), long('help', '?'), long('usage', 'U'), long('version', 'V'),
];

export function runMandb(args: readonly string[]): ManualResult {
  const chosen = new Set<string>();
  const roots: string[] = [];
  for (const item of shortOptions(args, 'dqspuctf:C:?V', MANDB_OPTIONS)) {
    if (item.kind === 'operand') { roots.push(...item.value.split(':')); continue; }
    if (item.kind !== 'option') return failure(`${getoptDiagnostic('mandb', item)}\n${usageHint('mandb')}`, EXIT_USAGE);
    if (item.letter === 'V') return { output: `mandb ${MAN_VERSION}\n`, exitCode: 0 };
    chosen.add(item.letter);
  }
  if (chosen.has('q')) return { output: '', exitCode: 0 };
  const lines = (roots.length === 0 ? MANUAL_PATH.split(':') : roots).map((root) => `Processing manual pages under ${root}...`);
  lines.push('0 man subdirectories contained newer manual pages.', '0 manual pages were added.');
  if (!chosen.has('s')) lines.push('0 stray cats were added.');
  if (!chosen.has('p')) lines.push('0 old database entries were purged.');
  return { output: `${lines.join('\n')}\n`, exitCode: 0 };
}
