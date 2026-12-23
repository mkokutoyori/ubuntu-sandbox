import { bytesToFileText, fileTextToBytes, utf8ToBytes } from '@/crypto/encoding';
import type { ConnectionChannel, SshConnection } from '../connection/SshConnection';
import {
  decodeExitStatus, encodeEnvRequest, encodePtyRequest, encodeStringPayload,
} from '../connection/ChannelPayloads';
import { SSH_EXTENDED_DATA_STDERR } from '../transport/SshMessageNumbers';
import { AGENT_FORWARDING_REQUEST } from '../agent/AgentWire';
import { AbstractSshChannel } from './AbstractSshChannel';
import type { ExecChannelOptions, ExecResult, ExecWrite, ISshExecChannel } from './ISshChannel';

const EXIT_ON_SIGNAL = 255;

function joinChunks(chunks: readonly Uint8Array[]): string {
  const merged = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    merged.set(chunk, at);
    at += chunk.length;
  }
  return bytesToFileText(merged);
}

function inArrivalOrder(pieces: readonly { readonly fd: 1 | 2; readonly bytes: Uint8Array }[]): ExecWrite[] {
  const runs: { fd: 1 | 2; chunks: Uint8Array[] }[] = [];
  for (const { fd, bytes } of pieces) {
    if (runs.at(-1)?.fd === fd) runs.at(-1)!.chunks.push(bytes);
    else runs.push({ fd, chunks: [bytes] });
  }
  return runs.map(({ fd, chunks }) => ({ fd, text: joinChunks(chunks) }));
}

export class SshExecChannel
  extends AbstractSshChannel
  implements ISshExecChannel
{
  readonly type = 'exec' as const;

  private channel: ConnectionChannel | null = null;
  private result: ExecResult | null = null;
  private readonly received: { readonly fd: 1 | 2; readonly bytes: Uint8Array }[] = [];
  private readonly clientNotices: string[] = [];
  private exitStatus: number | null = null;
  private shown = 0;
  private asking = false;
  private readonly waiters: Array<(r: ExecResult) => void> = [];

  constructor(
    private readonly connection: SshConnection,
    channelId: number,
    private readonly command: string,
    private readonly options: ExecChannelOptions = {},
  ) {
    super(channelId, 'exec');
  }

  protected handleOpen(): void {
    const channel = this.connection.beginOpen('session');
    this.channel = channel;
    channel.onData((data) => {
      this.received.push({ fd: 1, bytes: data });
      this.answerWhenAsked(channel);
    });
    channel.onExtendedData((type, data) => {
      if (type === SSH_EXTENDED_DATA_STDERR) this.received.push({ fd: 2, bytes: data });
    });
    channel.onRequest((request) => {
      if (request.name === 'exit-status') this.exitStatus = decodeExitStatus(request.payload);
      else if (request.name === 'exit-signal') this.exitStatus = EXIT_ON_SIGNAL;
      else request.reply(false);
    });
    channel.onClose(() => this.settle());
    channel.whenOpened((failure) => {
      if (failure !== null) {
        this.received.push({ fd: 2, bytes: utf8ToBytes(`channel open failed: ${failure.description}\n`) });
        this.exitStatus = EXIT_ON_SIGNAL;
        this.settle();
        return;
      }
      for (const [name, value] of this.options.environment ?? []) {
        void channel.request('env', encodeEnvRequest(name, value), false);
      }
      const pty = this.options.pty;
      const ptyGranted = pty === undefined
        ? Promise.resolve(true)
        : channel.request('pty-req', encodePtyRequest({
          term: pty.term, columns: pty.columns, rows: pty.rows, pixelWidth: 0, pixelHeight: 0, modes: new Uint8Array([0]),
        }), true);
      const agentRequested = this.options.forwardAgent === true
        ? ptyGranted.then(() => channel.request(AGENT_FORWARDING_REQUEST, undefined, true))
        : ptyGranted;
      void ptyGranted.then((granted) => {
        if (!granted) this.clientNotices.push(`PTY allocation request failed on channel ${channel.localId}\n`);
      });
      void agentRequested.then(() => {
        if (this.options.stdin !== undefined) {
          if (this.options.stdin !== '') channel.write(fileTextToBytes(this.options.stdin));
          channel.eof();
        }
        return this.options.loginShell === true
          ? channel.request('shell', undefined, true)
          : channel.request('exec', encodeStringPayload(this.command), true);
      }).then((accepted) => {
        if (accepted) return;
        this.received.push({ fd: 2, bytes: utf8ToBytes(`${this.options.loginShell === true ? 'shell' : 'exec'} request failed\n`) });
        this.exitStatus = EXIT_ON_SIGNAL;
        channel.close();
      });
    });
  }

  protected handleClose(): void {
    this.channel?.close();
  }

  private answerWhenAsked(channel: ConnectionChannel): void {
    const answer = this.options.answer;
    if (answer === undefined || this.asking) return;
    this.asking = true;
    void Promise.resolve().then(async () => {
      const said = this.stream(1);
      if (this.result !== null || said.length === this.shown || said.endsWith('\n')) return;
      const pending = said.slice(this.shown);
      this.shown = said.length;
      const reply = await answer(pending);
      if (this.result !== null) return;
      if (reply === null) channel.eof();
      else channel.write(utf8ToBytes(`${reply}\n`));
    }).finally(() => { this.asking = false; });
  }

  private stream(fd: 1 | 2): string {
    return joinChunks(this.received.filter((piece) => piece.fd === fd).map(({ bytes }) => bytes));
  }

  private settle(): void {
    if (this.result !== null) return;
    const stdout = this.stream(1);
    this.result = {
      clientNotices: this.clientNotices.join(''), stdout, stderr: this.stream(2), written: inArrivalOrder(this.received), exitCode: this.exitStatus ?? 0,
      ...(this.shown === 0 ? {} : { unshownStdout: stdout.slice(this.shown) }),
    };
    for (const waiter of this.waiters.splice(0)) waiter(this.result);
  }

  run(): ExecResult | null {
    if (!this._isOpen) {
      throw new Error('SshExecChannel: cannot execute on closed channel');
    }
    return this.result;
  }

  execute(): Promise<ExecResult> {
    return new Promise<ExecResult>((resolve) => {
      if (this.result !== null) resolve(this.result);
      else this.waiters.push(resolve);
    });
  }

  get stdout(): string {
    return this.result?.stdout ?? '';
  }

  get exitCode(): number {
    return this.result?.exitCode ?? -1;
  }
}
