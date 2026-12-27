import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, TlsPeerChannelPort } from './OpenSslHost';

export interface Spoken { readonly output?: string; readonly notice?: string }

export interface DialogueSettings {
  readonly version: string;
  readonly convertsLineEnds: boolean;
  readonly readsCommands: boolean;
  readonly quiet: boolean;
  readonly renegotiates: boolean;
  readonly renegotiationNotices: readonly string[];
  readonly follow?: (ended: boolean) => readonly Spoken[];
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

const noRenegotiation = (routine: string, file: string, line: number): QueuedError => ({
  code: 0x0a000153, library: 'SSL routines', routine, reason: 'no renegotiation', file: `../ssl/${file}`, line,
});

export class SClientDialogue {
  constructor(private readonly host: OpenSslHost, private readonly channel: TlsPeerChannelPort, private readonly settings: DialogueSettings) {}

  onPush(handler: (text: string) => void): void {
    this.channel.onPush(handler);
  }

  private spoken({ output, notices, status }: DialogueStep): readonly Spoken[] {
    return [...notices.map((notice) => ({ notice })), ...(this.settings.follow?.(status !== null) ?? []), ...(output === '' ? [] : [{ output }])];
  }

  private told(step: DialogueStep): DialogueStep {
    const spoken = this.spoken(step);
    return { output: spoken.map(({ output }) => output ?? '').join(''), notices: spoken.flatMap(({ notice }) => (notice === undefined ? [] : [notice])), status: step.status };
  }

  type(chunk: string): DialogueStep {
    return this.told(this.answer(chunk));
  }

  private answer(chunk: string): DialogueStep {
    if (this.settings.readsCommands) {
      if (chunk.startsWith('Q')) return this.ended();
      if (chunk.startsWith('R')) return this.renegotiate();
      if (chunk.startsWith('K') || chunk.startsWith('k')) return this.keyUpdate(chunk.startsWith('K'));
    }
    const sent = this.settings.convertsLineEnds ? chunk.replace(/\n/g, '\r\n') : chunk;
    return { output: bytesToFileText(this.channel.exchange(fileTextToBytes(sent))), notices: [], status: null };
  }

  replay(input: string, tell: (spoken: Spoken) => void): number | null {
    const size = this.settings.convertsLineEnds ? LARGEST_READ / 2 : LARGEST_READ;
    for (let at = 0; at < input.length; at += size) {
      const step = this.answer(input.slice(at, at + size));
      this.spoken(step).forEach(tell);
      if (step.status !== null) return step.status;
    }
    const end = this.ended();
    this.spoken(end).forEach(tell);
    return end.status;
  }

  finish(): DialogueStep {
    return this.told(this.ended());
  }

  private ended(): DialogueStep {
    this.channel.shutdown();
    return { output: '', notices: this.settings.quiet ? [] : ['DONE'], status: 0 };
  }

  close(): void {
    this.channel.shutdown();
  }

  private renegotiate(): DialogueStep {
    if (this.settings.version === '1.3') return this.interrupted('RENEGOTIATING', wrongVersion('can_renegotiate', 2323));
    if (!this.settings.renegotiates) return this.interrupted('RENEGOTIATING', noRenegotiation('can_renegotiate', 'ssl_lib.c', 2294));
    this.channel.renegotiate();
    if (this.channel.refusedRenegotiation) {
      this.channel.abort('handshake_failure');
      return { output: '', notices: ['RENEGOTIATING', printErrors(this.host, [noRenegotiation('ssl3_read_bytes', 'record/rec_layer_s3.c', 1600)])], status: 1 };
    }
    return { output: '', notices: ['RENEGOTIATING', ...this.settings.renegotiationNotices], status: null };
  }

  private keyUpdate(requested: boolean): DialogueStep {
    if (this.settings.version !== '1.3') return this.interrupted('KEYUPDATE', wrongVersion('SSL_key_update', 2286));
    this.channel.keyUpdate(requested);
    return { output: '', notices: ['KEYUPDATE'], status: null };
  }

  private interrupted(command: string, error: QueuedError): DialogueStep {
    this.channel.shutdown();
    return { output: '', notices: [command, printErrors(this.host, [error])], status: 1 };
  }
}
