import { fileTextByteLength } from '@/crypto/encoding';
import { compilePosix } from '../regex/PosixRegex';
import type { EditorKeyInput } from './EditorKeyInput';
import type { EditorScreen } from './screen/EditorScreen';
import type { MoreOptions } from './MoreCommandLine';
import { TextScreen } from './TextScreen';
import { codePointWidth } from './vim/VimCells';

export type MoreSource =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'directory' }
  | { readonly kind: 'refused'; readonly reason: string };

export interface MoreRequest {
  readonly options: MoreOptions;
  readonly standardInput: string | null;
  readonly open: (name: string) => MoreSource;
  readonly toTerminal: boolean;
  readonly rows: number;
  readonly cols: number;
}

const ERASE = '\x1b[K';
const CLEAR = '\x1b[H\x1b[2J';
const HOME = '\x1b[H';
const CLEAR_REST = '\x1b[J';
const STANDOUT = '\x1b[7m';
const PLAIN = '\x1b[27m';
const BINARY_MAGIC: ReadonlySet<number> = new Set([0o407, 0o410, 0o413, 0o405, 0o411, 0o177545, 0x457f]);
const BELL = '\x07';
const KEYS: Readonly<Record<string, string>> = {
  Enter: '\n', ArrowUp: 'b', PageUp: 'b', ArrowDown: ' ', PageDown: ' ', Backspace: '\x7f', Escape: '\x1b', Tab: '\t',
};
const TERMINFO_LINES = 24;
const TERMINFO_COLUMNS = 80;
const RULE = `${'-'.repeat(79)}\n`;
const RUNTIME_HELP = 'Most commands optionally preceded by integer argument k.  Defaults in brackets.\n'
  + 'Star (*) indicates argument becomes new default.\n'
  + `${RULE}`
  + '<space>                 Display next k lines of text [current screen size]\n'
  + 'z                       Display next k lines of text [current screen size]*\n'
  + '<return>                Display next k lines of text [1]*\n'
  + 'd or ctrl-D             Scroll k lines [current scroll size, initially 11]*\n'
  + 'q or Q or <interrupt>   Exit from more\n'
  + 's                       Skip forward k lines of text [1]\n'
  + 'f                       Skip forward k screenfuls of text [1]\n'
  + 'b or ctrl-B             Skip backwards k screenfuls of text [1]\n'
  + "'                       Go to place where previous search started\n"
  + '=                       Display current line number\n'
  + '/<regular expression>   Search for kth occurrence of regular expression [1]\n'
  + 'n                       Search for kth occurrence of last r.e [1]\n'
  + 'ctrl-L                  Redraw screen\n'
  + ':n                      Go to kth next file [1]\n'
  + ':p                      Go to kth previous file [1]\n'
  + ':f                      Display current file name and line number\n'
  + '.                       Repeat previous command\n'
  + `${RULE}`;

const COMMANDS: ReadonlySet<string> = new Set([...".b\x02 zd\x04qQ\x03f\x06s\n\f'=n/?h"]);

type Keys<T> = Generator<void, T, string>;

interface Command {
  readonly number: number;
  readonly key: string;
}

class Left extends Error {}

class Pager {
  private out = '';
  private complaints = '';
  private printed = '';
  private text = '';
  private position = 0;
  private size = 0;
  private open = false;
  private startsWithFormFeed = false;
  private index = 0;
  private firstFile = true;
  private banner: boolean;
  private fromPipe: boolean;
  private linesPerScreen: number;
  private scrollLength: number;
  private promptLength = 0;
  private currentLine = 0;
  private skipped: number;
  private pattern: string | null;
  private previousSearch: string | null = null;
  private searchCalled = false;
  private errorShown = false;
  private paused = false;
  private wrapped = false;
  private previousLength = 1;
  private context = { position: 0, line: 0 };
  private screenStart = { position: 0, line: 0 };
  private previousCommand: Command = { number: 0, key: '' };
  private digits = '';
  private readonly options: MoreOptions;
  private readonly files: readonly string[];

  private rows: number;
  private cols: number;

