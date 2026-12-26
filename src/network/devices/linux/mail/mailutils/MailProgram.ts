import { shortOptions, type LongOption } from '../../commands/Getopt';
import { END_OF_INPUT, INTERRUPT, ToolExit, type Dialogue } from '../../apparmor/utils/PromptDialog';
import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { strerror } from '@/network/core/Errno';
import { SENDMAIL_PATH } from '../PostfixFiles';
import { emailOf, parseAddressList, printableAddresses } from './MailAddress';
import { MAIL_COMMANDS, MAIL_ESCAPES, findEntry, type TableEntry } from './MailCommandTable';
import { formatHeadline } from './MailHeadline';
import type { MailHost } from './MailHost';
import { MAIL_HELP, MAIL_USAGE, MAIL_VERSION_NOTICE } from './MailHelp';
import { MailLetter, type MailAttachment } from './MailLetter';
import { decodedBody, partText, partsOf } from './MailParts';
import { MailVariables } from './MailVariables';
import { readMbox, type MboxMessage, type UserFlag } from './MboxFile';
import { MessageSetError, parseMessageSet, type DeletedMessages } from './MessageSet';
import { headerName } from '../MailContent';

export const MAILUTILS_VERSION = 'mail (GNU Mailutils 3.14)';
const SPOOL = '/var/mail';
const SITE_RC = '/etc/mail.rc';
const SHORT_OPTIONS = 'feHFinNpr:qs:tu:a:E:A:MV?';
const LONG_ONLY = { file: '\u0001', alternative: '\u0002', skipEmpty: '\u0003', encoding: '\u0004', contentType: '\u0005', contentName: '\u0006', contentFilename: '\u0007', help: '?', version: 'V', usage: '\u000b' } as const;
const flag = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: true });
const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'file', letter: LONG_ONLY.file, takesArgument: false, optionalArgument: true },
  flag('exist', 'e'), flag('byname', 'F'), flag('headers', 'H'), flag('ignore', 'i'), flag('norc', 'n'), flag('nosum', 'N'), flag('print', 'p'), flag('read', 'p'),
  valued('return-address', 'r'), flag('quit', 'q'), valued('subject', 's'), flag('to', 't'), valued('user', 'u'), valued('append', 'a'),
  flag('alternative', LONG_ONLY.alternative), flag('skip-empty-attachments', LONG_ONLY.skipEmpty), valued('exec', 'E'), valued('encoding', LONG_ONLY.encoding),
  valued('content-type', LONG_ONLY.contentType), valued('content-name', LONG_ONLY.contentName), valued('content-filename', LONG_ONLY.contentFilename),
  valued('attach', 'A'), flag('mime', 'M'), flag('help', LONG_ONLY.help), flag('version', LONG_ONLY.version), flag('usage', LONG_ONLY.usage),
];
const FLAG_LETTERS: ReadonlyArray<readonly [UserFlag, string]> = [['mboxed', 'M'], ['preserved', 'P'], ['saved', '*'], ['tagged', 'T'], ['shown', 'R']];
const NOT_IN_ESCAPES: ReadonlySet<string> = new Set(['else', 'endif', 'if', 'Followup', 'followup', 'mail', 'Mail', 'Reply', 'Respond', 'reply', 'respond']);
const EMPTY_LIST_NOTICE = {
  retained: 'No fields are currently being retained',
  ignored: 'No fields are currently being ignored',
  unfolded: 'No fields are currently being unfolded',
  sender: 'Sender address is obtained from the envelope',
} as const;
const KILOBYTE = 1024;
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;
const lineCount = (text: string): number => text.split('\n').length - 1;
const byteCount = (text: string): number => new TextEncoder().encode(text).length;

interface Mailbox {
  readonly path: string;
  readonly original: string;
  messages: MboxMessage[];
}

type HeaderListName = keyof typeof EMPTY_LIST_NOTICE;

interface SeededHeader { readonly name: string; readonly value: string; readonly mode: 'replace' | 'append' }

export class MailProgram {
  readonly out: ToolOutput = outputOf();
  private readonly variables = new MailVariables();
  private readonly seeds: SeededHeader[] = [];
  private readonly attachments: MailAttachment[] = [];
  private readonly aliases = new Map<string, string[]>();
  private readonly alternates: string[] = [];
  private readonly headerLists: Record<HeaderListName, string[]> = {
    retained: [], ignored: [], unfolded: ['subject'], sender: ['mail-followup-to', 'reply-to', 'from'],
  };
  private readonly assigned = new Map<string, string>();
  private readonly conditions: boolean[] = [];
  private mode: 'read' | 'send' | 'exist' | 'print' | 'headers' = 'read';
  private interactive: boolean;
  private mailbox: Mailbox = { path: '', original: '', messages: [] };
  private previousPath: string | null = null;
  private readonly mailDomain: string;
  private readingFrom: string | null = null;
  private owner: string;
  private topOfPage = 1;
  private pageMap: number[] = [];
  private cursorLine = 0;
  private subtype: 'mixed' | 'alternative' = 'mixed';
  private skipEmpty = false;

  constructor(private readonly host: MailHost, private readonly args: readonly string[]) {
    this.interactive = host.interactive;
    this.owner = host.user;
    this.mailDomain = host.mailDomain();
  }

  private print(text: string): void { emit(this.out, 'stdout', text); }

  private error(text: string): void {
    const prefix = this.readingFrom !== null ? `${this.readingFrom}: ` : this.interactive ? '' : 'mail: ';
    emit(this.out, 'stderr', `${prefix}${text}\n`);
  }

  private *readLine(prompt: string): Dialogue<string | null> {
    const typed = yield { kind: 'line', prompt: this.interactive ? prompt : '', initial: '', endsAtEof: true, catchesInterrupt: true };
    return typed === END_OF_INPUT ? null : typed;
  }

  private *readField(prompt: string): Dialogue<string | null> {
    const typed = yield* this.readLine(prompt);
    return typed === INTERRUPT ? null : typed;
  }

  *run(): Dialogue<void> {
    const operands = this.readOptions();
    const file = this.chooseFile(operands);
    if (this.variables.isTrue('rc')) yield* this.source(SITE_RC);
    yield* this.source(this.environment('MAILRC') ?? this.absolute('~/.mailrc'));
    for (const command of this.cached) yield* this.execute(command);
    if (!this.interactive) for (const name of ['crt', 'asksub', 'askcc', 'askbcc']) this.variables.unset(name);
    if (this.mode === 'send') {
      this.out.exitCode = yield* this.send(operands, this.byName);
      return;
    }
    yield* this.read(file);
  }

  private readonly cached: string[] = [];
  private byName = false;
  private readRecipients = false;
  private fileOption = false;
  private namedFile: string | null = null;
  private otherUser: string | null = null;

  private fatal(text: string, status = 1): never {
    emit(this.out, 'stderr', `mail: ${text}\n`);
    throw new ToolExit(status);
  }

