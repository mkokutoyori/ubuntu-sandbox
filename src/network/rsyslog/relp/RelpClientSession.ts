import type { StreamConnection } from '../engine/Host';
import { RELP_RET, type RelpCode } from './RelpCode';
import { encodeRelpFrame, nextTransaction, RELP_DEFAULT_MAX_DATA_SIZE, RelpFrameDecoder, type RelpFrame } from './RelpFrame';
import { checkVersion, offersSyslog, offersText, parseOffers } from './RelpOffers';

export const RELP_DEFAULT_WINDOW = 128;

const NOTHING = new Uint8Array(0);

export type RelpProgress = RelpCode | 'wait';

type SessionState = 'idle' | 'open-sent' | 'open-answered' | 'ready' | 'window-full' | 'close-sent' | 'disconnected' | 'broken';

interface UnackedFrame {
  transaction: number;
  readonly command: 'open' | 'syslog' | 'close';
  readonly data: Uint8Array;
}

export interface RelpClientOptions {
  readonly windowSize: number;
  readonly timeoutSeconds: number;
  connect(): StreamConnection | { readonly code: RelpCode } | 'wait';
  nowSeconds(): number;
  onError(object: string | null, message: string): void;
  onGenericError(message: string): void;
}

export class RelpClientSession {
  private state: SessionState = 'idle';
  private connection: StreamConnection | null = null;
  private decoder: RelpFrameDecoder | null = null;
  private inbox: Uint8Array[] = [];
  private finished = false;
  private transaction = 1;
  private unacked: UnackedFrame[] = [];
  private waitingSince: number | null = null;
  private opening = false;
  private syslogOffered = false;

  constructor(private readonly options: RelpClientOptions) {}

  get unacknowledged(): number {
    return this.unacked.length;
  }

  connect(): RelpProgress {
    if (!this.opening) {
      const failure = this.startOpening();
      if (failure === 'wait') return 'wait';
      if (failure !== RELP_RET.OK) return this.openingFailed(failure);
    }
    const answered = this.waitFor('open-answered', this.options.timeoutSeconds);
    if (answered === 'wait') return 'wait';
    this.opening = false;
    if (answered !== RELP_RET.OK) return this.openingFailed(answered);
    if (!this.syslogOffered) {
      this.options.onError(null, 'error in CltConnChkOffers, session broken');
      this.state = 'broken';
      return this.openingFailed(RELP_RET.RQD_FEAT_MISSING);
    }
    this.state = 'ready';
    return this.resendUnacked();
  }

  sendSyslog(message: Uint8Array): RelpProgress {
    const ready = this.waitFor('ready', this.options.timeoutSeconds);
    if (ready !== RELP_RET.OK) return ready;
    if (this.isBroken()) return RELP_RET.SESSION_BROKEN;
    return this.sendCommand('syslog', message);
  }

  close(): void {
    const connection = this.connection;
    if (connection === null) return;
    if (this.state !== 'disconnected' && !this.isBroken()) {
      this.receivePending();
      if (!this.isBroken() && this.sendCommand('close', NOTHING) === RELP_RET.OK) {
        this.state = 'close-sent';
        this.receivePending();
      }
    }
    connection.close();
    this.connection = null;
    this.state = 'disconnected';
  }

  private isBroken(): boolean {
    return this.state === 'broken';
  }

  private startOpening(): RelpProgress {
    this.connection?.close();
    this.connection = null;
    this.inbox = [];
    this.finished = false;
    this.waitingSince = null;
    this.transaction = 1;
    this.decoder = new RelpFrameDecoder({
      maxDataSize: RELP_DEFAULT_MAX_DATA_SIZE, oversize: 'client', reportOversize: (message) => this.options.onGenericError(message),
    });
    const connection = this.options.connect();
    if (connection === 'wait') return 'wait';
    if ('code' in connection) return connection.code;
    this.connection = connection;
    connection.onData((bytes) => { if (this.connection === connection) this.inbox.push(bytes); });
    connection.onClose(() => { if (this.connection === connection) this.finished = true; });
    const sent = this.sendCommand('open', new TextEncoder().encode(offersText()));
    if (sent !== RELP_RET.OK) return sent;
    this.state = 'open-sent';
    this.opening = true;
    return RELP_RET.OK;
  }

