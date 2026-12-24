import { concatBytes } from '@/crypto/encoding';
import { RELP_RET, type RelpCode } from './RelpCode';

export const RELP_DEFAULT_MAX_DATA_SIZE = 128 * 1024;
export const RELP_MAX_DATA_SIZE = 999_999_999;

const MAX_NUMBER_DIGITS = 9;
const MAX_COMMAND_LENGTH = 32;
const HIGHEST_TRANSACTION = 999_999_999;
const LINE_FEED = 0x0a;
const SPACE = 0x20;

export type OversizeMode = 'abort' | 'truncate' | 'accept';

export interface RelpFrame {
  readonly transaction: number;
  readonly command: string;
  readonly data: Uint8Array;
}

export interface FrameLimits {
  readonly maxDataSize: number;
  readonly oversize: OversizeMode | 'client';
  reportOversize(message: string): void;
}

export function nextTransaction(transaction: number): number {
  return transaction >= HIGHEST_TRANSACTION ? 1 : transaction + 1;
}

export function encodeRelpFrame(transaction: number, command: string, data: Uint8Array): Uint8Array {
  const header = new TextEncoder().encode(`${transaction} ${command} ${data.length}${data.length > 0 ? ' ' : ''}`);
  return concatBytes([header, data, Uint8Array.of(LINE_FEED)]);
}

type Stage = 'transaction' | 'command' | 'length' | 'data' | 'trailer';

function isDigit(octet: number): boolean {
  return octet >= 0x30 && octet <= 0x39;
}

function isLetter(octet: number): boolean {
  return (octet >= 0x41 && octet <= 0x5a) || (octet >= 0x61 && octet <= 0x7a);
}

export class RelpFrameDecoder {
  private stage: Stage = 'transaction';
  private digits = 0;
  private transaction = 0;
  private command = '';
  private announced = 0;
  private received = 0;
  private kept = new Uint8Array(0);

  constructor(private readonly limits: FrameLimits) {}

  private restart(): void {
    this.stage = 'transaction';
    this.digits = 0;
    this.transaction = 0;
    this.command = '';
    this.announced = 0;
    this.received = 0;
    this.kept = new Uint8Array(0);
  }

  push(bytes: Uint8Array, onFrame: (frame: RelpFrame) => RelpCode): RelpCode {
    let index = 0;
    while (index < bytes.length) {
      if (this.stage === 'data') {
        const taken = Math.min(bytes.length - index, this.announced - this.received);
        const room = Math.max(0, this.kept.length - this.received);
        this.kept.set(bytes.subarray(index, index + Math.min(taken, room)), Math.min(this.received, this.kept.length));
        this.received += taken;
        index += taken;
        if (this.received === this.announced) this.stage = 'trailer';
        continue;
      }
      const octet = bytes[index++];
      const failure = this.stage === 'trailer' ? this.finish(octet, onFrame) : this.header(octet, onFrame);
      if (failure !== RELP_RET.OK) return failure;
    }
    return RELP_RET.OK;
  }

  private finish(octet: number, onFrame: (frame: RelpFrame) => RelpCode): RelpCode {
    if (octet !== LINE_FEED) return RELP_RET.INVALID_FRAME;
    const frame: RelpFrame = { transaction: this.transaction, command: this.command, data: this.kept };
    this.restart();
    return onFrame(frame);
  }

  private header(octet: number, onFrame: (frame: RelpFrame) => RelpCode): RelpCode {
    switch (this.stage) {
      case 'transaction':
        if (isDigit(octet)) {
          if (this.digits++ === MAX_NUMBER_DIGITS) return RELP_RET.INVALID_FRAME;
          this.transaction = this.transaction * 10 + octet - 0x30;
          return RELP_RET.OK;
        }
        if (octet !== SPACE || this.digits === 0) return RELP_RET.INVALID_FRAME;
        this.stage = 'command';
        return RELP_RET.OK;
      case 'command':
        if (isLetter(octet)) {
          if (this.command.length === MAX_COMMAND_LENGTH) return RELP_RET.INVALID_FRAME;
          this.command += String.fromCharCode(octet);
          return RELP_RET.OK;
        }
        if (octet !== SPACE) return RELP_RET.INVALID_FRAME;
        this.stage = 'length';
        this.digits = 0;
        return RELP_RET.OK;
      default:
        return this.lengthOctet(octet, onFrame);
    }
  }

  private lengthOctet(octet: number, onFrame: (frame: RelpFrame) => RelpCode): RelpCode {
    if (isDigit(octet)) {
      if (this.digits++ === MAX_NUMBER_DIGITS) return RELP_RET.INVALID_FRAME;
      this.announced = this.announced * 10 + octet - 0x30;
      return RELP_RET.OK;
    }
    if (this.announced === 0) return this.finish(octet, onFrame);
    if (octet !== SPACE) return RELP_RET.INVALID_FRAME;
    const stored = this.sizeToKeep();
    if (stored === null) return RELP_RET.DATA_TOO_LONG;
    this.kept = new Uint8Array(stored);
    this.stage = 'data';
    return RELP_RET.OK;
  }

  private sizeToKeep(): number | null {
    const { maxDataSize, oversize } = this.limits;
    if (this.announced <= maxDataSize) return this.announced;
    const sizes = `size ${this.announced}, configured max ${maxDataSize} -`;
    switch (oversize) {
      case 'client':
        this.limits.reportOversize(`server response frame too long, ${sizes}session will be closed (aborted)`);
        return null;
      case 'abort':
        this.limits.reportOversize(`frame too long, ${sizes}session will be closed (aborted)`);
        return null;
      case 'truncate':
        this.limits.reportOversize(`frame too long, ${sizes}frame will be truncated, but session continues`);
        return maxDataSize;
      case 'accept':
        this.limits.reportOversize(
          `frame too long, ${sizes}frame will still be accepted and session continues. Note that this can be casued by an attack on your system.`,
        );
        return this.announced;
    }
  }
}
