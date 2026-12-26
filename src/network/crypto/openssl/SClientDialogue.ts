import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, TlsPeerChannelPort } from './OpenSslHost';

export interface DialogueSettings {
  readonly version: string;
  readonly convertsLineEnds: boolean;
  readonly readsCommands: boolean;
  readonly quiet: boolean;
}

export interface DialogueStep {
  readonly output: string;
  readonly notices: readonly string[];
  readonly status: number | null;
}

const LARGEST_READ = 8192;

const wrongVersion = (routine: string, line: number): QueuedError => ({
  code: 0x0a00010a, library: 'SSL routines', routine, reason: 'wrong ssl version', file: '../ssl/ssl_lib.c', line,
});

export class SClientDialogue {
  constructor(private readonly host: OpenSslHost, private readonly channel: TlsPeerChannelPort, private readonly settings: DialogueSettings) {}

  onPush(handler: (text: string) => void): void {
    this.channel.onPush(handler);
  }

  type(chunk: string): DialogueStep {
    if (this.settings.readsCommands) {
      if (chunk.startsWith('Q')) return this.finish();
      if (chunk.startsWith('R')) return this.renegotiate();
      if (chunk.startsWith('K') || chunk.startsWith('k')) return this.keyUpdate(chunk.startsWith('K'));
    }
    const sent = this.settings.convertsLineEnds ? chunk.replace(/\n/g, '\r\n') : chunk;
    return { output: bytesToFileText(this.channel.exchange(fileTextToBytes(sent))), notices: [], status: null };
  }

  replay(input: string): DialogueStep {
    const size = this.settings.convertsLineEnds ? LARGEST_READ / 2 : LARGEST_READ;
    let output = '';
    const notices: string[] = [];
    for (let at = 0; at < input.length; at += size) {
      const step = this.type(input.slice(at, at + size));
      output += step.output;
      notices.push(...step.notices);
      if (step.status !== null) return { output, notices, status: step.status };
    }
    const end = this.finish();
    return { output, notices: [...notices, ...end.notices], status: end.status };
  }

  finish(): DialogueStep {
    this.channel.close();
    return { output: '', notices: this.settings.quiet ? [] : ['DONE'], status: 0 };
  }

  close(): void {
    this.channel.close();
  }

  private renegotiate(): DialogueStep {
    if (this.settings.version === '1.3') return this.interrupted('RENEGOTIATING', wrongVersion('can_renegotiate', 2323));
    this.channel.renegotiate();
    return { output: '', notices: ['RENEGOTIATING'], status: null };
  }

  private keyUpdate(requested: boolean): DialogueStep {
    if (this.settings.version !== '1.3') return this.interrupted('KEYUPDATE', wrongVersion('SSL_key_update', 2286));
    this.channel.keyUpdate(requested);
    return { output: '', notices: ['KEYUPDATE'], status: null };
  }

  private interrupted(command: string, error: QueuedError): DialogueStep {
    this.channel.close();
    return { output: '', notices: [command, printErrors(this.host, [error])], status: 1 };
  }
}