  private readOptions(): string[] {
    const operands: string[] = [];
    let encoding: string | null = null;
    let contentType: string | null = null;
    let contentName: string | null = null;
    let contentFilename: string | null = null;
    let sends = false;
    for (const item of shortOptions(this.args, SHORT_OPTIONS, LONG_OPTIONS)) {
      if (item.kind === 'operand') { operands.push(item.value); continue; }
      if (item.kind === 'invalid') this.fatal(`unrecognized option '-${item.letter}'`);
      if (item.kind === 'unrecognized') this.fatal(`unrecognized option '${item.token}'`);
      if (item.kind === 'needless-argument') this.fatal(`option '--${item.long}' doesn't allow an argument`);
      if (item.kind === 'missing-argument') this.fatal(`option '${item.long === undefined ? `-${item.letter}` : `--${item.long}`}' requires an argument`);
      const value = item.argument ?? '';
      switch (item.letter) {
        case 'f': this.fileOption = true; break;
        case LONG_ONLY.file: this.fileOption = true; this.namedFile = item.argument ?? null; break;
        case 'e': this.mode = 'exist'; break;
        case 'p': this.mode = 'print'; break;
        case 'H': this.mode = 'headers'; break;
        case 'F': this.byName = true; sends = true; break;
        case 'i': this.cached.push('set ignore'); break;
        case 'n': this.variables.unset('rc'); break;
        case 'N': this.cached.push('set noheader'); break;
        case 'q': this.cached.push('set quit'); break;
        case 'r': this.variables.set('return-address', value); sends = true; break;
        case 's': this.seeds.push({ name: 'Subject', value, mode: 'replace' }); this.cached.push('set noasksub'); sends = true; break;
        case 't': this.readRecipients = true; sends = true; break;
        case 'u': this.otherUser = value; break;
        case 'a': this.seedHeader(value); sends = true; break;
        case 'E': this.cached.push(value); break;
        case 'A':
          this.attachFile(value, contentFilename, contentName, contentType, encoding);
          contentName = contentFilename = null;
          this.cached.push('set mime');
          sends = true;
          break;
        case 'M': this.cached.push('set mime'); break;
        case LONG_ONLY.alternative: this.subtype = 'alternative'; break;
        case LONG_ONLY.skipEmpty: this.skipEmpty = true; break;
        case LONG_ONLY.encoding: encoding = value; this.cached.push('set mime'); break;
        case LONG_ONLY.contentType: contentType = value; this.cached.push('set mime'); break;
        case LONG_ONLY.contentName: contentName = value; break;
        case LONG_ONLY.contentFilename: contentFilename = value; break;
        case LONG_ONLY.version: this.print(MAIL_VERSION_NOTICE); throw new ToolExit(0);
        case LONG_ONLY.usage: this.print(MAIL_USAGE); throw new ToolExit(0);
        default: this.print(MAIL_HELP); throw new ToolExit(0);
      }
    }
    if (sends && this.fileOption) this.fatal('conflicting options');
    if (this.readRecipients) operands.length = 0;
    if (sends || (operands.length > 0 && !this.fileOption)) this.mode = 'send';
    return operands;
  }

  private chooseFile(operands: readonly string[]): string {
    if (this.fileOption) {
      if (operands.length > (this.namedFile === null ? 1 : 0)) this.fatal('-f requires at most one command line argument');
      return this.absolute(this.namedFile ?? operands[0] ?? (this.otherUser === null ? '~/mbox' : `~${this.otherUser}/mbox`));
    }
    if (this.otherUser !== null) this.owner = this.otherUser;
    return this.systemMailbox();
  }

  private systemMailbox(): string { return `${SPOOL}/${this.owner}`; }

  private absolute(name: string): string {
    if (name === '#' && this.previousPath !== null) return this.previousPath;
    if (name === '&') return this.mboxPath();
    if (name.startsWith('%')) return name === '%' ? `${SPOOL}/${this.host.user}` : `${SPOOL}/${name.slice(1)}`;
    if (/^[+=]/.test(name)) return this.absolute(`${this.variables.text('folder') ?? '~/Mail'}/${name.slice(1)}`);
    const [, user, rest] = /^~([^/]*)(.*)$/s.exec(name) ?? [];
    if (rest !== undefined) return `${this.host.homeOf(user === '' ? this.host.user : user) ?? `~${user}`}${rest}`;
    return this.host.absolute(name);
  }

  private mboxPath(): string { return this.absolute(this.environment('MBOX') ?? '~/mbox'); }

  private seedHeader(text: string): void {
    const colon = text.indexOf(':');
    if (colon < 0) this.error(`Invalid header: ${text}`);
    else this.seeds.push({ name: text.slice(0, colon), value: text.slice(colon + 1).trimStart(), mode: 'append' });
  }

  private sendHeader(operands: readonly string[]): number {
    const [name, value] = operands;
    if (value !== undefined) this.seeds.push({ name: name.replace(/:$/, ''), value, mode: 'append' });
    else if (name?.includes(':') === true) this.seedHeader(name);
    else this.print(this.seeds.filter((seed) => name === undefined || seed.name === name).map((seed) => `${seed.name}: ${seed.value}\n`).join(''));
    return 0;
  }

  private attachFile(path: string, fileName: string | null, name: string | null, type: string | null, encoding: string | null): void {
    const content = this.host.read(this.host.absolute(path));
    if (typeof content !== 'string') {
      if (content.failure === 'ENOENT') this.fatal(`${path}: file does not exist`);
      if (content.failure === 'EISDIR') this.fatal(`${path}: not a regular file or FIFO`);
      this.fatal(`can't open file ${path}: ${strerror(content.failure)}`);
    }
    const shown = fileName ?? path;
    this.attachments.push({
      text: content, name, fileName: shown.slice(shown.lastIndexOf('/') + 1), contentType: this.withCharset(type ?? 'text/plain'), encoding: encoding ?? 'base64', inline: false,
    });
  }

  private withCharset(type: string): string {
    const charset = /\.([^@]+)/.exec(this.environment('LC_ALL') ?? this.environment('LANG') ?? '')?.[1];
    return type.startsWith('text/') && !type.includes('charset=') && charset !== undefined ? `${type}; charset=${charset}` : type;
  }

  private *source(path: string): Dialogue<void> {
    const text = this.host.read(path);
    if (typeof text !== 'string') {
      if (text.failure !== 'ENOENT') this.error(`Cannot open \`${path}': ${strerror(text.failure)}`);
      return;
    }
    const wasInteractive = this.interactive;
    this.interactive = false;
    for (const [index, line] of text.replace(/\n$/, '').split('\n').entries()) {
      this.readingFrom = `mail: ${path}:${index + 1}`;
      yield* this.execute(line.trim());
    }
    this.readingFrom = null;
    this.interactive = wasInteractive;
  }

  private *read(path: string): Dialogue<void> {
    if (!this.open(path) && this.mode !== 'read') { this.noMail(); return; }
    const total = this.mailbox.messages.length;
    if (this.mode === 'exist') { this.out.exitCode = total < 1 ? 1 : 0; return; }
    if (total === 0) { this.noMail(); return; }
    if (this.mode === 'print' || this.mode === 'headers') {
      yield* this.execute(this.mode === 'print' ? 'print *' : 'from *');
      return;
    }
    if (this.variables.isTrue('header')) {
      yield* this.execute('summary');
      yield* this.execute('headers');
    }
    for (;;) {
      if (this.variables.isTrue('autoinc')) this.incorporate();
      let line = yield* this.readLine(this.variables.text('prompt') ?? '');
      if (line === INTERRUPT) { this.error('Interrupt'); continue; }
      while (line !== null && line.endsWith('\\')) {
        const next: string | null = yield* this.readLine(this.variables.text('prompt') ?? '');
        line = line.slice(0, -1) + (next ?? '');
        if (next === null) break;
      }
      if (line === null) {
        if (!this.variables.isTrue('ignoreeof')) break;
        this.error('Use "quit" to quit.');
        if (!this.interactive || !this.host.hasTerminal) break;
        continue;
      }
      yield* this.execute(line.trim());
    }
    this.print('\n');
    yield* this.execute('quit');
  }

