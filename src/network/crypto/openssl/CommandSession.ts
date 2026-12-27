import { fail, type OpenSslResult } from './OpenSslHost';
import type { Loaded } from './OpenSslIo';

export class CommandRefusal extends Error {
  constructor(readonly result: OpenSslResult) { super(result.stderr); }
}

export abstract class CommandSession {
  readonly messages: string[] = [];

  protected exitStatus = 1;

  private unfinished = false;

  protected say(...texts: readonly string[]): void {
    for (const text of texts) {
      if (this.unfinished) this.messages[this.messages.length - 1] += text;
      else this.messages.push(text);
      this.unfinished = false;
    }
  }

  protected prompt(text: string): void {
    this.say(text);
    this.unfinished = true;
  }

  protected refuse(...texts: readonly string[]): never {
    this.say(...texts.filter((text) => text !== ''));
    throw new CommandRefusal(fail(this.messages.join('\n'), this.exitStatus));
  }

  protected obtained<T>(read: Loaded<T>, ...trailer: readonly string[]): T {
    return read.ok === false ? this.refuse(read.error, ...trailer) : read.value;
  }
}

export function resultOf(run: () => OpenSslResult): OpenSslResult {
  try { return run(); } catch (error) {
    if (error instanceof CommandRefusal) return error.result;
    throw error;
  }
}
