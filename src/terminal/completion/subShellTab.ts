import { CompletionController } from './CompletionController';
import { CyclingPolicy, ReadlinePolicy } from './policies';
import { FullLineSource, LastWordSource } from './sources';
import { ghostRemainder } from './ghost';
import type { ICompletionSource } from './types';

export interface SubShellCompletionTarget {
  getCompletions?(line: string): string[];
  getCompletionsAsync?(line: string, cursor?: number): Promise<string[]>;
  completesWholeLine?(): boolean;
  completionStyle?(): 'readline' | 'cycling';
  completionStart?(line: string): number | null;
  completionEnd?(line: string, cursor?: number): number;
  getGhostCompletions?(line: string): string[];
}

interface AppliedCompletion {
  readonly line: string;
  readonly caret: number;
  readonly head: string;
}

export class SubShellCompletionControllers {
  private readonly cycling = new CompletionController(new CyclingPolicy());
  private readonly readline = new CompletionController(new ReadlinePolicy({ caseInsensitive: false }));

  private applied: AppliedCompletion | null = null;

  remember(applied: AppliedCompletion): void {
    this.applied = applied;
  }

  headOf(sub: SubShellCompletionTarget, line: string, caret: number): { readonly head: string; readonly tail: string } {
    if (this.applied !== null && this.applied.line === line && this.applied.caret === caret) {
      return { head: this.applied.head, tail: line.slice(this.applied.head.length) };
    }
    if (caret >= line.length || sub.completionEnd === undefined || sub.completesWholeLine?.() === true) return { head: line, tail: '' };
    return { head: line.slice(0, caret), tail: line.slice(sub.completionEnd(line, caret)) };
  }

  select(sub: SubShellCompletionTarget): CompletionController {
    return sub.completionStyle?.() === 'readline' ? this.readline : this.cycling;
  }

  reset(): void {
    this.applied = null;
    this.cycling.reset();
    this.readline.reset();
  }
}

export class SubShellLineBuffer {
  private onInput = false;

  constructor(
    private readonly accessors: {
      readonly input: () => string;
      readonly setInput: (value: string) => void;
      readonly buffer: () => string;
      readonly setBuffer: (value: string) => void;
    },
  ) {}

  read(): string {
    this.onInput = this.accessors.buffer() === '' && this.accessors.input() !== '';
    return this.onInput ? this.accessors.input() : this.accessors.buffer();
  }

  peek(): string {
    return this.accessors.buffer() === '' && this.accessors.input() !== '' ? this.accessors.input() : this.accessors.buffer();
  }

  write(value: string): void {
    if (this.onInput) this.accessors.setInput(value);
    else this.accessors.setBuffer(value);
  }
}

export class RemoteGhost {
  private cached: { readonly line: string; readonly remainder: string | null } | null = null;

  read(line: string): string | null {
    return this.cached !== null && this.cached.line === line ? this.cached.remainder : null;
  }

  clear(): void {
    this.cached = null;
  }

  request(sub: SubShellCompletionTarget, line: string, stillCurrent: () => boolean, ready: () => void, cursor: number = line.length): void {
    if (typeof sub.getCompletionsAsync !== 'function' || typeof sub.getCompletions === 'function' || line.trim() === '') {
      this.cached = null;
      return;
    }
    void sub.getCompletionsAsync(line, cursor).then((candidates) => {
      if (!stillCurrent()) return;
      this.cached = { line, remainder: ghostRemainder(line, subShellCompletionSource(sub, candidates)) };
      ready();
    });
  }
}

export interface SubShellTabHost {
  readBuffer(): string;
  caret?(): number;
  applyTab(input: string, suggestions: readonly string[] | null, caret?: number): void;
}

export function hasSubShellCompletion(sub: SubShellCompletionTarget | null): boolean {
  if (!sub) return false;
  return typeof sub.getCompletionsAsync === 'function'
    || typeof sub.getCompletions === 'function';
}

export function subShellCompletionSource(
  sub: SubShellCompletionTarget, candidates: readonly string[],
): ICompletionSource {
  const fetch = (): readonly string[] => candidates;
  return sub.completesWholeLine?.() === true
    ? new FullLineSource(fetch)
    : new LastWordSource(fetch, {
      uniqueSpace: 'never',
      wordStart: line => sub.completionStart?.(line) ?? null,
    });
}

export function subShellGhostRemainder(sub: SubShellCompletionTarget | null, line: string): string | null {
  if (sub === null || typeof sub.getCompletions !== 'function' || line.trim() === '') return null;
  return ghostRemainder(line, subShellCompletionSource(sub, sub.getGhostCompletions?.(line) ?? sub.getCompletions(line)));
}

function caretAfter(sub: SubShellCompletionTarget, completed: string): number {
  const insideDirectory = sub.completionStyle?.() !== 'readline' && /\\['"]$/.test(completed);
  return insideDirectory ? completed.length - 1 : completed.length;
}

function applyCandidates(
  sub: SubShellCompletionTarget,
  host: SubShellTabHost,
  controllers: SubShellCompletionControllers,
  reverse: boolean,
  asked: AskedCompletion,
  candidates: readonly string[],
): void {
  if (host.readBuffer() !== asked.line) return;
  const out = controllers.select(sub).handleTab(asked.head, subShellCompletionSource(sub, candidates), reverse);
  if (!out.changed && out.suggestions === null) return;
  const line = out.input + asked.tail;
  const caret = out.changed ? caretAfter(sub, out.input) : asked.head.length;
  controllers.remember({ line, caret, head: out.input });
  host.applyTab(line, out.suggestions && out.suggestions.length > 1 ? out.suggestions : null, caret);
}

interface AskedCompletion {
  readonly line: string;
  readonly head: string;
  readonly tail: string;
}

function askedAt(sub: SubShellCompletionTarget, host: SubShellTabHost, controllers: SubShellCompletionControllers): AskedCompletion {
  const line = host.readBuffer();
  return { line, ...controllers.headOf(sub, line, host.caret?.() ?? line.length) };
}

async function driveAsync(
  sub: SubShellCompletionTarget,
  host: SubShellTabHost,
  controllers: SubShellCompletionControllers,
  reverse: boolean,
): Promise<void> {
  const asked = askedAt(sub, host, controllers);
  const candidates = await sub.getCompletionsAsync!(asked.head);
  applyCandidates(sub, host, controllers, reverse, asked, candidates);
}

export function driveSubShellTab(
  sub: SubShellCompletionTarget | null,
  host: SubShellTabHost,
  controllers: SubShellCompletionControllers,
  reverse: boolean,
): boolean {
  if (!hasSubShellCompletion(sub) || !sub) return false;

  if (typeof sub.getCompletionsAsync === 'function') {
    void driveAsync(sub, host, controllers, reverse);
    return true;
  }

  const asked = askedAt(sub, host, controllers);
  applyCandidates(sub, host, controllers, reverse, asked, sub.getCompletions!(asked.head));
  return true;
}