  private noMail(): void {
    if (this.fileOption) this.print(`"${this.mailbox.path}": 0 messages\n`);
    else this.print(`No mail for ${this.owner}\n`);
    this.out.exitCode = 1;
  }

  private open(path: string): boolean {
    const text = this.host.read(path);
    this.mailbox = { path, original: typeof text === 'string' ? text : '', messages: typeof text === 'string' ? readMbox(text) : [] };
    this.topOfPage = 1;
    this.pageMap = [];
    this.cursorLine = 0;
    if (typeof text === 'string' || text.failure === 'ENOENT') return true;
    this.error(`Cannot open mailbox ${path}: ${strerror(text.failure)}`);
    return false;
  }

  private incorporate(): boolean {
    const { path, original } = this.mailbox;
    const text = this.host.read(path);
    if (path === '' || typeof text !== 'string' || text === original || !text.startsWith(original)) return false;
    this.mailbox = { path, original: text, messages: [...this.mailbox.messages, ...readMbox(text.slice(original.length))] };
    this.pageMap = [];
    this.print('New mail has arrived.\n');
    return true;
  }

  private get total(): number { return this.mailbox.messages.length; }

  private message(number: number): MboxMessage { return this.mailbox.messages[number - 1]; }

  private get pageSize(): number { return this.variables.number('screen') ?? this.host.lines - 2; }

  private listFrom(start: number): number[] {
    const listed: number[] = [];
    for (let number = Math.max(start, 1); number <= this.total && listed.length < this.pageSize; number++) if (!this.message(number).deleted) listed.push(number);
    return listed;
  }

  private page(): readonly number[] {
    if (this.pageMap.length === 0) {
      this.pageMap = this.listFrom(this.topOfPage);
      this.cursorLine = Math.max(0, Math.min(this.cursorLine, this.pageMap.length - 1));
    }
    return this.pageMap;
  }

  private get cursor(): number { return this.page()[this.cursorLine] ?? 0; }

  private moveCursor(number: number): void {
    if (this.total === 0) return;
    const line = this.page().indexOf(number);
    if (line >= 0) { this.cursorLine = line; return; }
    this.topOfPage = number;
    this.cursorLine = 0;
    this.pageMap = [];
    this.fillBackwards();
  }

  private fillBackwards(): void {
    const page = this.page();
    if (page.length === 0 || page.length >= this.pageSize) return;
    let added = 0;
    for (let number = page[0] - 1; number >= 1 && page.length + added < this.pageSize; number--) {
      if (this.message(number).deleted) continue;
      this.topOfPage = number;
      added++;
    }
    this.pageMap = this.listFrom(this.topOfPage);
    this.cursorLine += added;
  }

  private scroll(offset: number): boolean {
    const [first] = this.page();
    if (first === undefined) return false;
    const start = offset < 0 && -offset > first ? 1 : first + offset;
    const listed = this.listFrom(start);
    if (listed.length === 0 || (offset < 0 && listed[0] === this.topOfPage)) return false;
    this.topOfPage = listed[0];
    this.pageMap = listed;
    this.cursorLine = Math.min(this.cursorLine, listed.length - 1);
    this.fillBackwards();
    return true;
  }

  private numbers(words: readonly string[], command: string, deleted: DeletedMessages = 'skipped'): number[] {
    return parseMessageSet(words, {
      command, total: this.total, cursor: this.cursor, message: (number) => this.message(number), senderOf: (message) => this.senderOf(message),
    }, deleted);
  }

  private senderOf(message: MboxMessage): string {
    const [address] = this.variables.isTrue('fromfield') ? parseAddressList(message.header('From') ?? '') : [];
    if (address === undefined) return message.header('From') ?? message.sender;
    const [to] = this.variables.isTrue('showto') && this.isMyName(emailOf(address, this.mailDomain)) ? parseAddressList(message.header('To') ?? '') : [];
    const shown = to ?? address;
    return shown.personal ?? emailOf(shown, this.mailDomain);
  }

  private isMyName(email: string): boolean {
    const mine = this.owner.toLowerCase();
    const wanted = email.toLowerCase();
    return wanted === mine || wanted === `${mine}@${this.mailDomain.toLowerCase()}` || this.alternates.some((name) => name.toLowerCase() === wanted);
  }

  private headline(number: number): string {
    const message = this.message(number);
    return formatHeadline(this.variables.text('headline') ?? '', this.host.columns, (letter) => {
      switch (letter) {
        case '>': return number === this.cursor ? '>' : ' ';
        case '<': return number === this.cursor ? '<' : ' ';
        case 'a': return FLAG_LETTERS.find(([userFlag]) => message.userFlags.has(userFlag))?.[1] ?? (message.isRecent ? 'N' : message.isRead ? ' ' : 'U');
        case 'm': return String(number);
        case 'f': return this.senderOf(message);
        case 'd': return message.date.slice(0, 16);
        case 'l': case 'L': return String(message.lineCount);
        case 'o': return String(message.size);
        case 's': return (message.header('Subject') ?? '').replace(/\n[ \t]+/g, ' ');
        case 'S': return message.has('Subject') ? `"${message.header('Subject')}"` : '';
        default: return '';
      }
    });
  }

  private *show(text: string): Dialogue<void> {
    const limit = this.variables.number('crt') ?? (this.variables.isTrue('crt') ? this.host.lines - 2 : 0);
    if (this.host.hasTerminal && this.interactive && limit > 0 && lineCount(text) > limit) yield { kind: 'pager', text };
    else this.print(text);
  }

  *execute(line: string): Dialogue<number> {
    if (line.startsWith('#')) return 0;
    if (line === '' && !this.interactive) return 0;
    const words = wordsOf(line === '' ? 'next' : line);
    if (words === null) {
      this.error(`"${line}": missing closing quote`);
      return 1;
    }
    if (words.length === 1 && (/^0*[1-9]\d*$/.test(words[0]) || /^[\^$]$/.test(words[0]))) words.unshift('print');
    let found = findEntry(MAIL_COMMANDS, words[0]);
    if (found === undefined) {
      const contracted = /^(.[a-zA-Z]*?(?=[^a-zA-Z]*$))([^a-zA-Z]+)$/.exec(words[0]);
      if (contracted !== null) {
        words.splice(0, 1, contracted[1], contracted[2]);
        found = findEntry(MAIL_COMMANDS, words[0]);
      }
    }
    const skipping = this.conditions.includes(false);
    if (skipping && !['if', 'else', 'endif'].includes(found?.long ?? '')) return 0;
    if (found === undefined) {
      this.error(`Unknown command: ${words[0]}`);
      return 1;
    }
    try {
      return yield* this.dispatch(found, words);
    } catch (error) {
      if (!(error instanceof MessageSetError)) throw error;
      this.error(error.message);
      return 1;
    }
  }

