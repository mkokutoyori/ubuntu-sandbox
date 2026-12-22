import type { IShell, PendingInputDirective, ShellLineResult } from './IShell';
import type { InputBroker } from './input';
import {
  tryInterpretSshLaunch, finalisePendingAuth, abandonPendingAuth,
  type PendingSshAuth, type SshLaunchOptions,
} from './sshLauncher';

export interface NestedSshLaunch {
  readonly output: readonly string[];
  readonly pendingInput?: ShellLineResult['pendingInput'];
  readonly childShell?: IShell;
}

export class NestedSshLogin {
  private pending: PendingSshAuth | null = null;

  get awaitsPassword(): boolean {
    return this.pending !== null;
  }

  async launch(
    line: string, opts: SshLaunchOptions, broker?: InputBroker,
  ): Promise<NestedSshLaunch | null> {
    this.abandon();
    const attempt = await tryInterpretSshLaunch(line, opts);
    if (attempt === null) return null;
    if (attempt.kind !== 'pending') return attempt.result;
    if (attempt.result.pendingInput === undefined) {
      const settled = await this.settle(attempt.pendingAuth, '');
      if (settled.kind === 'done') return { ...settled.result, output: [...attempt.result.output, ...settled.result.output] };
      return this.challenge(attempt.pendingAuth, { ...settled.result, output: [...attempt.result.output, ...settled.result.output] }, broker);
    }
    return this.challenge(attempt.pendingAuth, attempt.result, broker);
  }

  private async challenge(auth: PendingSshAuth, asked: NestedSshLaunch, broker: InputBroker | undefined): Promise<NestedSshLaunch> {
    if (broker?.capabilities().interactive === true) return this.askUntilSettled(auth, asked, broker);
    this.pending = auth;
    return asked;
  }

  async answer(value: string): Promise<NestedSshLaunch> {
    const auth = this.pending;
    if (auth === null) return { output: [] };
    const settled = await this.settle(auth, value);
    if (settled.kind === 'prompt') return settled.result;
    this.pending = null;
    return settled.result;
  }

  abandon(): void {
    if (this.pending === null) return;
    abandonPendingAuth(this.pending);
    this.pending = null;
  }

  private async askUntilSettled(
    auth: PendingSshAuth, opening: NestedSshLaunch, broker: InputBroker,
  ): Promise<NestedSshLaunch> {
    let asked: { readonly output: readonly string[]; readonly pendingInput?: PendingInputDirective } = opening;
    for (;;) {
      for (const line of asked.output) broker.emit(line);
      const { kind, promptText } = asked.pendingInput!;
      const typed = kind === 'password' ? await broker.password(promptText) : await broker.ask(promptText, { trim: false });
      if (typed === null) {
        abandonPendingAuth(auth);
        return { output: [] };
      }
      const settled = await this.settle(auth, typed);
      if (settled.kind === 'done') return settled.result;
      asked = settled.result;
    }
  }

  private async settle(
    auth: PendingSshAuth, password: string,
  ): Promise<{ kind: 'done'; result: NestedSshLaunch } | { kind: 'prompt'; result: NestedSshLaunch }> {
    const finalised = await finalisePendingAuth(auth, password);
    switch (finalised.kind) {
      case 'refused':
        return { kind: 'done', result: { output: finalised.message === '' ? [] : finalised.message.split('\n') } };
      case 'exec':
        return { kind: 'done', result: { output: [...finalised.banner, ...finalised.lines] } };
      case 'success':
        return { kind: 'done', result: { output: [...finalised.banner], childShell: finalised.shell } };
      case 'prompt':
        return { kind: 'prompt', result: { output: finalised.lines, pendingInput: finalised.pendingInput } };
    }
  }
}