  constructor(private readonly request: MoreRequest) {
    this.rows = request.rows || TERMINFO_LINES;
    this.cols = request.cols || TERMINFO_COLUMNS;
    this.options = request.options;
    this.files = request.options.files;
    this.banner = this.files.length > 1;
    this.fromPipe = request.standardInput !== null;
    this.linesPerScreen = this.options.linesPerScreen === 0 ? this.rows - 1 : this.options.linesPerScreen;
    this.scrollLength = Math.max(1, Math.floor(this.rows / 2) - 1);
    this.skipped = this.options.skippedLines;
    this.pattern = this.options.startPattern;
  }

  resize(rows: number, cols: number): void {
    this.rows = rows;
    this.cols = cols;
    this.scrollLength = Math.max(1, Math.floor(rows / 2) - 1);
    this.linesPerScreen = rows - 1;
  }

  take(): string {
    const written = this.out;
    this.out = '';
    return written;
  }

  *run(): Keys<void> {
    const left = this.linesPerScreen;
    try {
      if (this.fromPipe) {
        this.load(this.request.standardInput ?? '');
        if (this.request.toTerminal) yield* this.display(left);
        else this.write(this.text);
        this.fromPipe = false;
        this.banner = true;
        this.firstFile = false;
      }
      while (this.index < this.files.length) {
        this.openFile(this.files[this.index]);
        yield* this.display(left);
        this.firstFile = false;
        this.index++;
      }
      this.promptLength = 0;
    } catch (signal) {
      if (!(signal instanceof Left)) throw signal;
      if (this.request.toTerminal && (this.promptLength > 0 || this.options.clearsLineEnds)) this.write(`\r${ERASE}`);
    }
  }

  private write(text: string): void {
    this.out += text;
    this.printed += text;
  }

  private complain(text: string): void {
    this.out += text;
    this.complaints += text;
  }

  get streams(): { readonly stdout: string; readonly stderr: string } {
    return { stdout: this.printed, stderr: this.complaints };
  }

  private load(text: string): void {
    this.text = text;
    this.position = 0;
    this.currentLine = 0;
    this.size = 0;
    this.open = true;
    this.startsWithFormFeed = false;
  }

  private openFile(name: string): void {
    this.open = false;
    const source = this.request.open(name);
    if (source.kind === 'refused') { this.complain(`more: cannot open ${name}: ${source.reason}\n`); this.lineEnd(); return; }
    if (source.kind === 'directory') { this.write(`\n*** ${name}: directory ***\n\n`); return; }
    if (source.text.length > 1 && BINARY_MAGIC.has(source.text.charCodeAt(0) + (source.text.charCodeAt(1) << 8))) { this.write(`\n******** ${name}: Not a text file ********\n\n`); return; }
    this.load(source.text);
    this.startsWithFormFeed = source.text.startsWith('\f');
    this.size = fileTextByteLength(source.text);
  }

  private next(): string | null {
    const code = this.text.codePointAt(this.position);
    if (code === undefined) return null;
    const ch = String.fromCodePoint(code);
    this.position += ch.length;
    return ch;
  }

  private eraseTo(column: number): void {
    if (this.promptLength === 0) return;
    if (column === 0 && this.options.clearsLineEnds) this.write(`${ERASE}\n`);
    else this.write(`${column === 0 ? '\r' : ''}${ERASE}`);
    this.promptLength = column;
  }

  private clearScreen(): void {
    if (this.options.clearsLineEnds) this.write(HOME);
    else { this.write(`${CLEAR}\r`); this.promptLength = 0; }
  }

  private lineEnd(): void {
    if (this.options.clearsLineEnds) this.write(ERASE);
  }

  private *display(wanted: number): Keys<void> {
    if (!this.open) return;
    let left = wanted;
    this.context = { position: 0, line: 0 };
    this.currentLine = 0;
    if (this.firstFile) {
      this.firstFile = false;
      if (this.skipped > 0) this.skipLines();
      if (this.pattern !== null) {
        this.search(this.pattern, 1);
        if (this.options.clearsScreen) left--;
      }
    } else if (this.index < this.files.length && this.request.toTerminal) {
      left = yield* this.command(this.files[this.index]);
    }
    if (left !== 0) {
      if ((this.options.clearsScreen || this.startsWithFormFeed) && this.request.toTerminal) this.clearScreen();
      if (this.banner) {
        this.lineEnd();
        if (this.promptLength > 14) this.eraseTo(14);
        this.lineEnd();
        this.write('::::::::::::::\n');
        this.lineEnd();
        this.write(`${this.files[this.index]}\n`);
        this.lineEnd();
        this.write('::::::::::::::\n');
        left = Math.min(left, this.rows - 4);
      }
      if (this.request.toTerminal) yield* this.screenfuls(left);
      else this.write(this.text.slice(this.position));
    }
    this.open = false;
    this.screenStart = { position: 0, line: 0 };
    this.context = { position: 0, line: 0 };
  }