  private *dispatch({ short, long }: TableEntry, words: readonly string[]): Dialogue<number> {
    const operands = words.slice(1);
    const [command] = words;
    switch (long === '' ? short : long) {
      case 'print': case 'type': case 'dp': case 'dt':
        if (long === 'dp' || long === 'dt') return yield* this.deleteAndPrint(operands, command);
        return yield* this.printMessages(operands, command, true);
      case 'Print': case 'Type': return yield* this.printMessages(operands, command, false);
      case 'next': case '+': return yield* this.next(operands, command);
      case 'previous': case '-': return yield* this.previous(operands, command);
      case 'headers': return operands.length > 0 ? this.each(operands, command, 'skipped', (number) => { this.print(`${this.headline(number)}\n`); }) : this.printPage();
      case 'from': return this.each(operands, command, 'skipped', (number) => { this.print(`${this.headline(number)}\n`); });
      case 'z': return this.scrollPage(words);
      case 'summary': this.summary(); return 0;
      case 'delete': return this.delete(operands, command);
      case 'undelete': return this.each(operands, command, 'accepted', (number, message) => {
        message.deleted = false;
        message.userFlags.delete('preserved');
        message.userFlags.delete('mboxed');
        this.markRead(message);
        this.pageMap = [];
        void number;
      });
      case 'unread': return this.each(operands, command, 'accepted', (_number, message) => { message.markUnread(); message.userFlags.delete('shown'); });
      case 'hold': case 'preserve': return this.flagEach(operands, command, 'accepted', 'preserved', 'mboxed');
      case 'mbox': return this.flagEach(operands, command, 'refused', 'mboxed', 'preserved');
      case 'touch': return this.flagEach(operands, command, 'refused', 'touched', null);
      case 'tag': return this.each(operands, command, 'skipped', (_number, message) => { message.userFlags.add('tagged'); });
      case 'untag': return this.each(operands, command, 'skipped', (_number, message) => { message.userFlags.delete('tagged'); });
      case 'size': return this.each(operands, command, 'accepted', (number, message) => {
        this.print(`${number === this.cursor ? '>' : ' '}${String(number).padStart(2)} ${String(message.lineCount).padStart(3)}/${String(message.size).padEnd(5)}\n`);
      });
      case 'top': return this.each(operands, command, 'refused', (number, message) => {
        this.print(message.text().split('\n').slice(0, this.variables.number('toplines') ?? 5).map((line) => `${line}\n`).join(''));
        this.moveCursor(number);
        this.markRead(message);
      });
      case '=': return this.showCursor(operands, command);
      case 'save': return this.save(operands, command, 'saved');
      case 'copy': return this.save(operands, command, null);
      case 'Save': return this.saveByName(operands, command, 'saved');
      case 'Copy': return this.saveByName(operands, command, null);
      case 'write': case 'Write': return this.write(operands, command, long === 'Write');
      case 'pipe': case '|': return this.pipe(operands, command);
      case 'reply': case 'respond': return yield* this.reply(operands, command, !this.variables.isTrue('flipr'), false);
      case 'Reply': case 'Respond': return yield* this.reply(operands, command, this.variables.isTrue('flipr'), false);
      case 'followup': return yield* this.reply(operands, command, true, true);
      case 'Followup': return yield* this.reply(operands, command, false, true);
      case 'mail': return yield* this.send(operands, false);
      case 'Mail': return yield* this.send(operands, true);
      case 'file': case 'folder': return yield* this.changeFile(operands, command);
      case 'quit':
        this.close();
        throw new ToolExit(this.out.exitCode);
      case 'exit': case 'xit': throw new ToolExit(0);
      case 'help': case '?': return this.help(MAIL_COMMANDS, operands);
      case 'list': case '*': return this.listCommands();
      case 'alias': case 'group': return this.alias(operands);
      case 'unalias':
        if (operands.length === 0) { this.error('unalias requires at least one argument'); return 1; }
        for (const name of operands) this.aliases.delete(name);
        return 0;
      case 'alternates':
        if (operands.length === 0) this.print(this.alternates.length === 0 ? '' : `${this.alternates.join(' ')}\n`);
        else this.alternates.splice(0, this.alternates.length, ...operands);
        return 0;
      case 'retain': return this.headerList('retained', operands);
      case 'discard': case 'ignore': return this.headerList('ignored', operands);
      case 'unfold': return this.headerList('unfolded', operands);
      case 'nounfold': return this.headerList('unfolded', operands, true);
      case 'sendheader': return this.sendHeader(operands);
      case 'sen': return this.headerList('sender', operands);
      case 'nos':
        if (operands.length === 0) this.headerLists.sender.length = 0;
        return this.headerList('sender', operands, true);
      case 'decode': return yield* this.decode(operands, command);
      case 'struct': return this.structure(operands, command);
      case 'envelope': return this.each(operands, command, 'skipped', (_number, message) => { this.print(`${message.sender} ${message.date}\n`); });
      case 'incorporate':
        if (!this.incorporate()) this.print(`No new mail for ${this.owner}\n`);
        return 0;
      case 'folders': return this.listFolders();
      case 'setenv': return this.setEnvironment(operands);
      case 'set': case 'setq': return this.set(operands);
      case 'unset': return this.set(operands.map((name) => `no${name}`));
      case 'echo': this.print(`${operands.map((word) => this.expanded(word)).join(' ')}\n`); return 0;
      case 'version': this.print(`${MAILUTILS_VERSION}\n`); return 0;
      case 'shell': case '!': return this.shell(command === '!' || !command.startsWith('!') ? operands : [command.slice(1), ...operands]);
      case 'cd': case 'chdir': return this.changeDirectory(operands);
      case 'source':
        if (operands.length !== 1) { this.error('source requires a single argument'); return 1; }
        yield* this.source(this.absolute(operands[0]));
        return 0;
      case 'if': return this.ifCondition(operands);
      case 'else':
        if (this.conditions.length === 0) { this.error('else without matching if'); return 1; }
        this.conditions.push(!this.conditions.pop()!);
        return 0;
      case 'endif':
        if (this.conditions.pop() === undefined) this.error('endif without matching if');
        return 1;
      default: return 0;
    }
  }

  private each(operands: readonly string[], command: string, deleted: DeletedMessages, act: (number: number, message: MboxMessage) => void): number {
    for (const number of this.numbers(operands, command, deleted)) act(number, this.message(number));
    return 0;
  }

  private flagEach(operands: readonly string[], command: string, deleted: DeletedMessages, given: UserFlag, taken: UserFlag | null): number {
    return this.each(operands, command, deleted, (number, message) => {
      if (taken !== null) message.userFlags.delete(taken);
      message.userFlags.add(given);
      this.moveCursor(number);
    });
  }

  private markRead(message: MboxMessage): void {
    message.markRead();
    message.userFlags.add('shown');
  }

  private printPage(): number {
    for (const number of this.page()) this.print(`${this.headline(number)}\n`);
    return 0;
  }

  private scrollPage(words: readonly string[]): number {
    const [, sign, count] = /^z\s*([-+.]?)\s*(\d*)$/.exec(words.join(' ')) ?? [];
    if (sign === undefined || (sign === '' && count !== '')) { this.error('Bad arguments for the scrolling command'); return 1; }
    if (sign === '.' && count !== '') { this.error('Argument not applicable for z'); return 1; }
    if (count !== '' && Number(count) === 0) { this.error('Bad number of pages'); return 1; }
    const pages = count === '' ? 1 : Number(count);
    if (sign !== '.' && !this.scroll((sign === '-' ? -1 : 1) * pages * this.pageSize)) {
      this.print(`On ${sign === '-' ? 'first' : 'last'} screenful of messages\n`);
      return 0;
    }
    return this.printPage();
  }

  private summary(): void {
    const { messages } = this.mailbox;
    const counts = [
      [messages.filter((message) => message.isRecent).length, 'new'],
      [messages.filter((message) => message.isSeen && !message.isRead).length, 'unread'],
      [messages.filter((message) => message.deleted).length, 'deleted'],
    ] as const;
    this.print(`"${this.mailbox.path}": ${plural(this.total, 'message')}${counts.map(([count, what]) => (count > 0 ? ` ${count} ${what}` : '')).join('')}\n`);
    const first = (wanted: (message: MboxMessage) => boolean): number => messages.findIndex((message) => !message.deleted && wanted(message)) + 1;
    this.moveCursor(first((message) => message.isRecent) || first((message) => message.isSeen && !message.isRead) || 1);
  }

