import type { StreamConnection } from '../engine/Host';
import { RELP_RET, type RelpCode } from './RelpCode';
import { encodeRelpFrame, nextTransaction, RelpFrameDecoder, type OversizeMode, type RelpFrame } from './RelpFrame';
import { checkVersion, offersSyslog, offersText, parseOffers } from './RelpOffers';

const NOTHING = new Uint8Array(0);

export interface RelpServerEvents {
  onSyslog(message: Uint8Array): void;
  onError(object: string, message: string): void;
  onGenericError(message: string): void;
  onEnd(session: RelpServerSession): void;
}

export interface RelpServerOptions {
  readonly maxDataSize: number;
  readonly oversize: OversizeMode;
  readonly object: string;
}

export class RelpServerSession {
  private readonly decoder: RelpFrameDecoder;
  private expectedTransaction = 1;
  private opened = false;
  private syslogEnabled = false;
  private ended = false;

  constructor(private readonly connection: StreamConnection, private readonly options: RelpServerOptions, private readonly events: RelpServerEvents) {
    this.decoder = new RelpFrameDecoder({
      maxDataSize: options.maxDataSize, oversize: options.oversize, reportOversize: (message) => events.onGenericError(message),
    });
  }

  attach(): void {
    this.connection.onData((bytes) => this.receive(bytes));
    this.connection.onClose(() => this.peerClosed());
  }

  end(): void {
    if (this.ended) return;
    this.ended = true;
    this.connection.write(encodeRelpFrame(0, 'serverclose', NOTHING));
    this.connection.close();
    this.events.onEnd(this);
  }

  private peerClosed(): void {
    if (this.ended) return;
    this.events.onError(
      this.options.object,
      this.connection.closedByPeer ? 'server closed relp session, session broken' : 'error when receiving data, session broken',
    );
    this.end();
  }

  private receive(bytes: Uint8Array): void {
    if (this.ended) return;
    if (this.decoder.push(bytes, (frame) => this.dispatch(frame)) !== RELP_RET.OK) this.end();
  }

  private respond(transaction: number, text: string): void {
    this.connection.write(encodeRelpFrame(transaction, 'rsp', new TextEncoder().encode(text)));
  }

  private dispatch(frame: RelpFrame): RelpCode {
    if (this.ended) return RELP_RET.SESSION_BROKEN;
    if (frame.transaction !== 0) {
      if (frame.transaction !== this.expectedTransaction) return RELP_RET.INVALID_TXNR;
      this.expectedTransaction = nextTransaction(this.expectedTransaction);
    }
    switch (frame.command) {
      case 'syslog':
        this.acceptSyslog(frame);
        return RELP_RET.OK;
      case 'open':
        return this.open(frame);
      case 'close':
        this.respond(frame.transaction, '');
        return RELP_RET.SESSION_CLOSED;
      case 'serverclose':
        return RELP_RET.SESSION_CLOSED;
      case 'rsp':
        return RELP_RET.NOT_FOUND;
      default:
        return RELP_RET.INVALID_CMD;
    }
  }

  private acceptSyslog(frame: RelpFrame): void {
    if (!this.syslogEnabled) {
      this.respond(frame.transaction, '500 command disabled');
      return;
    }
    this.events.onSyslog(frame.data);
    this.respond(frame.transaction, '200 OK');
  }

  private open(frame: RelpFrame): RelpCode {
    let failure: RelpCode = RELP_RET.OK;
    if (this.opened) {
      this.events.onError('session', 'received session open request for already open session - aborting session');
      this.respond(frame.transaction, '500 protocol error: connection already open');
      failure = RELP_RET.SESSION_OPEN;
    } else {
      const offers = parseOffers(new TextDecoder().decode(frame.data));
      failure = checkVersion(offers, 'server');
      if (failure === RELP_RET.OK && !offersSyslog(offers)) failure = RELP_RET.RQD_FEAT_MISSING;
    }
    if (failure !== RELP_RET.OK) {
      this.respond(
        frame.transaction,
        failure === RELP_RET.RQD_FEAT_MISSING ? '500 required command not supported by client' : `500 error ${failure} on connect`,
      );
      return failure;
    }
    this.syslogEnabled = true;
    this.opened = true;
    this.respond(frame.transaction, `200 OK\n${offersText()}`);
    return RELP_RET.OK;
  }
}