  private skipLines(): void {
    while (this.skipped > 0) {
      const end = this.text.indexOf('\n', this.position);
      if (end < 0) { this.position = this.text.length; return; }
      this.position = end + 1;
      this.skipped--;
      this.currentLine++;
    }
  }

  private readLine(): { text: string; columns: number } | null {
    const width = this.cols;
    let text = '';
    let columns = 0;
    let ch = this.next();
    if (this.wrapped && ch === '\n') { this.currentLine++; ch = this.next(); }
    for (;;) {
      if (ch === null) {
        this.wrapped = false;
        if (text === '') return null;
        return { text, columns };
      }
      if (ch === '\n') { this.currentLine++; break; }
      if (ch === '\t') {
        text += ch;
        if (columns < this.promptLength) { this.write(ERASE); this.promptLength = 0; }
        columns = 1 + (columns | 7);
      }
      else if (ch === '\b' && columns > 0) { text += ch; columns--; }
      else if (ch === '\r') {
        if (this.text[this.position] === '\n') { this.position++; this.currentLine++; break; }
        text += ch;
        columns = 0;
      } else if (ch === '\f' && this.options.pausesAtFormFeed) { text += '^L'; columns += 2; this.paused = true; }
      else {
        const cells = codePointWidth(ch.codePointAt(0)!);
        if (this.options.folds && columns + cells > width) { this.position -= ch.length; break; }
        text += ch;
        columns += ch < ' ' ? 0 : cells;
      }
      if (columns >= width && this.options.folds) break;
      ch = this.next();
    }
    this.wrapped = columns === width && this.options.folds;
    if (this.wrapped) text += '\n';
    return { text, columns };
  }

  private *screenfuls(wanted: number): Keys<void> {
    let count = wanted;
    for (;;) {
      while (count > 0 && !this.paused) {
        const line = this.readLine();
        if (line === null) { this.clearRest(); return; }
        if (this.options.squeezes && line.text === '' && this.previousLength === 0) continue;
        this.previousLength = line.text.length;
        this.lineEnd();
        this.write(line.text);
        if (line.columns < this.promptLength) this.eraseTo(line.columns);
        this.promptLength = 0;
        if (line.columns < this.cols || !this.options.folds) this.write('\n');
        count--;
      }
      if (this.position >= this.text.length) { this.clearRest(); return; }
      if (this.paused) this.clearRest();
      this.paused = false;
      do {
        count = yield* this.command(null);
        if (count === 0) return;
      } while (this.searchCalled && this.previousSearch === null);
      if (this.options.clearsScreen && count >= this.linesPerScreen) this.clearScreen();
      this.screenStart = { position: this.position, line: this.currentLine };
    }
  }

  private clearRest(): void {
    if (this.options.clearsLineEnds) this.write(CLEAR_REST);
  }

  private prompt(nextFile: string | null): void {
    if (this.options.clearsLineEnds) this.write(ERASE);
    else if (this.promptLength > 0) this.eraseTo(0);
    const share = nextFile !== null ? `(Next file: ${nextFile})`
      : this.fromPipe || this.size === 0 ? ''
      : `(${Math.trunc((fileTextByteLength(this.text.slice(0, this.position)) * 100) / this.size)}%)`;
    const said = `--More--${share}${this.options.explains ? "[Press space to continue, 'q' to quit.]" : ''}`;
    this.write(STANDOUT);
    this.lineEnd();
    this.write(`${said}${PLAIN}`);
    this.clearRest();
    this.promptLength = said.length;
  }

  private *readCommand(): Keys<Command> {
    for (;;) {
      const key = yield;
      if (/^\d$/.test(key)) { this.digits += key; continue; }
      const number = Number(this.digits);
      this.digits = '';
      if (COMMANDS.has(key)) return { number, key };
      if (key !== ':') continue;
      const action = yield;
      if ('fnp'.includes(action)) return { number: 0, key: `:${action}` };
    }
  }

  private failure(message: string): void {
    if (this.options.clearsLineEnds) this.write(ERASE); else this.eraseTo(0);
    this.promptLength += message.length;
    this.write(`${STANDOUT}${message}${PLAIN}`);
    this.errorShown = !this.errorShown;
  }

