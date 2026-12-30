import {
  PPP_CODE, decodeOptions, encodeControlPacket, encodeOptions, type PppControlPacket, type PppOption,
} from './PppPackets';

export type OptionVerdict =
  | { readonly kind: 'accept' }
  | { readonly kind: 'suggest'; readonly value: Uint8Array }
  | { readonly kind: 'reject' };

export interface NegotiationPolicy {
  readonly wanted: () => readonly PppOption[];
  readonly judge: (option: PppOption) => OptionVerdict;
  readonly suggested: (option: PppOption) => void;
  readonly rejected: (option: PppOption) => void;
  readonly opened: () => void;
}

const MAX_CONFIGURE_ATTEMPTS = 40;

export class PppNegotiation {
  private nextId = 0;
  private pendingId = 0;
  private attempts = 0;
  private started = false;
  private localAccepted = false;
  private remoteAccepted = false;

  constructor(private readonly emit: (information: Uint8Array) => void, private readonly policy: NegotiationPolicy) {}

  get isOpen(): boolean { return this.localAccepted && this.remoteAccepted; }

  open(): void {
    if (this.started) return;
    this.started = true;
    this.configure();
  }

  close(): void {
    this.started = false;
    this.localAccepted = false;
    this.remoteAccepted = false;
  }

  receive(packet: PppControlPacket): boolean {
    switch (packet.code) {
      case PPP_CODE.configureRequest: this.answer(packet); return true;
      case PPP_CODE.configureAck:
        if (packet.id === this.pendingId && !this.localAccepted) this.settle(() => { this.localAccepted = true; });
        return true;
      case PPP_CODE.configureNak: this.reconsider(packet, this.policy.suggested); return true;
      case PPP_CODE.configureReject: this.reconsider(packet, this.policy.rejected); return true;
      default: return false;
    }
  }

  send(code: number, data: Uint8Array, id = this.takeId()): void {
    this.emit(encodeControlPacket({ code, id, data }));
  }

  private takeId(): number {
    this.nextId = (this.nextId + 1) & 0xff;
    return this.nextId;
  }

  private configure(): void {
    if (this.attempts++ >= MAX_CONFIGURE_ATTEMPTS) return;
    this.pendingId = this.takeId();
    this.send(PPP_CODE.configureRequest, encodeOptions(this.policy.wanted()), this.pendingId);
  }

  private reconsider(packet: PppControlPacket, apply: (option: PppOption) => void): void {
    if (packet.id !== this.pendingId || this.localAccepted) return;
    for (const option of decodeOptions(packet.data) ?? []) apply(option);
    this.configure();
  }

  private answer(packet: PppControlPacket): void {
    const options = decodeOptions(packet.data);
    if (options === null) return;
    const judged = options.map((option) => ({ option, verdict: this.policy.judge(option) }));
    const refused = judged.filter(({ verdict }) => verdict.kind === 'reject').map(({ option }) => option);
    if (refused.length > 0) {
      this.send(PPP_CODE.configureReject, encodeOptions(refused), packet.id);
      return;
    }
    const corrected = judged.flatMap(({ option, verdict }) => (verdict.kind === 'suggest' ? [{ type: option.type, value: verdict.value }] : []));
    if (corrected.length > 0) {
      this.send(PPP_CODE.configureNak, encodeOptions(corrected), packet.id);
      return;
    }
    const wasAccepted = this.remoteAccepted;
    this.remoteAccepted = true;
    this.send(PPP_CODE.configureAck, packet.data, packet.id);
    this.open();
    if (!wasAccepted) this.announceWhenOpen();
  }

  private settle(change: () => void): void {
    change();
    this.announceWhenOpen();
  }

  private announced = false;

  private announceWhenOpen(): void {
    if (!this.isOpen || this.announced) return;
    this.announced = true;
    this.policy.opened();
  }
}