  private openingFailed(code: RelpCode): RelpCode {
    this.options.onError(null, 'error opening connection to remote peer');
    if (this.unacked.at(-1)?.command === 'open') this.unacked.pop();
    return code;
  }

  private resendUnacked(): RelpCode {
    for (const frame of this.unacked) {
      frame.transaction = this.transaction;
      this.transaction = nextTransaction(this.transaction);
      if (this.connection?.write(encodeRelpFrame(frame.transaction, frame.command, frame.data)) !== null) return RELP_RET.IO_ERR;
    }
    return RELP_RET.OK;
  }

  private sendCommand(command: UnackedFrame['command'], data: Uint8Array): RelpCode {
    const transaction = this.transaction;
    this.transaction = nextTransaction(transaction);
    if (this.connection === null || this.connection.write(encodeRelpFrame(transaction, command, data)) !== null) {
      this.options.onError(null, 'io error in RawSendCommand, session broken');
      this.state = 'broken';
      return RELP_RET.SESSION_BROKEN;
    }
    this.unacked.push({ transaction, command, data });
    if (this.unacked.length >= this.options.windowSize) this.state = 'window-full';
    return RELP_RET.OK;
  }

  private waitFor(expected: SessionState, timeoutSeconds: number): RelpProgress {
    const received = this.receivePending();
    const now = this.options.nowSeconds();
    this.waitingSince ??= now;
    let outcome: RelpProgress = received;
    if (received === RELP_RET.OK && this.state !== expected && !this.isBroken()) {
      outcome = now - this.waitingSince >= timeoutSeconds ? RELP_RET.TIMED_OUT : 'wait';
    }
    if (outcome === 'wait') return outcome;
    this.waitingSince = null;
    if (outcome === RELP_RET.TIMED_OUT || outcome === RELP_RET.SESSION_BROKEN) {
      this.options.onError(null, 'error waiting on required session state, session broken');
      this.state = 'broken';
    }
    return outcome;
  }

  private receivePending(): RelpCode {
    if (this.connection === null || this.decoder === null) return RELP_RET.SESSION_BROKEN;
    if (this.inbox.length > 0) {
      for (const chunk of this.inbox.splice(0)) {
        const outcome = this.decoder.push(chunk, (frame) => this.dispatch(frame));
        if (outcome !== RELP_RET.OK) return outcome;
      }
      return RELP_RET.OK;
    }
    if (!this.finished && !this.connection.closedByPeer) return RELP_RET.OK;
    this.options.onError(
      null, this.connection.closedByPeer ? 'server closed relp session, session broken' : 'error when receiving data, session broken',
    );
    this.state = 'broken';
    return RELP_RET.SESSION_BROKEN;
  }

  private dispatch(frame: RelpFrame): RelpCode {
    if (frame.command === 'serverclose') {
      this.state = 'broken';
      return RELP_RET.SESSION_CLOSED;
    }
    if (frame.command !== 'rsp') return RELP_RET.INVALID_CMD;
    return this.acknowledged(frame);
  }

  private acknowledged(frame: RelpFrame): RelpCode {
    const text = new TextDecoder().decode(frame.data);
    const index = this.unacked.findIndex((candidate) => candidate.transaction === frame.transaction);
    const closing = index >= 0 && this.unacked[index].command === 'close';
    const status = /^(\d{3}) /.exec(text)?.[1];
    if (status === undefined && !closing) return RELP_RET.INVALID_RSPHDR;
    if (index < 0) return RELP_RET.NOT_FOUND;
    const [answered] = this.unacked.splice(index, 1);
    if (this.state === 'window-full' && this.unacked.length < this.options.windowSize) this.state = 'ready';
    if (closing) return RELP_RET.OK;
    if (status !== '200') {
      this.options.onError('rsp command', 'peer sent error response');
      return RELP_RET.RSP_STATE_ERR;
    }
    return answered.command === 'open' ? this.serverOffers(text) : RELP_RET.OK;
  }

  private serverOffers(text: string): RelpCode {
    const offers = parseOffers(text.slice(text.indexOf('\n') < 0 ? text.length : text.indexOf('\n') + 1));
    const verdict = checkVersion(offers, 'client');
    if (verdict !== RELP_RET.OK) return verdict;
    this.syslogOffered = offersSyslog(offers);
    this.state = 'open-answered';
    return RELP_RET.OK;
  }
}
