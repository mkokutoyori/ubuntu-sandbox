import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellKeyResult, SubShellResult } from '@/terminal/subshells/ISubShell';
import type { KeyedDialogHandoff } from '@/network/devices/linux/InteractiveHandoff';
import { END_OF_INPUT, INTERRUPT, type DialogStep } from '@/network/devices/linux/apparmor/utils/PromptDialog';

const NAMED_KEYS: Readonly<Record<string, string>> = { Enter: '', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Tab: '', ' ': '' };
const INTERRUPTED = 130;

const linesOf = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

export class KeyedDialogSubShell implements ISubShell {
  readonly kind = 'keyed-dialog';
  readonly connection = 'subshell' as const;

  private step: DialogStep;

  constructor(private readonly dialog: KeyedDialogHandoff) { this.step = dialog.first; }

  getPrompt(): string { return this.step.question?.kind === 'line' ? this.step.question.prompt : ''; }

  handleKey(): boolean { return false; }

  interceptKey(e: KeyEvent, pending: string): SubShellKeyResult | null {
    if (this.step.question?.kind === 'line') {
      const { endsAtEof, catchesInterrupt } = this.step.question;
      if (e.ctrlKey && e.key === 'd' && endsAtEof === true && pending === '') return this.afterKey(END_OF_INPUT, '');
      if (e.ctrlKey && e.key === 'c' && catchesInterrupt === true) return this.afterKey(INTERRUPT, `${pending}^C`);
      if (!e.ctrlKey || e.key !== 'c') return null;
      return { output: [`${this.getPrompt()}${pending}^C`], exit: true, exitCode: INTERRUPTED, prompt: '', clearInput: true };
    }
    const typed = NAMED_KEYS[e.key] ?? (e.key.length === 1 ? e.key : null);
    if (typed === null || e.metaKey || e.altKey) return { output: [], exit: false, prompt: '', clearInput: false };
    return { ...this.advance(e.ctrlKey ? 'control' : typed), clearInput: true };
  }

  processLine(line: string): SubShellKeyResult { return this.advance(line); }

  dispose(): void { this.dialog.leave(); }

  private afterKey(key: string, echoed: string): SubShellKeyResult {
    const typedLine = `${this.getPrompt()}${echoed}`;
    const answered = this.advance(key);
    const [first = '', ...rest] = answered.output;
    return { ...answered, output: first === '' ? [typedLine, ...rest] : [typedLine, first, ...rest], clearInput: true };
  }

  private advance(typed: string): SubShellKeyResult {
    this.step = this.dialog.answer(typed);
    const output = linesOf(this.step.output.combined);
    let pager: string | undefined;
    while (this.step.question?.kind === 'pager') {
      pager = `less ${this.dialog.pagerFile(this.step.question.text)}`;
      this.step = this.dialog.answer('');
      output.push(...linesOf(this.step.output.combined));
    }
    const { question } = this.step;
    const shown: SubShellResult = { output, exit: question === null, exitCode: this.step.output.exitCode, prompt: this.getPrompt() };
    return { ...shown, clearInput: true, ...(pager === undefined ? {} : { pager }), ...(question?.kind === 'line' ? { typed: question.initial } : {}) };
  }
}
