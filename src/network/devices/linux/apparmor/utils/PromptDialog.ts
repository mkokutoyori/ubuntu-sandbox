import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { ProfileToolError, type Heading } from './ToolRules';

export type Question =
  | { readonly kind: 'key' }
  | { readonly kind: 'line'; readonly prompt: string; readonly initial: string; readonly printed?: boolean; readonly endsAtEof?: boolean; readonly catchesInterrupt?: boolean }
  | { readonly kind: 'pager'; readonly text: string };

export const END_OF_INPUT = '\u0004';
export const INTERRUPT = '\u0003';

export type Dialogue<T> = Generator<Question, T, string>;

export class ToolExit extends Error {
  constructor(readonly status: number) { super(`exit ${status}`); }
}

const COMMANDS = {
  CMD_ALLOW: '(A)llow', CMD_AUDIT_NEW: 'Audi(t)', CMD_AUDIT_OFF: 'Audi(t) off', CMD_USER_ON: '(O)wner permissions on', CMD_USER_OFF: '(O)wner permissions off',
  CMD_DENY: '(D)eny', CMD_ABORT: 'Abo(r)t', CMD_FINISHED: '(F)inish', CMD_ix: '(I)nherit', CMD_px: '(P)rofile', CMD_cx: '(C)hild', CMD_nx: '(N)amed', CMD_ux: '(U)nconfined',
  CMD_pix: '(P)rofile Inherit', CMD_cix: '(C)hild Inherit', CMD_nix: '(N)amed Inherit', CMD_EXEC_IX_ON: '(X) ix On', CMD_EXEC_IX_OFF: '(X) ix Off', CMD_NEW: '(N)ew',
  CMD_GLOB: '(G)lob', CMD_GLOBEXT: 'Glob with (E)xtension', CMD_ADDHAT: '(A)dd Requested Hat', CMD_USEDEFAULT: '(U)se Default Hat',
  CMD_SCAN: '(S)can system log for AppArmor events', CMD_VIEW_PROFILE: '(V)iew Profile', CMD_USE_PROFILE: '(U)se Profile', CMD_CREATE_PROFILE: '(C)reate New Profile',
  CMD_SAVE_CHANGES: '(S)ave Changes', CMD_SAVE_SELECTED: 'Save Selec(t)ed Profile', CMD_VIEW_CHANGES: '(V)iew Changes', CMD_VIEW_CHANGES_CLEAN: 'View Changes b/w (C)lean profiles',
  CMD_IGNORE_ENTRY: '(I)gnore', CMD_YES: '(Y)es', CMD_NO: '(N)o',
} as const;
export type PromptCommand = keyof typeof COMMANDS;

const hotkeyOf = (command: PromptCommand): string => (/\((\S)\)/.exec(COMMANDS[command])?.[1] ?? '').toLowerCase();

export interface PromptQuestion {
  readonly title?: string;
  readonly headers?: readonly Heading[];
  readonly explanation?: string;
  readonly functions: readonly PromptCommand[];
  readonly options?: readonly string[];
  readonly selected?: number;
  readonly fallback: PromptCommand;
}

export interface PromptAnswer {
  readonly command: PromptCommand;
  readonly selected: number;
}

export type JsonValue = string | number | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

function jsonText(value: JsonValue): string {
  if (typeof value === 'string') return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
  if (Array.isArray(value)) return `[${value.map(jsonText).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).map(([key, item]) => `${jsonText(key)}: ${jsonText(item)}`).join(',')}}`;
  return String(value);
}

export class PromptDialog {
  readonly out: ToolOutput = outputOf();

  private json = false;

  speakJson(): void {
    this.json = true;
    this.write({ dialog: 'apparmor-json-version', data: '2.12' });
  }

  private print(text: string): void { emit(this.out, 'stdout', text); }

  private write(value: JsonValue): void { this.print(`${jsonText(value)}\n`); }

  info(text: string): void { if (this.json) this.write({ dialog: 'info', data: text }); else this.print(`${text}\n`); }

  plain(text: string): void { this.print(text); }

  complain(text: string): void { emit(this.out, 'stderr', text); }

  important(text: string): void { if (this.json) this.write({ dialog: 'important', data: text }); else this.print(`\n${text}\n`); }

  private *reply(dialog: string): Dialogue<Readonly<Record<string, unknown>>> {
    this.print('\n');
    const typed = yield { kind: 'line', prompt: '', initial: '' };
    let answer: Record<string, unknown>;
    try {
      answer = JSON.parse(typed) as Record<string, unknown>;
    } catch {
      throw new ProfileToolError(`Expected response ${dialog} got ${typed}.`);
    }
    if (answer.dialog !== dialog) throw new ProfileToolError(`Expected response ${dialog} got ${typed}.`);
    return answer;
  }

  *yesNo(text: string, preferred: 'y' | 'n'): Dialogue<boolean> {
    let choice = preferred;
    for (;;) {
      let answer: string;
      if (this.json) {
        this.write({ dialog: 'yesno', text, default: choice });
        answer = String((yield* this.reply('yesno')).response_key);
      } else {
        this.print(`\n${text}\n\n${choice === 'y' ? `[${COMMANDS.CMD_YES}] / ${COMMANDS.CMD_NO}` : `${COMMANDS.CMD_YES} / [${COMMANDS.CMD_NO}]`}\n`);
        answer = (yield { kind: 'key' }).toLowerCase();
        if (answer === '') answer = choice;
      }
      if (answer === 'y' || answer === 'n') return answer === 'y';
      if (answer === 'left') choice = 'y';
      if (answer === 'right') choice = 'n';
    }
  }

