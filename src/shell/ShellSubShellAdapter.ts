import { wordEndAt } from '@/terminal/completion/caret';
import type { CompletionItem } from '@/terminal/completion/sql/types';
/**
 * ShellSubShellAdapter — bridges the new `IShell` contract to the
 * legacy `ISubShell` contract that TerminalSession's stack still
 * understands.
 *
 * This is the integration seam that lets the new Shell layer ship
 * without touching every TerminalSession at once: SSH push (and any
 * future caller) builds an `IShell`, wraps it in this adapter, and
 * pushes it onto `activeSubShell` exactly as before.
 *
 * Phase 1B will remove this adapter once every TerminalSession
 * consumes IShell directly.
 */

import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellResult } from '@/terminal/subshells/ISubShell';
import type { IShell } from './IShell';

export interface ShellSubShellResult extends SubShellResult {
  readonly childShell?: IShell;
}

export class ShellSubShellAdapter implements ISubShell {
  /** Forwards the wrapped IShell identity so callers see the inner kind. */
  get kind(): string { return this.shell.kind; }
  get connection() { return this.shell.connection; }

  getCompletionsAsync?: (line: string) => Promise<string[]>;

  constructor(private readonly shell: IShell) {
    const asynchronous = shell.getCompletionsAsync?.bind(shell);
    if (asynchronous !== undefined) this.getCompletionsAsync = async (line) => [...await asynchronous(line)];
  }

  get inner(): IShell { return this.shell; }

  getPrompt(): string { return this.shell.getPrompt(); }

  handleKey(e: KeyEvent): boolean {
    const action = this.shell.classifyKey({
      key: e.key,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey,
    });
    return action.kind === 'eof';
  }

  async processLine(line: string): Promise<ShellSubShellResult> {
    const r = await this.shell.processLine(line);
    return this.toSubShellResult(r);
  }

  async handleInput(value: string): Promise<ShellSubShellResult> {
    if (typeof this.shell.handleInput !== 'function') {
      return {
        output: [], exit: false, prompt: this.shell.getPrompt(),
      };
    }
    const r = await this.shell.handleInput(value);
    return this.toSubShellResult(r);
  }

  private toSubShellResult(r: import('./IShell').ShellLineResult): ShellSubShellResult {
    return {
      output: [...r.output],
      styledOutput: r.styledOutput ? [...r.styledOutput] : undefined,
      exit: !!r.exit,
      ...(r.exitCode !== undefined ? { exitCode: r.exitCode } : {}),
      prompt: this.shell.getPrompt(),
      clearScreen: r.clearScreen,
      childShell: r.childShell,
      pendingInput: r.pendingInput,
    };
  }

  getCompletions(line: string): string[] {
    return [...this.shell.getCompletions(line)];
  }

  getCompletionItems(line: string, cursor?: number): readonly CompletionItem[] {
    return this.shell.completionItems?.(line, cursor) ?? [];
  }

  completionStart(line: string, cursor?: number): number | null {
    return this.shell.completionStart?.(line, cursor) ?? null;
  }

  completionEnd(line: string, cursor?: number): number {
    return this.shell.completionEnd?.(line, cursor) ?? wordEndAt(line, cursor ?? line.length);
  }

  getGhostCompletions(line: string): string[] {
    return [...(this.shell.getGhostCompletions?.(line) ?? this.shell.getCompletions(line))];
  }

  autoPairs(): boolean {
    return this.shell.autoPairs?.() ?? false;
  }

  diagnose(line: string): string | null {
    return this.shell.diagnose?.(line) ?? null;
  }

  completionStyle(): 'readline' | 'cycling' {
    return this.shell.completionStyle?.() ?? 'cycling';
  }

  consumeResumeOutput(): readonly string[] {
    this.shell.resume();
    return this.shell.consumeResumeOutput?.() ?? [];
  }

  dispose(): void { this.shell.dispose(); }
}