  private isVisible(header: string): boolean {
    const name = headerName(header);
    const { retained, ignored } = this.headerLists;
    return retained.length > 0 ? retained.includes(name) : !ignored.includes(name);
  }

  private displayed(message: MboxMessage, visibleOnly: boolean): string {
    if (!visibleOnly) return message.text();
    const headers = message.headers.filter((header) => this.isVisible(header))
      .map((header) => (this.headerLists.unfolded.includes(headerName(header)) ? header.replace(/\n[ \t]+/g, ' ') : header));
    return `${headers.map((header) => `${header}\n`).join('')}\n${message.bodyText()}`;
  }

  private *printMessages(operands: readonly string[], command: string, visibleOnly: boolean): Dialogue<number> {
    for (const number of this.numbers(operands, command)) {
      const message = this.message(number);
      const envelope = this.variables.isTrue('showenvelope') ? `From ${message.sender} ${message.date}\n` : '';
      yield* this.show(envelope + this.displayed(message, visibleOnly));
      this.markRead(message);
      this.moveCursor(number);
    }
    return 0;
  }

  private *decode(operands: readonly string[], command: string): Dialogue<number> {
    const rule = `+${'-'.repeat(this.host.columns - 2)}+\n`;
    for (const number of this.numbers(operands, command)) {
      const message = this.message(number);
      for (const part of partsOf(message, String(number))) {
        this.print(`${rule}| Message=${part.path}\n| Type=${part.type}\n| Encoding=${part.encoding}\n${rule}`);
        const headers = part.path === String(number) ? part.content.headers.filter((header) => this.isVisible(header)) : part.content.headers;
        yield* this.show(`${headers.map((header) => `${header}\n`).join('')}\n${decodedBody(part)}`);
      }
      this.markRead(message);
    }
    return 0;
  }

  private structure(operands: readonly string[], command: string): number {
    return this.each(operands, command, 'skipped', (number, message) => {
      for (const part of partsOf(message, String(number))) {
        const size = byteCount(partText(part));
        const shown = size < KILOBYTE ? ` ${String(size).padStart(4)}`
          : size < KILOBYTE ** 2 ? `${String(Math.floor(size / KILOBYTE)).padStart(4)}K` : `${String(Math.floor(size / KILOBYTE ** 2)).padStart(4)}M`;
        this.print(`${part.path.padEnd(16)} ${part.type.padEnd(25)}${shown}\n`);
      }
      this.markRead(message);
    });
  }

  private listFolders(): number {
    const folder = this.variables.text('folder');
    if (folder === null) { this.error('No value set for "folder"'); return 1; }
    this.print(this.host.shell(`${this.environment('LISTER') ?? 'ls'} '${this.absolute(/^[/~]/.test(folder) ? folder : `~/${folder}`)}'`));
    return 0;
  }

  private environment(name: string): string | undefined { return this.assigned.get(name) ?? this.host.environment(name); }

  private setEnvironment(settings: readonly string[]): number {
    if (settings.length === 0) this.print(this.host.shell('env'));
    for (const setting of settings) {
      const equals = setting.indexOf('=');
      this.assigned.set(equals < 0 ? setting : setting.slice(0, equals), equals < 0 ? '' : setting.slice(equals + 1));
    }
    return 0;
  }

  private *next(operands: readonly string[], command: string): Dialogue<number> {
    let number = this.cursor;
    if (operands.length > 0) [number] = this.numbers(operands, command);
    else if (number === 0) throw new MessageSetError('No applicable message');
    else if (this.message(number).userFlags.has('shown')) {
      number++;
      while (number <= this.total && this.message(number).deleted) number++;
      if (number > this.total) throw new MessageSetError('No applicable message');
    }
    this.moveCursor(number);
    return yield* this.execute('print');
  }

  private *previous(operands: readonly string[], command: string): Dialogue<number> {
    let number = this.cursor - 1;
    if (operands.length > 0) [number] = this.numbers(operands, command);
    else {
      while (number > 0 && this.message(number).deleted) number--;
      if (number < 1) throw new MessageSetError('No applicable message');
    }
    this.moveCursor(number);
    return yield* this.execute('print');
  }

  private delete(operands: readonly string[], command: string): number {
    this.each(operands, command, 'skipped', (_number, message) => {
      message.deleted = true;
      message.userFlags.delete('preserved');
    });
    this.pageMap = [];
    return 0;
  }

  private *deleteAndPrint(operands: readonly string[], command: string): Dialogue<number> {
    this.delete(operands, command);
    if (this.cursor === 0) return 0;
    return yield* this.execute('print');
  }

  private showCursor(operands: readonly string[], command: string): number {
    if (operands.length > 1) return 1;
    if (operands.length === 1) this.moveCursor(this.numbers(operands, command, 'refused')[0]);
    else if (this.cursor === 0) throw new MessageSetError('No applicable message');
    this.print(`${this.cursor}\n`);
    return 0;
  }

  private stored(path: string, text: string): boolean {
    const failure = this.host.write(path, text, true);
    if (failure === null) return true;
    this.error(`Cannot open output file ${path}: ${strerror(failure)}`);
    return false;
  }

  private appendTo(path: string, numbers: readonly number[], mark: 'saved' | null): number {
    const texts = numbers.map((number) => {
      const message = this.message(number);
      return `From ${message.sender} ${message.date}\n${message.text()}`;
    });
    const text = texts.join('');
    if (!this.stored(path, text)) return 1;
    if (mark !== null) for (const number of numbers) this.message(number).userFlags.add(mark);
    this.reportWritten(path, text);
    return 0;
  }

  private reportWritten(path: string, text: string): void {
    this.print(`"${path}" ${String(lineCount(text)).padStart(3)}/${String(byteCount(text)).padEnd(5)}\n`);
  }

  private save(operands: readonly string[], command: string, mark: 'saved' | null): number {
    const path = operands.length === 0 ? this.mboxPath() : this.absolute(operands[operands.length - 1]);
    return this.appendTo(path, this.numbers(operands.slice(0, -1), command, 'refused'), mark);
  }

  private saveByName(operands: readonly string[], command: string, mark: 'saved' | null): number {
    const numbers = this.numbers(operands, command, 'refused');
    return this.appendTo(this.absolute(this.outFolder(this.senderFile(numbers[0]))), numbers, mark);
  }

  private senderFile(number: number): string {
    const message = this.message(number);
    const [address] = parseAddressList(this.replyAddress(message));
    return address?.localPart ?? message.sender;
  }

  private outFolder(name: string): string {
    const folder = this.variables.text('outfolder') ?? (this.variables.isTrue('outfolder') ? this.variables.text('folder') : null);
    return folder === null || /^[/~+]/.test(name) ? name : `${folder}/${name}`;
  }

  private write(operands: readonly string[], command: string, bySender: boolean): number {
    const numbers = this.numbers(bySender ? operands : operands.slice(0, -1), command);
    const path = this.absolute(bySender ? this.senderFile(numbers[0]) : operands[operands.length - 1] ?? String(this.cursor));
    const text = numbers.map((number) => this.message(number).bodyText()).join('');
    const failure = this.host.write(path, text, true);
    if (failure !== null) { this.error(`can't open ${path}: ${strerror(failure)}`); return 1; }
    for (const number of numbers) this.message(number).userFlags.add('saved');
    this.reportWritten(path, text);
    return 0;
  }

