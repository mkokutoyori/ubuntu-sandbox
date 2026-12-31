import { equalBytes } from '@/crypto/encoding';
import type { PortNumber } from '../../core/ports/PortNumber';
import type { DialAddress } from '../../tcp/dial';
import type { SnmpExchange, SnmpManager, SnmpQuery, SnmpRetransmission } from '../SnmpManager';
import type { SnmpPacket } from '../types';
import { localizeCredentials, type UsmLocalizedKeys } from './UsmKeys';
import { usmFaultOfReport, type UsmUser } from './UsmEngine';
import type { SnmpV3Message, UsmSecurityLevel } from './SnmpV3Message';
import { isAuthentic, protect, readScopedPdu, type EngineClock } from './UsmSecurity';

export interface UsmSessionSecurity {
  readonly user: UsmUser;
  readonly level: UsmSecurityLevel;
  readonly contextName: string;
  readonly contextEngineId?: Uint8Array;
}

interface RemoteEngine {
  readonly engineId: Uint8Array;
  clock: EngineClock;
  heardAtMs: number;
}

const NOWHERE = new Uint8Array(0);
const UNKNOWN_CLOCK: EngineClock = Object.freeze({ boots: 0, time: 0 });

export class UsmClient {
  private readonly engines = new Map<string, RemoteEngine>();

  constructor(private readonly manager: () => SnmpManager, private readonly nowMs: () => number) {}

  async exchange(query: SnmpQuery, retransmission: SnmpRetransmission): Promise<SnmpExchange> {
    const peer = `${query.server}:${query.port.value}`;
    if (!this.engines.has(peer)) {
      const probe = await this.manager().exchange({ ...query, pduType: 'get-request', oids: [], varBindings: [], probesEngine: true }, retransmission);
      if (probe.kind === 'timeout') return { kind: 'engine-unreachable' };
      if (probe.kind !== 'response') return probe;
      if (!this.engines.has(peer)) return { kind: 'refused', fault: 'unknown-engine-id' };
    }
    for (let attempt = 0; ; attempt++) {
      const answer = await this.manager().exchange(query, retransmission);
      if (answer.kind !== 'response' || answer.packet.pduType !== 'report') return answer;
      const fault = usmFaultOfReport(answer.packet);
      if (fault !== 'not-in-time-window' || attempt > 0) return { kind: 'refused', fault };
    }
  }

  wrap(query: SnmpQuery, packet: SnmpPacket): SnmpV3Message | null {
    const security = query.security;
    if (security === undefined) return null;
    const engine = this.engines.get(`${query.server}:${query.port.value}`);
    if (query.probesEngine === true || engine === undefined) {
      return protect({
        messageId: packet.requestId, level: 'no-auth-no-priv', reportable: true, engineId: NOWHERE, clock: UNKNOWN_CLOCK, userName: '',
        scoped: { contextEngineId: NOWHERE, contextName: '', pdu: packet },
      }, {});
    }
    return protect({
      messageId: packet.requestId, level: security.level, reportable: true, engineId: engine.engineId, clock: this.clockOf(engine),
      userName: security.user.name,
      scoped: { contextEngineId: security.contextEngineId ?? engine.engineId, contextName: security.contextName, pdu: packet },
    }, localizeCredentials(security.user.credentials, engine.engineId));
  }

  unwrap(sender: DialAddress, senderPort: PortNumber, message: SnmpV3Message, security: UsmSessionSecurity): SnmpPacket | null {
    const peer = `${sender}:${senderPort.value}`;
    const { engineId } = message.security;
    const engine = this.engines.get(peer);
    if (engine === undefined) this.engines.set(peer, { engineId, clock: UNKNOWN_CLOCK, heardAtMs: this.nowMs() });
    else if (!equalBytes(engine.engineId, engineId)) return null;
    const keys: UsmLocalizedKeys = message.level === 'no-auth-no-priv' ? {} : localizeCredentials(security.user.credentials, engineId);
    if (message.level !== 'no-auth-no-priv') {
      if (!isAuthentic(message, keys)) return null;
      this.synchronize(peer, message);
    }
    const reading = readScopedPdu(message, keys);
    if (reading.kind !== 'read') return null;
    const { pdu } = reading.scoped;
    const expected = pdu.pduType === 'report' || message.level === security.level;
    return expected ? { ...pdu, requestId: message.messageId } : null;
  }

  private synchronize(peer: string, message: SnmpV3Message): void {
    const engine = this.engines.get(peer);
    if (engine === undefined) return;
    engine.clock = { boots: message.security.engineBoots, time: message.security.engineTime };
    engine.heardAtMs = this.nowMs();
  }

  private clockOf(engine: RemoteEngine): EngineClock {
    if (engine.clock === UNKNOWN_CLOCK) return UNKNOWN_CLOCK;
    return { boots: engine.clock.boots, time: engine.clock.time + Math.floor((this.nowMs() - engine.heardAtMs) / 1000) };
  }
}
