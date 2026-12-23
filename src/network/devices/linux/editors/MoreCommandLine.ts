import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';

export interface MoreOptions {
  readonly explains: boolean;
  readonly folds: boolean;
  readonly pausesAtFormFeed: boolean;
  readonly clearsLineEnds: boolean;
  readonly clearsScreen: boolean;
  readonly squeezes: boolean;
  readonly linesPerScreen: number;
  readonly skippedLines: number;
  readonly startPattern: string | null;
  readonly files: readonly string[];
}

export type MoreCommandLine =
  | { readonly kind: 'request'; readonly options: MoreOptions }
  | { readonly kind: 'answer'; readonly output: string }
  | { readonly kind: 'refusal'; readonly message: string };

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'silent', letter: 'd', takesArgument: false }, { name: 'logical', letter: 'f', takesArgument: false },
  { name: 'no-pause', letter: 'l', takesArgument: false }, { name: 'print-over', letter: 'c', takesArgument: false },
  { name: 'clean-print', letter: 'p', takesArgument: false }, { name: 'squeeze', letter: 's', takesArgument: false },
  { name: 'plain', letter: 'u', takesArgument: false }, { name: 'lines', letter: 'n', takesArgument: true },
  { name: 'version', letter: 'V', takesArgument: false }, { name: 'help', letter: 'h', takesArgument: false },
];

const HELP = [
  '', 'Usage:', ' more [options] <file>...', '', 'A file perusal filter for CRT viewing.', '', 'Options:',
  ' -d, --silent          display help instead of ringing bell', ' -f, --logical         count logical rather than screen lines',
  ' -l, --no-pause        suppress pause after form feed', ' -c, --print-over      do not scroll, display text and clean line ends',
  ' -p, --clean-print     do not scroll, clean screen and display text', ' -s, --squeeze         squeeze multiple blank lines into one',
  ' -u, --plain           suppress underlining and bold', ' -n, --lines <number>  the number of lines per screenful',
  ' -<number>             same as --lines', ' +<number>             display file beginning from line number',
  ' +/<pattern>           display file beginning from pattern match', '',
  ' -h, --help            display this help', ' -V, --version         display version', '', 'For more details see more(1).', '',
].join('\n');

const NOTHING_ASKED: MoreOptions = {
  explains: false, folds: true, pausesAtFormFeed: true, clearsLineEnds: false, clearsScreen: false, squeezes: false,
  linesPerScreen: 0, skippedLines: 0, startPattern: null, files: [],
};

type Draft = { -readonly [Key in keyof MoreOptions]: MoreOptions[Key] };

function scan(args: readonly string[], draft: Draft): Exclude<MoreCommandLine, { kind: 'request' }> | null {
  const words: string[] = [];
  for (const word of args) {
    if (/^-\d+$/.test(word)) draft.linesPerScreen = Number(word.slice(1));
    else if (/^\+\d+$/.test(word)) draft.skippedLines = Number(word.slice(1)) - 1;
    else if (word.startsWith('+/')) draft.startPattern = word.slice(2);
    else words.push(word);
  }
  const files: string[] = [];
  for (const item of shortOptions(words, 'dflcpsun:eVh', LONG_OPTIONS)) {
    if (item.kind === 'operand') { files.push(item.value); continue; }
    if (item.kind !== 'option') {
      return { kind: 'refusal', message: `${getoptDiagnostic('more', item)}\nTry 'more --help' for more information.` };
    }
    switch (item.letter) {
      case 'd': draft.explains = true; break;
      case 'l': draft.pausesAtFormFeed = false; break;
      case 'f': draft.folds = false; break;
      case 'p': draft.clearsScreen = true; break;
      case 'c': draft.clearsLineEnds = true; draft.clearsScreen = true; break;
      case 's': draft.squeezes = true; break;
      case 'n':
        if (!/^\d+$/.test(item.argument ?? '')) return { kind: 'refusal', message: `more: argument error: '${item.argument ?? ''}'` };
        draft.linesPerScreen = Number(item.argument);
        break;
      case 'V': return { kind: 'answer', output: 'more from util-linux 2.37.2\n' };
      case 'h': return { kind: 'answer', output: HELP };
      default: break;
    }
  }
  draft.files = files;
  return null;
}

export function parseMoreCommandLine(args: readonly string[], environment = ''): MoreCommandLine {
  const draft: Draft = { ...NOTHING_ASKED };
  const inherited = environment.split(/[ \n\t]+/).filter((word) => word !== '');
  const settled = scan(inherited, draft) ?? scan(args, draft);
  return settled ?? { kind: 'request', options: draft };
}
