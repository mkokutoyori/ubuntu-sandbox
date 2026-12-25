import { addressesOf, hasHeader, headerName, headerText, readMailContent } from './MailContent';
import type { MaildropSubmission } from './MaildropFile';

const OPTIONS_WITH_ARGUMENT = 'ABCFLNORVXbefhoprq';
const OPTIONS_WITHOUT_ARGUMENT = 'GIUcimntvx';
const DELIVERY_MODES: Readonly<Record<string, Mode>> = { m: 'enqueue', p: 'mailq', i: 'newaliases', I: 'newaliases', h: 'ignore', H: 'ignore' };
const EX_USAGE = 64;
const EX_UNAVAILABLE = 69;

type Mode = 'enqueue' | 'mailq' | 'newaliases' | 'ignore';

export interface MailSubmitter {
  readonly name: string;
  readonly uid: number;
  readonly fullName: string;
}

export interface MailSubmissionService {
  isRunning(): boolean;
  submit(uid: number, submission: MaildropSubmission): void;
  queueListing(): string;
}

export interface SendmailResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

interface Invocation {
  readonly mode: Mode;
  readonly sender: string | null;
  readonly fullName: string | null;
  readonly dotEnds: boolean;
  readonly fromHeaders: boolean;
  readonly recipients: readonly string[];
}

class SendmailFatal extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function readInvocation(program: string, args: readonly string[]): Invocation {
  let mode: Mode = program === 'mailq' || program === 'newaliases' ? program : 'enqueue';
  let sender: string | null = null;
  let fullName: string | null = null;
  let dotEnds = true;
  let fromHeaders = false;
  let at = 0;
  for (; at < args.length; at++) {
    const word = args[at];
    if (word === '--') { at++; break; }
    if (!/^-./.test(word)) break;
    for (let index = 1; index < word.length; index++) {
      const letter = word[index];
      if (OPTIONS_WITHOUT_ARGUMENT.includes(letter)) {
        if (letter === 'n') throw new SendmailFatal('-n option not supported', EX_USAGE);
        if (letter === 'i') dotEnds = false;
        else if (letter === 't') fromHeaders = true;
        else if (letter === 'I') mode = 'newaliases';
        continue;
      }
      if (!OPTIONS_WITH_ARGUMENT.includes(letter)) throw new SendmailFatal(`usage: ${program} [options]`, EX_USAGE);
      const value = index + 1 < word.length ? word.slice(index + 1) : args[++at];
      if (value === undefined) throw new SendmailFatal(`usage: ${program} [options]`, EX_USAGE);
      if (letter === 'f' || letter === 'r') sender = value;
      else if (letter === 'F') fullName = value;
      else if (letter === 'o' && value.startsWith('i')) dotEnds = false;
      else if (letter === 'b') {
        const chosen = DELIVERY_MODES[value[0]];
        if (chosen === undefined) throw new SendmailFatal(`unsupported: -b${value[0]}`, EX_USAGE);
        mode = chosen;
      } else if (letter === 'B' && value !== '8BITMIME' && value !== '7BIT') throw new SendmailFatal('-B option needs 8BITMIME or 7BIT', EX_USAGE);
      else if (letter === 'q' || letter === 'X') throw new SendmailFatal(letter === 'q' ? `-q${value[0]} is not implemented` : `unsupported: -X${value[0]}`, EX_USAGE);
      break;
    }
  }
  if (fromHeaders && mode !== 'enqueue') throw new SendmailFatal('-t can be used only in delivery mode', EX_USAGE);
  return { mode, sender, fullName, dotEnds, fromHeaders, recipients: args.slice(at) };
}

function messageLines(text: string, dotEnds: boolean): string[] {
  let lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const first = lines.findIndex((line) => !/^>*From /.test(line));
  lines = first < 0 ? [] : lines.slice(first);
  if (dotEnds) {
    const dot = lines.indexOf('.');
    if (dot >= 0) lines = lines.slice(0, dot);
  }
  return lines.length > 0 && lines[0].endsWith('\r') ? lines.map((line) => line.replace(/\r+$/, '')) : lines;
}

function headerRecipients(lines: readonly string[]): string[] {
  const content = readMailContent(lines);
  const prefix = hasHeader(content, 'Resent-To') || hasHeader(content, 'Resent-Cc') || hasHeader(content, 'Resent-Bcc') ? 'resent-' : '';
  return content.headers
    .filter((header) => [`${prefix}to`, `${prefix}cc`, `${prefix}bcc`].includes(headerName(header)))
    .flatMap((header) => addressesOf(headerText(header)));
}

function enqueue(invocation: Invocation, stdin: string, caller: MailSubmitter, service: MailSubmissionService): void {
  const sender = invocation.sender === null ? caller.name : addressesOf(invocation.sender)[0] ?? '';
  const lines = messageLines(stdin, invocation.dotEnds);
  const recipients = [...invocation.recipients.flatMap(addressesOf), ...(invocation.fromHeaders ? headerRecipients(lines) : [])];
  if (recipients.length === 0) {
    throw new SendmailFatal(`${sender}(${caller.uid}): ${invocation.fromHeaders
      ? 'No recipient addresses found in message header' : 'Recipient addresses must be specified on the command line or via the -t option'}`, EX_USAGE);
  }
  service.submit(caller.uid, { sender, fullName: invocation.fullName ?? caller.fullName, recipients, lines });
}

function showQueue(caller: MailSubmitter, service: MailSubmissionService): SendmailResult {
  if (service.isRunning()) return { output: service.queueListing(), stderr: '', exitCode: 0 };
  if (caller.uid !== 0) return { output: '', stderr: 'postqueue: fatal: Queue report unavailable - mail system is down', exitCode: EX_UNAVAILABLE };
  return { output: service.queueListing(), stderr: 'postqueue: warning: Mail system is down -- accessing queue directly', exitCode: 0 };
}

export function runSendmail(program: string, args: readonly string[], stdin: string, caller: MailSubmitter, service: MailSubmissionService): SendmailResult {
  try {
    const invocation = readInvocation(program, args);
    if (invocation.mode === 'mailq') {
      if (invocation.recipients.length > 0) throw new SendmailFatal('display queue mode requires no recipient', EX_USAGE);
      return showQueue(caller, service);
    }
    if (invocation.mode === 'newaliases' && invocation.recipients.length > 0) {
      throw new SendmailFatal('alias initialization mode requires no recipient', EX_USAGE);
    }
    if (invocation.mode === 'enqueue') enqueue(invocation, stdin, caller, service);
    return { output: '', stderr: '', exitCode: 0 };
  } catch (error) {
    if (!(error instanceof SendmailFatal)) throw error;
    return { output: '', stderr: `${program}: fatal: ${error.message}`, exitCode: error.status };
  }
}