  *string(text: string, initial: string): Dialogue<string> {
    if (this.json) {
      this.write({ dialog: 'getstring', text, default: initial });
      return String((yield* this.reply('getstring')).response).trim();
    }
    this.print('\n');
    return (yield { kind: 'line', prompt: text, initial }).trim();
  }

  *show(header: string, filename: string, text: string): Dialogue<void> {
    if (this.json) {
      this.write({ dialog: 'changes', header, filename });
      yield* this.reply('changes');
    } else yield { kind: 'pager', text };
  }

  *prompt(question: PromptQuestion): Dialogue<PromptAnswer> {
    for (;;) {
      const answer = yield* this.promptOnce(question);
      if (answer.command !== 'CMD_ABORT') return answer;
      if (yield* this.yesNo('Are you sure you want to abandon this set of profile changes and exit?', 'n')) {
        this.info('Abandoning all changes.');
        throw new ToolExit(0);
      }
    }
  }

  private *promptOnce({ title, headers = [], explanation, functions, options = [], selected: first = 0, fallback }: PromptQuestion): Dialogue<PromptAnswer> {
    const keys = new Map(functions.map((command) => [hotkeyOf(command), command]));
    const items = functions.map((command) => (command === fallback ? `[${COMMANDS[command]}]` : COMMANDS[command]));
    const widest = Math.max(0, ...headers.map(([label]) => label.length)) + 1;
    let selected = first;
    for (;;) {
      let answer: string;
      if (this.json) {
        this.write({
          dialog: 'promptuser', title: title ?? null, headers: Object.fromEntries(headers), explanation: explanation ?? null, options: options.length === 0 ? null : options, menu_items: items,
          default_key: hotkeyOf(fallback),
        });
        const reply = yield* this.reply('promptuser');
        answer = String(reply.response_key).toLowerCase();
        selected = Number(reply.selected ?? selected);
      } else {
        const heading = headers.length === 0 ? '' : `${headers.map(([label, value]) => `${`${label}:`.padEnd(widest)} ${value}\n`).join('')}\n`;
        const listed = options.map((option, at) => `${selected === at ? ` [${at + 1} - ${option}]` : `  ${at + 1} - ${option} `}\n`).join('');
        this.print(`\n${title === undefined ? '' : `= ${title} =\n\n`}${heading}${explanation === undefined ? '' : `${explanation}\n\n`}${listed}${items.join(' / ')}\n`);
        answer = (yield { kind: 'key' }).toLowerCase();
      }
      if (answer === 'up' && selected > 0) selected -= 1;
      else if (answer === 'down' && selected < options.length - 1) selected += 1;
      else if (/^\d$/.test(answer) && Number(answer) > 0 && Number(answer) <= options.length) selected = Number(answer) - 1;
      const command = keys.get(answer);
      if (command !== undefined) return { command, selected };
    }
  }
}

export type DialogStep =
  | { readonly question: Question; readonly output: ToolOutput }
  | { readonly question: null; readonly output: ToolOutput };

export class RunningDialog {
  private readonly steps: Dialogue<void>;
  private said = 0;

  constructor(private readonly dialog: { readonly out: ToolOutput }, body: Dialogue<void>) { this.steps = body; }

  start(): DialogStep { return this.advance(() => this.steps.next()); }

  abandon(): void { this.steps.return(); }

  answer(typed: string): DialogStep { return this.advance(() => this.steps.next(typed)); }

  private advance(resume: () => IteratorResult<Question, void>): DialogStep {
    const { out } = this.dialog;
    let question: Question | null = null;
    try {
      const { done, value } = resume();
      if (done !== true) question = value as Question;
    } catch (error) {
      if (error instanceof ToolExit) out.exitCode = error.status;
      else if (error instanceof ProfileToolError) {
        emit(out, 'stderr', `\nERROR: ${error.message}\n`);
        out.exitCode = 1;
      } else throw error;
    }
    const output = outputOf();
    for (const { fd, text } of out.chunks.slice(this.said)) emit(output, fd === 1 ? 'stdout' : 'stderr', text);
    this.said = out.chunks.length;
    output.exitCode = out.exitCode;
    return { question, output };
  }
}

const NOT_A_TERMINAL = "termios.error: (25, 'Inappropriate ioctl for device')\n";
const REPORT_REQUEST = 'Please consider reporting a bug at https://gitlab.com/apparmor/apparmor/-/issues\nand attach this file.\n';

export function answeredFrom(running: RunningDialog, stdin: string, keepReport: (text: string) => string): ToolOutput {
  const all = outputOf();
  const lines = stdin === '' ? [] : stdin.replace(/\n$/, '').split('\n');
  let step = running.start();
  for (;;) {
    for (const { fd, text } of step.output.chunks) emit(all, fd === 1 ? 'stdout' : 'stderr', text);
    all.exitCode = step.output.exitCode;
    if (step.question === null) return all;
    if (step.question.kind === 'line') {
      if (step.question.printed === true) emit(all, 'stdout', step.question.prompt);
      step = running.answer(lines.shift() ?? (step.question.endsAtEof === true ? END_OF_INPUT : ''));
      continue;
    }
    running.abandon();
    const report = keepReport(`${NOT_A_TERMINAL}${REPORT_REQUEST}`);
    emit(all, 'stderr', `${NOT_A_TERMINAL}\n\nAn unexpected error occoured!\n\nFor details, see ${report}\n${REPORT_REQUEST}`);
    all.exitCode = 1;
    return all;
  }
}
