import { hasHeader, headerName, headerText, readMailContent, type MailContent } from '../MailContent';

export type UserFlag = 'mboxed' | 'preserved' | 'saved' | 'tagged' | 'shown' | 'touched';

const KEPT_BY_THE_MAILBOX = ['status', 'x-imapbase', 'x-uid'];
const STATUS_LETTERS = ['A', 'F', 'O', 'R'] as const;
type StatusLetter = typeof STATUS_LETTERS[number];
const UID_WIDTH = 20;

const endingWithBlankLine = (lines: readonly string[]): string => `${lines.join('\n')}\n${lines[lines.length - 1] === '' ? '' : '\n'}`;
const byteLength = (text: string): number => new TextEncoder().encode(text).length;

export class MboxMessage {
  readonly userFlags = new Set<UserFlag>();
  deleted = false;
  modified = false;
  private readonly status: Set<StatusLetter>;

  constructor(readonly sender: string, readonly date: string, private readonly content: MailContent, private readonly stored: readonly string[]) {
    this.status = new Set(STATUS_LETTERS.filter((letter) => (this.header('Status') ?? '').toUpperCase().includes(letter)));
  }

  get headers(): readonly string[] { return this.content.headers; }

  get body(): readonly string[] { return this.content.body; }

  get isRecent(): boolean { return !this.status.has('O'); }

  get isRead(): boolean { return this.status.has('R'); }

  get isSeen(): boolean { return this.status.has('O'); }

  header(name: string): string | null {
    const found = this.content.headers.find((header) => headerName(header) === name.toLowerCase());
    return found === undefined ? null : headerText(found);
  }

  has(name: string): boolean { return hasHeader(this.content, name); }

  markRead(): void { this.set('R'); }

  markSeen(): void { this.set('O'); }

  markUnread(): void {
    if (this.status.delete('R')) this.modified = true;
  }

  private set(letter: StatusLetter): void {
    if (this.status.has(letter)) return;
    this.status.add(letter);
    this.modified = true;
  }

  statusText(): string { return STATUS_LETTERS.filter((letter) => this.status.has(letter)).join(''); }

  bodyText(): string { return this.body.map((line) => `${line}\n`).join(''); }

  text(): string { return `${this.headers.map((header) => `${header}\n`).join('')}\n${this.bodyText()}`; }

  get lineCount(): number { return this.headers.join('\n').split('\n').length + 1 + this.body.length; }

  get size(): number { return byteLength(this.text()); }

  serialized(lastingHeaders: readonly string[] = []): string {
    if (!this.modified && lastingHeaders.length === 0) return endingWithBlankLine(this.stored);
    return this.assembled([...(this.headers.filter((header) => ['x-imapbase', 'x-uid'].includes(headerName(header)))), ...lastingHeaders]);
  }

  private assembled(mailboxHeaders: readonly string[]): string {
    const status = this.statusText();
    return endingWithBlankLine([
      `From ${this.sender} ${this.date}`,
      ...this.headers.filter((header) => !KEPT_BY_THE_MAILBOX.includes(headerName(header))),
      ...mailboxHeaders, ...(status === '' ? [] : [`Status: ${status}`]), '',
      ...this.body.map((line) => (/^>*From /.test(line) ? `>${line}` : line)),
    ]);
  }

  appendedTo(mailbox: string, validity: number): string {
    const base = /^X-IMAPbase: +(\d+) +(\d+)$/m.exec(mailbox);
    if (mailbox !== '' && base === null) return `${mailbox}${this.assembled([])}`;
    const uid = base === null ? 1 : Number(base[2]);
    const header = (next: number): string => `X-IMAPbase: ${(base?.[1] ?? String(validity)).padStart(UID_WIDTH)} ${String(next).padStart(UID_WIDTH)}`;
    if (base === null) return this.assembled([header(uid + 1), `X-UID: ${uid}`]);
    return `${mailbox.replace(base[0], header(uid + 1))}${this.assembled([`X-UID: ${uid}`])}`;
  }
}

export function readMbox(text: string): MboxMessage[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const starts = lines.flatMap((line, index) => (/^From \S/.test(line) && (index === 0 || lines[index - 1] === '') ? [index] : []));
  return starts.map((start, index) => {
    const stored = lines.slice(start, starts[index + 1] ?? lines.length);
    const [, sender, date] = /^From (\S+) *(.*)$/.exec(stored[0]) ?? [stored[0], '', ''];
    const { headers, body } = readMailContent(stored.slice(1));
    return new MboxMessage(sender, date, { headers, body: body.map((line) => (/^>+From /.test(line) ? line.slice(1) : line)) }, stored);
  });
}
