import type { Question } from '../apparmor/utils/PromptDialog';
import { DIALOG_FALLBACK, ReadlineFrontend } from '../debconf/ReadlineFrontend';
import type { OverrideRule } from './NeedrestartConfig';

export type NeedrestartDialogue<T> = Generator<Question, T, string>;

export interface Screen {
  readonly columns: number;
  readonly terminal: boolean;
  out(text: string): void;
  err(text: string): void;
}

export interface KernelNews {
  readonly running: string;
  readonly expected: string;
  readonly abiOnly: boolean;
}

export interface ServiceQuery {
  readonly heading: string;
  readonly answersNo: boolean;
  readonly services: readonly string[];
  readonly overrides: readonly OverrideRule[];
}

export interface NeedrestartUi {
  scanning(message: string): void;
  notice(text: string): void;
  gap(): void;
  command(text: string): void;
  announceKernel(news: KernelNews): NeedrestartDialogue<void>;
  announceHint(hint: string): NeedrestartDialogue<void>;
  chooseServices(query: ServiceQuery, restart: (service: string) => void): NeedrestartDialogue<void>;
}

export const wrapText = (text: string, columns: number, indent: string): string => text.split('\n').map((paragraph) => {
  if (paragraph.length < columns) return paragraph;
  const lines: string[] = [];
  let line = '';
  for (const word of paragraph.split(/(?<=\S)\s+/)) {
    const room = columns - 1 - (lines.length === 0 ? 0 : indent.length);
    if (line !== '' && line.length + 1 + word.length > room) {
      lines.push(line);
      line = word;
    } else line = line === '' ? word : `${line} ${word}`;
  }
  return [...lines, line].join(`\n${indent}`);
}).join('\n');

const defaultsTo = (rules: readonly OverrideRule[], service: string, answersNo: boolean): boolean => (
  rules.find((rule) => rule.pattern.test(service))?.restart ?? !answersNo);

export class SilentUi implements NeedrestartUi {
  scanning(): void {}
  notice(): void {}
  gap(): void {}
  command(): void {}
  *announceKernel(): NeedrestartDialogue<void> {}
  *announceHint(): NeedrestartDialogue<void> {}
  *chooseServices(): NeedrestartDialogue<void> {}
}

const ANSWERS_HELP = [
  '  (Y)es  - restart this service', '  (N)o   - do not restart this service', '  (A)uto - auto restart all remaining services',
  '  (S)top - stop restarting services', '', '',
].join('\n');

type Answer = 'yes' | 'no' | 'auto' | 'stop';

export class StdioUi implements NeedrestartUi {
  constructor(protected readonly screen: Screen, protected readonly verbosity: number, protected readonly interactive: boolean) {}

  protected print(text: string): void { this.screen.out(text); }

  private wrapped(text: string, indent = ''): void { this.print(this.screen.terminal ? wrapText(text, this.screen.columns, indent) : text); }

  scanning(message: string): void {
    if (this.verbosity === 1 && this.screen.terminal) this.screen.out(`${message.padEnd(this.screen.columns)}\n`);
  }

  notice(text: string): void {
    if (this.verbosity > 0) this.wrapped(`${text}\n`, ` ${/^\s*/.exec(text)![0]}`);
  }

  gap(): void { if (this.verbosity > 0) this.print('\n'); }

  command(text: string): void { this.print(`${text}\n`); }

  private *pause(): NeedrestartDialogue<void> {
    if (this.screen.terminal && this.interactive) yield { kind: 'line', prompt: '', initial: '' };
  }

  *announceKernel({ running, expected, abiOnly }: KernelNews): NeedrestartDialogue<void> {
    const message = abiOnly ? 'The currently running kernel has an ABI compatible upgrade pending.'
      : `The currently running kernel version is not the expected kernel version ${expected}.`;
    this.print('\n');
    this.wrapped(`Pending kernel upgrade!\n\nRunning kernel version:\n  ${running}\n\nDiagnostics:\n  ${message}\n\n`
      + 'Restarting the system to load the new kernel will not be handled automatically, so you should consider rebooting. [Return]\n');
    yield* this.pause();
  }