  private pipe(operands: readonly string[], command: string): number {
    const program = operands[operands.length - 1] ?? this.variables.text('cmd');
    if (program === null) { this.error('No value set for "cmd"'); return 1; }
    const numbers = this.numbers(operands.slice(0, -1), command);
    this.print(this.host.shell(program, numbers.map((number) => `${this.message(number).text()}${this.variables.isTrue('page') ? '\f\n' : ''}`).join('')));
    for (const number of numbers) this.markRead(this.message(number));
    return 0;
  }

  private *changeFile(operands: readonly string[], command: string): Dialogue<number> {
    if (operands.length === 0) { this.summary(); return 0; }
    if (operands.length > 1) { this.error(`${command} takes only one argument`); return 1; }
    const path = this.absolute(operands[0]);
    const content = this.host.read(path);
    if (typeof content !== 'string') { this.error(`Cannot open mailbox ${path}: ${strerror(content.failure)}`); return 1; }
    const { path: left } = this.mailbox;
    this.close();
    this.previousPath = left;
    this.open(path);
    if (this.variables.isTrue('header')) {
      yield* this.execute('summary');
      yield* this.execute('headers');
    }
    return 0;
  }

  private close(): void {
    const { path, messages } = this.mailbox;
    if (path === '') return;
    const isSystem = path === `${SPOOL}/${this.host.user}`;
    const hold = !isSystem || this.variables.isTrue('hold');
    const keepSaved = !isSystem || this.variables.isTrue('keepsave');
    const leaving: MboxMessage[] = [];
    if (!this.variables.isTrue('readonly')) {
      for (const message of messages.filter((candidate) => !candidate.deleted)) {
        const { userFlags } = message;
        const done = isSystem && (userFlags.has('shown') || userFlags.has('touched'));
        const saved = isSystem && !done && userFlags.has('saved');
        if (userFlags.has('preserved')) continue;
        if (userFlags.has('mboxed') || (done && !hold) || (saved && keepSaved && !hold)) leaving.push(message);
        else if (saved && !keepSaved) message.deleted = true;
      }
      this.moveToMbox(leaving);
      this.rewrite();
    }
    this.print(`Held ${plural(this.total, 'message')} in ${path}\n`);
    this.mailbox = { path: '', original: '', messages: [] };
  }

  private moveToMbox(leaving: readonly MboxMessage[]): void {
    if (leaving.length === 0) return;
    const path = this.mboxPath();
    const known = this.host.read(path);
    if (typeof known !== 'string' && known.failure !== 'ENOENT') { this.error(`Cannot open mailbox ${path}: ${strerror(known.failure)}`); return; }
    const text = leaving.reduce((mailbox, message) => message.appendedTo(mailbox, this.host.nowSeconds()), typeof known === 'string' ? known : '');
    const failure = this.host.write(path, text, false);
    if (failure !== null) { this.error(`Cannot open mailbox ${path}: ${strerror(failure)}`); return; }
    for (const message of leaving) message.deleted = true;
    this.print(`Saved ${plural(leaving.length, 'message')} in ${path}\n`);
  }

  private rewrite(): void {
    const { path, original } = this.mailbox;
    const arrived = this.host.read(path);
    const later = typeof arrived === 'string' && arrived.startsWith(original) ? readMbox(arrived.slice(original.length)) : [];
    this.mailbox.messages = [...this.mailbox.messages.filter((message) => !message.deleted), ...later];
    for (const message of this.mailbox.messages) message.markSeen();
    const failure = this.host.write(path, this.mailbox.messages.map((message) => message.serialized()).join(''), false);
    if (failure !== null) this.error(`Cannot open mailbox ${path}: ${strerror(failure)}`);
  }

  private help(table: readonly TableEntry[], operands: readonly string[]): number {
    if (operands.length === 0) {
      this.print(table.filter(({ synopsis }) => synopsis !== '').map(({ synopsis }) => `${synopsis}\n`).join(''));
      return 0;
    }
    let status = 0;
    for (const word of operands) {
      const synopsis = findEntry(table, word)?.synopsis ?? '';
      if (synopsis === '') status = 1;
      this.print(synopsis === '' ? `Unknown command: ${word}\n` : `${synopsis}\n`);
    }
    return status;
  }

  private listCommands(): number {
    let position = 0;
    let text = '';
    for (const { short, long } of MAIL_COMMANDS) {
      const name = long === '' ? short : long;
      position += name.length + 1;
      if (position >= this.host.columns) {
        position = name.length + 1;
        text += '\n';
      }
      text += `${name} `;
    }
    this.print(`${text}\n`);
    return 0;
  }

  private alias(operands: readonly string[]): number {
    const [name, ...addresses] = operands;
    const describe = (group: string, members: readonly string[]): string => `${group}    ${members.join(' ')}\n`;
    if (name === undefined) this.print([...this.aliases].map(([group, members]) => describe(group, members)).join(''));
    else if (addresses.length === 0) {
      const members = this.aliases.get(name);
      if (members === undefined) this.error(`"${name}": not a group`);
      else this.print(describe(name, members));
    } else this.aliases.set(name, [...(this.aliases.get(name) ?? []), ...addresses]);
    return 0;
  }

  private expandAlias(name: string, visited: ReadonlySet<string> = new Set()): string | null {
    const members = this.aliases.get(name);
    if (members === undefined || visited.has(name)) return null;
    const seen = new Set([...visited, name]);
    return members.map((member) => this.expandAlias(member, seen) ?? member).join(',');
  }

  private headerList(list: HeaderListName, names: readonly string[], removing = false): number {
    const known = this.headerLists[list];
    if (names.length === 0) this.print(known.length === 0 ? `${EMPTY_LIST_NOTICE[list]}\n` : known.map((name) => `${name}\n`).join(''));
    for (const name of names.map((word) => word.toLowerCase())) {
      const at = known.indexOf(name);
      if (removing && at >= 0) known.splice(at, 1);
      else if (!removing && at < 0) known.push(name);
    }
    return 0;
  }

  private set(settings: readonly string[]): number {
    if (settings.length === 0) this.print(this.variables.listing());
    for (const setting of settings) {
      const equals = setting.indexOf('=');
      if (equals < 0 && setting.startsWith('no')) this.variables.unset(setting.slice(2));
      else if (equals < 0) this.variables.set(setting, true);
      else {
        const value = setting.slice(equals + 1);
        this.variables.set(setting.slice(0, equals), /^\d+$/.test(value) ? Number(value) : value);
      }
    }
    return 0;
  }

  private expanded(word: string): string {
    return word.replace(/\$(?:\{(\w+)\}|(\w+))/g, (_match, braced, bare) => this.environment(braced ?? bare) ?? '');
  }

  private shell(words: readonly string[]): number {
    this.print(this.host.shell(words.length === 0 ? '' : words.join(' ')));
    return 0;
  }

  private changeDirectory(operands: readonly string[]): number {
    if (operands.length > 1) return 1;
    const failure = this.host.changeDirectory(this.absolute(operands[0] ?? '~'));
    if (failure !== null) this.error(failure);
    return failure === null ? 0 : 1;
  }

  private ifCondition(operands: readonly string[]): number {
    if (operands.length !== 1) { this.error('if requires an argument: s | r | t'); return 1; }
    const cases: Readonly<Record<string, boolean>> = { s: this.mode === 'send', r: this.mode === 'read', t: this.host.interactive };
    const condition = cases[operands[0]];
    if (condition === undefined) { this.error('Valid if arguments are: s | r | t'); return 1; }
    this.conditions.push(condition);
    return 0;
  }

