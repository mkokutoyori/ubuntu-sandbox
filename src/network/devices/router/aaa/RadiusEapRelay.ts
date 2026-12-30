import type { EapRoundOutcome } from '@/network/radius/RadiusClientAgent';
import { decodeEapPacket, eapPacketToWireHex, encodeEapPacket } from '@/network/radius/eap';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import type { EapAnswer, EapResponder, EapResponderRequest } from '@/network/ipsec/Ikev2Eap';

export type EapRound = (username: string, eapHex: string, state: string | null) => Promise<EapRoundOutcome>;

const FIRST_IDENTIFIER = 1;

export class RadiusEapRelay implements EapResponder {
  private username: string | null;
  private state: string | null = null;
  private verdict: 'accept' | 'reject' | null = null;

  constructor(private readonly round: EapRound, private readonly request: Pick<EapResponderRequest, 'identity' | 'queryIdentity'>) {
    this.username = request.queryIdentity || request.identity.kind === 'address' ? null : request.identity.value;
  }

  start(): Uint8Array | null | Promise<Uint8Array | null> {
    if (this.request.queryIdentity) return encodeEapPacket({ type: 'eap', code: 'request', identifier: FIRST_IDENTIFIER, eapType: 'identity', payload: '' });
    if (this.username === null) return null;
    const identity = eapPacketToWireHex({ type: 'eap', code: 'response', identifier: FIRST_IDENTIFIER, eapType: 'identity', payload: this.username });
    return this.relay(identity).then(({ next, result }) => (result === null ? next : null));
  }

  handle(incoming: Uint8Array): Promise<EapAnswer> {
    const packet = decodeEapPacket(incoming);
    if (packet?.eapType === 'identity' && this.request.queryIdentity && this.username === null) this.username = packet.payload ?? '';
    return this.relay(bytesToHex(incoming));
  }

  authenticatedUser(): string | null { return this.verdict === 'accept' ? this.username : null; }

  claimedUser(): string | null { return this.username; }

  private async relay(eapHex: string): Promise<EapAnswer> {
    const outcome = await this.round(this.username ?? '', eapHex, this.state);
    if (outcome.kind === 'challenge') {
      this.state = outcome.state;
      return { next: hexToBytes(outcome.eapMessageHex), result: null };
    }
    this.verdict = outcome.kind === 'accept' ? 'accept' : 'reject';
    const carried = outcome.kind === 'timeout' ? null : outcome.eapMessageHex;
    return { next: carried === null ? null : hexToBytes(carried), result: this.verdict };
  }
}