  *announceHint(hint: string): NeedrestartDialogue<void> {
    this.wrapped(`\nThis system runs ${hint}. For more details, run «needrestart -m a».\n\nYou should consider rebooting!\n\n`);
    yield* this.pause();
  }

  private *ask(service: string, preferred: 'yes' | 'no'): NeedrestartDialogue<Answer> {
    const answers: readonly Answer[] = preferred === 'yes' ? ['yes', 'no', 'auto', 'stop'] : ['no', 'yes', 'auto', 'stop'];
    for (;;) {
      const typed = (yield { kind: 'line', prompt: `Restart «${service}»? [${preferred === 'yes' ? 'Ynas?' : 'yNas?'}] `, initial: '' }).trim().toLowerCase();
      if (typed === '?') this.wrapped(ANSWERS_HELP);
      const answer = answers.find((candidate) => candidate.startsWith(typed));
      if (answer !== undefined) return answer;
    }
  }

  *chooseServices({ heading, answersNo, services, overrides }: ServiceQuery, restart: (service: string) => void): NeedrestartDialogue<void> {
    let settled: 'auto' | 'no' | null = null;
    this.wrapped(`${heading}\n`);
    for (const service of [...services].sort()) {
      const preferred = defaultsTo(overrides, service, answersNo) ? 'yes' : 'no';
      let answer: Answer;
      if (settled !== null) {
        answer = settled === 'auto' ? preferred : 'no';
        this.print(`Restart «${service}»? [${preferred === 'yes' ? 'Ynas?' : 'yNas?'}] ${answer}\n`);
      } else answer = yield* this.ask(service, preferred);
      if (answer === 'auto') {
        settled = 'auto';
        answer = preferred;
      } else if (answer === 'stop') {
        settled = 'no';
        answer = 'no';
      }
      if (answer === 'yes') restart(service);
    }
  }
}

export const naturally = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

export class DebconfUi extends StdioUi {
  private readonly frontend: ReadlineFrontend;

  constructor(screen: Screen, verbosity: number, interactive: boolean) {
    super(screen, verbosity, interactive);
    screen.err(DIALOG_FALLBACK);
    this.frontend = new ReadlineFrontend((text) => screen.out(text), screen.columns);
  }

  protected override print(text: string): void { this.screen.err(text); }

  private paragraphs(...texts: readonly string[]): string {
    return texts.map((text) => wrapText(text, this.screen.columns, '')).join('\n\n');
  }

  override *announceKernel({ running, expected, abiOnly }: KernelNews): NeedrestartDialogue<void> {
    const news = abiOnly ? `The currently running kernel version is ${running} and there is an ABI compatible upgrade pending.`
      : `The currently running kernel version is ${running} which is not the expected kernel version ${expected}.`;
    yield* this.frontend.note('Pending kernel upgrade', 'Newer kernel available', this.paragraphs(
      news, 'Restarting the system to load the new kernel will not be handled automatically, so you should consider rebooting.'));
  }

  override *announceHint(hint: string): NeedrestartDialogue<void> {
    yield* this.frontend.note('Restart pending...', `This system runs ${hint} - you should consider rebooting!`, this.paragraphs('For more details, run «needrestart -m a».'));
  }

  override *chooseServices({ answersNo, services, overrides }: ServiceQuery, restart: (service: string) => void): NeedrestartDialogue<void> {
    const offered = [...services].sort(naturally);
    const chosen = yield* this.frontend.multiselect('Daemons using outdated libraries', 'Which services should be restarted?', offered,
      offered.filter((service) => defaultsTo(overrides, service, answersNo)));
    for (const service of chosen) restart(service);
  }
}