  private *command(nextFile: string | null): Keys<number> {
    if (this.errorShown) this.errorShown = false;
    else this.prompt(nextFile);
    this.searchCalled = false;
    let lines: number | null = null;
    while (lines === null) {
      let command = yield* this.readCommand();
      if (command.key === '.') command = this.previousCommand;
      lines = yield* this.obey(command, nextFile);
      this.previousCommand = command;
    }
    this.write('\r');
    return lines;
  }

  private *obey({ number, key }: Command, nextFile: string | null): Keys<number | null> {
    switch (key) {
      case 'b': case '\x02':
        if (this.fromPipe) { this.write(BELL); return -1; }
        return this.backwards(Math.max(1, number));
      case ' ': return number === 0 ? this.linesPerScreen : number;
      case 'z':
        if (number !== 0) this.linesPerScreen = number;
        return this.linesPerScreen;
      case 'd': case '\x04':
        if (number !== 0) this.scrollLength = number;
        return this.scrollLength;
      case 'q': case 'Q': case '\x03': throw new Left();
      case 'f': case '\x06': return this.forwards(Math.max(1, number) * this.linesPerScreen);
      case 's': return this.forwards(Math.max(1, number));
      case '\n':
        if (number !== 0) this.linesPerScreen = number;
        return Math.max(1, number);
      case '\f':
        if (this.fromPipe) { this.write(BELL); return null; }
        this.write(`${CLEAR}\r`);
        this.promptLength = 0;
        this.position = this.screenStart.position;
        this.currentLine = this.screenStart.line;
        return this.linesPerScreen;
      case "'":
        if (this.fromPipe) { this.write(BELL); return null; }
        this.eraseTo(0);
        this.write('\n***Back***\n\n');
        this.position = this.context.position;
        this.currentLine = this.context.line;
        return this.linesPerScreen;
      case '=': this.tell(String(this.currentLine)); return null;
      case ':f': this.tell(this.fromPipe ? `[Not a file] line ${this.currentLine}` : `"${this.files[this.index]}" line ${this.currentLine}`); return null;
      case 'n':
        if (this.previousSearch === null) { this.failure('No previous regular expression'); return null; }
        this.eraseTo(0);
        this.write('/\r');
        this.promptLength = 1;
        this.search(this.previousSearch, Math.max(1, number));
        return this.linesPerScreen - 1;
      case '/': {
        this.eraseTo(0);
        this.write('/');
        this.promptLength = 1;
        const typed = yield* this.typedPattern();
        if (typed === null) { this.write('\r'); return null; }
        this.write('\r');
        this.search(typed, Math.max(1, number));
        return this.linesPerScreen - 1;
      }
      case '?': case 'h':
        if (this.options.clearsScreen) { this.write(`${CLEAR}\r`); this.promptLength = 0; }
        this.eraseTo(0);
        this.write(RUNTIME_HELP);
        this.prompt(nextFile);
        return null;
      case ':n':
        this.write('\r');
        this.eraseTo(0);
        if (this.index + 1 >= this.files.length) throw new Left();
        this.changeFile(1);
        return 0;
      case ':p':
        if (this.fromPipe) { this.write(BELL); return null; }
        this.write('\r');
        this.eraseTo(0);
        this.changeFile(-1);
        return 0;
      default:
        if (!this.options.explains) { this.write(BELL); return null; }
        this.eraseTo(0);
        this.write(`${STANDOUT}[Press 'h' for instructions.]${PLAIN}`);
        this.promptLength = "[Press 'h' for instructions.]".length;
        return null;
    }
  }

  private tell(text: string): void {
    this.eraseTo(0);
    this.write(text);
    this.promptLength = text.length;
  }

  private *typedPattern(): Keys<string | null> {
    let typed = '';
    for (;;) {
      const key = yield;
      if (key === '\n') return typed;
      if (key === '\x03') throw new Left();
      if (key === '\x7f' || key === '\b') {
        if (typed === '') return null;
        typed = typed.slice(0, -1);
        this.promptLength--;
        this.write('\b \b');
        continue;
      }
      typed += key;
      this.promptLength++;
      this.write(key);
    }
  }