  private newLetter(): MailLetter {
    const letter = new MailLetter(this.mailDomain);
    for (const { name, value, mode } of this.seeds) {
      if (mode === 'replace') letter.replace(name, value);
      else letter.append(name, value);
    }
    return letter;
  }

  private *send(recipients: readonly string[], bySender: boolean): Dialogue<number> {
    const letter = this.newLetter();
    const files = recipients.filter((recipient) => /^[/.|]/.test(recipient));
    if (recipients.length === 0) {
      if (this.interactive) letter.replace('To', yield* this.readField('To: '));
      else if (this.readRecipients) {
        if (!(yield* this.readHeaders(letter))) { this.error('Errors parsing message'); return 1; }
      } else {
        this.error('No recipients specified');
        return 1;
      }
    }
    for (const recipient of recipients) if (!files.includes(recipient)) letter.merge('To', recipient);
    if (this.interactive) {
      if (this.variables.isTrue('askcc')) letter.replace('Cc', yield* this.readField('Cc: '));
      if (this.variables.isTrue('askbcc')) letter.replace('Bcc', yield* this.readField('Bcc: '));
      if (this.variables.isTrue('asksub')) letter.replace('Subject', yield* this.readField('Subject: '));
    }
    return yield* this.composeAndSend(letter, bySender, files);
  }

  private *readHeaders(letter: MailLetter): Dialogue<boolean> {
    let last: { name: string; value: string } | null = null;
    const flush = (): void => {
      if (last !== null) letter.replace(last.name, last.value);
    };
    for (let number = 1; ; number++) {
      const line: string | null = yield* this.readLine('');
      if (line === null || (line === '' && last !== null)) break;
      if (line === '') continue;
      const [, name, value] = /^([^\s:]+):\s*(.*)$/.exec(line) ?? [];
      if (/^\s/.test(line) && last !== null) last = { name: last.name, value: `${last.value}\n${line}` };
      else if (name === undefined) { this.error(`${number}: not a header line`); return false; }
      else {
        flush();
        last = { name, value };
      }
    }
    flush();
    return true;
  }

  private *composeAndSend(letter: MailLetter, bySender: boolean, files: readonly string[]): Dialogue<number> {
    const escape = this.variables.text('escape') ?? '';
    let interrupts = 0;
    for (;;) {
      const line = yield* this.readLine('');
      if (line === INTERRUPT) {
        if (this.variables.isTrue('ignore')) { this.print('@\n'); continue; }
        if (++interrupts === 2) { this.saveDeadLetter(letter.text()); return 1; }
        this.error('\n(Interrupt -- one more to kill letter)');
        continue;
      }
      interrupts = 0;
      if (line === null || (line === '.' && this.variables.isTrue('dot'))) break;
      if (!this.interactive || escape === '' || !line.startsWith(escape)) { letter.body += `${line}\n`; continue; }
      if (line[1] === escape) { letter.body += `${line.slice(1)}\n`; continue; }
      if (line[1] === '.') break;
      if (line[1] === 'x') { this.saveDeadLetter(letter.text()); return 1; }
      yield* this.escape(line.slice(1), letter);
    }
    if (this.variables.isTrue('useragent')) letter.replace('User-Agent', MAILUTILS_VERSION);
    letter.expandAliases((name) => this.expandAlias(name));
    const mustSend = letter.hasRecipient();
    if (letter.body === '') {
      if (!this.variables.isTrue('nullbody')) return 1;
      const notice = this.variables.text('nullbodymsg');
      if (notice !== null) this.error(notice);
    }
    this.addAttachments(letter);
    letter.replace('Date', this.host.localTime('%a, %e %b %Y %H:%M:%S %z'));
    this.keepOutgoing(letter, bySender);
    for (const file of files) this.deliverToFile(file, letter.text());
    if (!mustSend) return 0;
    const failure = this.submit(letter);
    if (failure === null) return 0;
    this.error(`cannot send message: ${failure}`);
    this.saveDeadLetter(letter.text());
    return 1;
  }

  private addAttachments(letter: MailLetter): void {
    if (!this.variables.isTrue('mime') && this.attachments.length === 0) return;
    const parts: MailAttachment[] = [
      ...(letter.body === '' && this.skipEmpty ? [] : [{ text: letter.body, name: null, fileName: null, contentType: this.withCharset('text/plain'), encoding: '8bit', inline: true }]),
      ...this.attachments.filter((attachment) => !this.skipEmpty || attachment.text !== ''),
    ];
    const stamp = this.host.localTime('%Y%m%d%H%M%S');
    letter.attach(parts, {
      subtype: this.subtype, boundary: `${this.host.nowSeconds() % 2147483647}-${this.host.nowSeconds()}=:${this.host.pid}`,
      contentId: (part) => `<${stamp}.${this.host.pid}${part === 0 ? '' : `.${part}`}@${this.mailDomain}>`,
    });
  }

  private keepOutgoing(letter: MailLetter, bySender: boolean): void {
    const [to] = bySender ? parseAddressList(letter.value('To') ?? '') : [];
    const name = to === undefined ? this.variables.text('record') : this.outFolder(to.localPart);
    if (name !== null) this.deliverToFile(this.absolute(name), letter.text());
  }

  private deliverToFile(file: string, text: string): void {
    if (file.startsWith('|')) { this.print(this.host.shell(file.slice(1), text)); return; }
    const path = this.absolute(file);
    const known = this.host.read(path);
    const [message] = readMbox(`From ${this.host.user}@${this.mailDomain} ${this.host.localTime('%a %b %e %H:%M:%S %Y')}\n${text}`);
    const failure = this.host.write(path, message.appendedTo(typeof known === 'string' ? known : '', this.host.nowSeconds()), false);
    if (failure !== null) this.error(`Cannot create mailbox ${path}: ${strerror(failure)}`);
  }

  private submit(letter: MailLetter): string | null {
    const mailer = this.variables.text('sendmail') ?? '';
    if (mailer.startsWith('/')) { this.print(this.host.shell(mailer, letter.text())); return null; }
    const path = mailer.replace(/^sendmail:(?:\/\/(?=\/))?/, '') || SENDMAIL_PATH;
    if (!this.host.isExecutable(path)) {
      const reason = strerror(typeof this.host.read(path) === 'string' ? 'EACCES' : 'ENOENT');
      this.error(`Cannot open mailer: ${reason}`);
      return reason;
    }
    const from = this.variables.text('return-address');
    const { stderr, exitCode } = this.host.sendmail(['-oi', ...(from === null ? [] : ['-f', from]), '-t'], letter.text());
    if (stderr !== '') emit(this.out, 'stderr', `${stderr}\n`);
    return exitCode === 0 ? null : 'Process exited with a non-zero status';
  }

  private saveDeadLetter(text: string): void {
    if (!this.variables.isTrue('save')) return;
    const path = this.absolute(this.environment('DEAD') ?? '~/dead.letter');
    const failure = this.host.write(path, `From ${this.host.user}@${this.mailDomain} ${this.host.localTime('%c')}\n${text}\n`, false);
    if (failure !== null) this.error(`Cannot open file ${path}: ${strerror(failure)}`);
  }

