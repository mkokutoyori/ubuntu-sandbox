import { IP_PROTO_TCP, type IPv4Packet } from '../../../core/types';
import type { TcpSegment } from '../../../tcp/types';
import { segmentPayloadSize } from '../../../tcp/TcpStack';
import { flowKeyFromPacket } from './FlowKey';
import type { FirewallSession, SessionTable } from './SessionTable';
import type { FlowDirection } from './TcpStateMachine';

export interface DeadDetectionTally { client: number; server: number; expired: number }

export interface DeadDetection { readonly intervalSec: number; readonly retries: number; readonly tally: DeadDetectionTally }

export type DeadDetectionEvent = { readonly kind: 'probed' } | { readonly kind: 'kept' } | { readonly kind: 'dead'; readonly silent: FlowDirection };

export interface DeadConnectionDetectionDeps {
  settingsOf(session: FirewallSession): DeadDetection | undefined;
  probe(session: FirewallSession, toward: FlowDirection): void;
  notify(session: FirewallSession, event: DeadDetectionEvent): void;
}

interface Inquiry { attempts: number; readonly silent: Set<FlowDirection> }

const isProbed = ({ c2s, tcpState, nextSequence }: FirewallSession): boolean =>
  c2s.protocol === IP_PROTO_TCP && (tcpState === undefined || tcpState === 'established') && nextSequence?.c2s !== undefined && nextSequence.s2c !== undefined;

function answersProbe({ flags, sequence, ...segment }: TcpSegment, expected: number): boolean {
  const bare = flags.ack && !flags.syn && !flags.fin && !flags.rst && segmentPayloadSize({ flags, sequence, ...segment }) === 0;
  return bare && sequence !== (expected - 1) >>> 0;
}

export class DeadConnectionDetection {
  private readonly inquiries = new Map<number, Inquiry>();

  constructor(private readonly deps: DeadConnectionDetectionDeps) {}

  outlivesIdle(sessions: SessionTable, session: FirewallSession): boolean {
    const settings = isProbed(session) ? this.deps.settingsOf(session) : undefined;
    if (settings === undefined) return false;
    const inquiry = this.inquiries.get(session.id) ?? { attempts: 0, silent: new Set<FlowDirection>(['c2s', 's2c']) };
    if (inquiry.attempts >= settings.retries) {
      settings.tally.expired++;
      this.deps.notify(session, { kind: 'dead', silent: [...inquiry.silent][0] });
      return false;
    }
    inquiry.attempts++;
    this.inquiries.set(session.id, inquiry);
    sessions.postpone(session, settings.intervalSec);
    this.deps.notify(session, { kind: 'probed' });
    const sent = session.probesSent ??= { c2s: 0, s2c: 0 };
    for (const side of [...inquiry.silent]) {
      if (this.inquiries.get(session.id) !== inquiry) break;
      sent[side]++;
      settings.tally[side === 'c2s' ? 'client' : 'server']++;
      this.deps.probe(session, side);
    }
    return true;
  }

  takesAnswer(sessions: SessionTable, packet: IPv4Packet): boolean {
    if (this.inquiries.size === 0 || packet.protocol !== IP_PROTO_TCP) return false;
    const found = sessions.lookup(flowKeyFromPacket(packet));
    const inquiry = found && this.inquiries.get(found.session.id);
    if (found === undefined || inquiry === undefined) return false;
    const { session, direction } = found;
    if (!answersProbe(packet.payload as TcpSegment, session.nextSequence![direction]!)) {
      this.inquiries.delete(session.id);
      return false;
    }
    inquiry.silent.delete(direction);
    if (inquiry.silent.size > 0) return true;
    this.inquiries.delete(session.id);
    sessions.refresh(session);
    this.deps.notify(session, { kind: 'kept' });
    return true;
  }

  forget(session: FirewallSession): void { this.inquiries.delete(session.id); }
}