  private changeFile(step: number): void {
    this.index = Math.max(0, this.index + step);
    this.write('\n...Skipping \n');
    this.lineEnd();
    this.write(`${step > 0 ? '...Skipping to file ' : '...Skipping back to file '}${this.files[this.index]}\n`);
    this.lineEnd();
    this.write('\n');
    this.index--;
  }

  private backwards(pages: number): number {
    this.eraseTo(0);
    this.write(`...back ${pages} page${pages === 1 ? '' : 's'}\n`);
    this.skipped = Math.max(0, this.currentLine - this.linesPerScreen * (pages + 1) - 1);
    this.position = 0;
    this.currentLine = 0;
    this.skipLines();
    return this.linesPerScreen;
  }

  private forwards(count: number): number {
    this.write('\r');
    this.eraseTo(0);
    this.write('\n');
    this.lineEnd();
    this.write(`...skipping ${count} line${count === 1 ? '' : 's'}`);
    this.lineEnd();
    this.write('\n');
    this.skipped = count;
    this.skipLines();
    const reached = this.skipped === 0;
    this.skipped = 0;
    return reached ? this.linesPerScreen : 0;
  }

  private search(pattern: string, occurrence: number): void {
    this.previousSearch = pattern;
    this.searchCalled = true;
    const start = { position: this.position, line: this.currentLine };
    this.context = start;
    let expression: RegExp;
    try {
      expression = compilePosix(pattern, { extended: false });
    } catch (error) {
      this.failure(error instanceof Error ? error.message : 'Invalid regular expression');
      return;
    }
    let before = start.position;
    let previous = start.position;
    let wanted = occurrence;
    let read = 0;
    while (this.position < this.text.length) {
      const third = before;
      before = previous;
      previous = this.position;
      const end = this.text.indexOf('\n', this.position);
      const line = this.text.slice(this.position, end < 0 ? undefined : end);
      this.position = end < 0 ? this.text.length : end + 1;
      if (end >= 0) this.currentLine++;
      read++;
      if (!expression.test(line) || --wanted > 0) continue;
      if ((read > 1 && this.fromPipe) || read > 3) { this.write('\n'); this.lineEnd(); this.write('...skipping\n'); }
      if (!this.fromPipe) {
        this.currentLine -= Math.min(read, 3);
        this.position = third;
      } else this.eraseTo(0);
      if (this.options.clearsScreen) {
        if (this.options.clearsLineEnds) this.write(`${HOME}${ERASE}`); else this.clearScreen();
      }
      if (this.fromPipe) this.write(`${line}\n`);
      return;
    }
    if (this.fromPipe) { this.write('\nPattern not found\n'); throw new Left(); }
    this.currentLine = start.line;
    this.position = start.position;
    this.failure('Pattern not found');
  }
}

export function printMore(request: MoreRequest): { readonly stdout: string; readonly stderr: string; readonly interleaved: string } {
  const pager = new Pager({ ...request, toTerminal: false });
  pager.run().next();
  return { ...pager.streams, interleaved: pager.take() };
}

export class MoreEngine {
  private readonly pager: Pager;
  private readonly run: Generator<void, void, string>;
  private readonly paper: TextScreen;
  private done: boolean;
  written = '';

  constructor(request: MoreRequest) {
    this.pager = new Pager({ ...request, toTerminal: true });
    this.paper = new TextScreen(request.rows || TERMINFO_LINES, request.cols || TERMINFO_COLUMNS);
    this.run = this.pager.run();
    this.done = this.run.next().done === true;
    this.absorb();
  }

  get exited(): boolean { return this.done; }

  get screen(): EditorScreen { return this.paper.screen; }

  get transcript(): string { return this.paper.transcript; }

  applyKey(input: EditorKeyInput): void {
    if (this.done) return;
    const key = input.ctrl === true && input.key.length === 1 ? String.fromCharCode(input.key.toUpperCase().charCodeAt(0) & 0x1f) : KEYS[input.key] ?? input.key;
    if ([...key].length !== 1) return;
    this.done = this.run.next(key).done === true;
    this.absorb();
  }

  resize(rows: number, cols: number): void {
    this.paper.resize(rows || TERMINFO_LINES, cols || TERMINFO_COLUMNS);
    this.pager.resize(rows || TERMINFO_LINES, cols || TERMINFO_COLUMNS);
  }

  private absorb(): void {
    this.written = this.pager.take();
    this.paper.write(this.written);
  }
}