  private *reply(operands: readonly string[], command: string, toAll: boolean, bySender: boolean): Dialogue<number> {
    const numbers = this.numbers(operands, command, 'refused');
    if (toAll && numbers.length > 1) { this.error("Can't reply to multiple messages at once"); return 1; }
    const message = this.message(numbers[0]);
    this.moveCursor(numbers[0]);
    const letter = this.newLetter();
    const add = (field: 'To' | 'Cc', list: string | null): void => {
      const wanted = parseAddressList(list ?? '').filter((address) => this.variables.isTrue('metoo') || !this.isMyName(emailOf(address, this.mailDomain)));
      if (wanted.length > 0) letter.merge(field, printableAddresses(wanted, this.mailDomain));
    };
    for (const number of numbers) {
      const answered = this.message(number);
      add('To', this.replyAddress(answered));
      this.markRead(answered);
    }
    if (toAll) {
      add('To', message.header('To'));
      add('Cc', message.header('Cc'));
    }
    const subject = message.header('Subject');
    if (subject !== null) letter.replace('Subject', /^re: */i.test(subject) ? subject : `${this.variables.text('replyprefix') ?? ''}${subject}`);
    const copies = letter.value('Cc');
    this.print(`To: ${letter.value('To') ?? ''}\n${copies === null ? '' : `Cc: ${copies}\n`}Subject: ${letter.value('Subject') ?? ''}\n\n`);
    const identifier = message.header('Message-Id');
    letter.replace('In-Reply-To', `Your message of ${message.header('Date') ?? message.date}${identifier === null ? '' : `\n\t${identifier}`}`);
    letter.replace('References', [message.header('References') ?? message.header('In-Reply-To'), identifier].filter((part) => part !== null).join(' '));
    const status = yield* this.composeAndSend(letter, bySender, []);
    this.moveCursor(numbers[numbers.length - 1]);
    return status;
  }

  private replyAddress(message: MboxMessage): string {
    return this.headerLists.sender.map((name) => message.header(name)).find((value) => value !== null) ?? message.sender;
  }

  private *escape(line: string, letter: MailLetter): Dialogue<void> {
    const words = wordsOf(/^[!|:\-?]/.test(line) ? `${line[0]} ${line.slice(1)}` : line);
    const found = words === null || words.length === 0 ? undefined : findEntry(MAIL_ESCAPES, words[0]);
    if (words === null || words.length === 0) { this.error('Unfinished escape'); return; }
    if (found === undefined) { this.error(`Unknown escape ${words[0]}`); return; }
    const [command, ...operands] = words;
    const proceed = (): void => this.print('(continue)\n');
    const oneOperand = (): boolean => {
      if (operands.length === 1) return true;
      this.error(operands.length < 1 ? `~${command} requires at least 1 argument` : `~${command} accepts at most 1 argument`);
      return false;
    };
    switch (found.short) {
      case '!': this.shell(operands); break;
      case ':': case '-': yield* this.escapeCommand(operands); break;
      case '?': this.help(MAIL_ESCAPES, operands); proceed(); break;
      case 'a': case 'A': this.addSignature(letter, command === 'A' ? 'Sign' : 'sign'); break;
      case 'b': for (const address of operands) letter.merge('Bcc', address); break;
      case 'c': for (const address of operands) letter.merge('Cc', address); break;
      case 't': for (const address of operands) letter.merge('To', address); break;
      case 's': if (operands.length === 0) this.error('~s requires at least 1 argument'); else letter.replace('Subject', operands.join(' ')); break;
      case 'd': this.interpolate(letter, this.absolute(this.environment('DEAD') ?? '~/dead.letter'), 'Cannot open file'); break;
      case 'r': if (oneOperand()) this.interpolate(letter, this.absolute(operands[0]), 'Cannot open'); break;
      case 'f': case 'F': yield* this.printMessages(operands, command, command === 'f'); break;
      case 'h':
        for (const field of ['To', 'Cc', 'Bcc', 'Subject']) {
          const typed = yield { kind: 'line', prompt: `${field}: `, initial: letter.value(field) ?? '' };
          letter.replace(field, typed);
        }
        proceed();
        break;
      case 'i':
        if (oneOperand()) {
          const value = this.variables.text(operands[0]);
          if (value === null) this.error(`No value set for "${operands[0]}"`);
          else letter.body += value;
          proceed();
        }
        break;
      case 'm': case 'M': this.quote(letter, operands, command); proceed(); break;
      case 'p': this.print(`Message contains:\n${letter.text()}`); proceed(); break;
      case 'w':
        if (oneOperand()) {
          const path = this.absolute(operands[0]);
          const failure = this.host.write(path, letter.body, false);
          if (failure === null) this.print(`"${path}" ${lineCount(letter.body)}/${byteCount(letter.body)}\n`);
          else this.error(`Cannot open ${path} for writing: ${strerror(failure)}`);
        }
        break;
      default: this.filterBody(letter, operands.join(' '));
    }
  }

  private *escapeCommand(operands: readonly string[]): Dialogue<void> {
    if (operands.length === 0) { this.error('~: requires at least 1 argument'); return; }
    if (NOT_IN_ESCAPES.has(findEntry(MAIL_COMMANDS, operands[0])?.long ?? '')) { this.error('Command not allowed in an escape sequence\n'); return; }
    yield* this.execute(operands.join(' '));
  }

  private addSignature(letter: MailLetter, variable: 'sign' | 'Sign'): void {
    const signature = this.variables.text(variable);
    if (signature === null) { this.error(`No value set for "${variable}"`); return; }
    letter.body += '-- \n';
    if (variable === 'sign') letter.body += `${signature}\n`;
    else {
      const path = this.absolute(signature);
      const text = this.host.read(path);
      if (typeof text === 'string') {
        this.print(`Reading ${path}\n`);
        letter.body += text;
      } else this.error(`Cannot open ${path}: ${strerror(text.failure)}`);
    }
    this.print('(continue)\n');
  }

  private interpolate(letter: MailLetter, path: string, complaint: string): void {
    const text = this.host.read(path);
    if (typeof text !== 'string') { this.error(`${complaint} ${path}: ${strerror(text.failure)}`); return; }
    letter.body += text;
    this.print(`"${path}" ${lineCount(text)}/${byteCount(text)}\n`);
  }

  private quote(letter: MailLetter, operands: readonly string[], command: string): void {
    const prefix = this.variables.text('indentprefix') ?? '';
    this.each(operands, command, 'skipped', (number, message) => {
      this.print(`Interpolating: ${number}\n`);
      letter.body += this.displayed(message, command === 'm').replace(/\n$/, '').split('\n').map((line) => `${prefix}${line}\n`).join('');
    });
  }

  private filterBody(letter: MailLetter, command: string): void {
    const filtered = this.host.shell(command, letter.body);
    this.print(`"|${command}" in: ${byteCount(letter.body)} ${filtered === '' ? 'no lines out' : `out: ${byteCount(filtered)}`}\n`);
    if (filtered !== '') letter.body = filtered;
  }
}

export function wordsOf(line: string): string[] | null {
  const words: string[] = [];
  let word: string | null = null;
  let quote: string | null = null;
  for (let at = 0; at < line.length; at++) {
    const character = line[at];
    if (character === '\\' && quote !== "'" && at + 1 < line.length) word = (word ?? '') + line[++at];
    else if (quote !== null) {
      if (character === quote) quote = null;
      else word += character;
    } else if (character === '"' || character === "'") {
      quote = character;
      word ??= '';
    } else if (/\s/.test(character)) {
      if (word !== null) words.push(word);
      word = null;
    } else word = (word ?? '') + character;
  }
  if (quote !== null) return null;
  if (word !== null) words.push(word);
  return words;
}
