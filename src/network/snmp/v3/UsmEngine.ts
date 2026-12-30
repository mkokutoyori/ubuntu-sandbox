import { equalBytes } from '@/crypto/encoding';
import { v, vb, type SnmpCommunityAcl, type SnmpPacket } from '../types';
import type { PortNumber } from '../../core/ports/PortNumber';
import type { ScopedPdu, SnmpV3Message, UsmSecurityLevel } from './SnmpV3Message';
import { localizeCredentials, type UsmCredentials, type UsmLocalizedKeys } from './UsmKeys';
import { isAuthentic, protect, readScopedPdu, type EngineClock } from './UsmSecurity';

const USM_STATISTICS = '1.3.6.1.6.3.15.1.1';
const TIME_WINDOW_SEC = 150;

export type UsmFault =
  | 'unsupported-security-level' | 'not-in-time-window' | 'unknown-user-name'
  | 'unknown-engine-id' | 'wrong-digest' | 'decryption-error';

const FAULT_ARC: Readonly<Record<UsmFault, number>> = Object.freeze({
  'unsupported-security-level': 1, 'not-in-time-window': 2, 'unknown-user-name': 3,
  'unknown-engine-id': 4, 'wrong-digest': 5, 'decryption-error': 6,
});

export function usmFaultOfReport(pdu: SnmpPacket): UsmFault | null {
  const oid = pdu.varBindings[0]?.oid;
  return (Object.keys(FAULT_ARC) as UsmFault[]).find((fault) => oid === `${USM_STATISTICS}.${FAULT_ARC[fault]}.0`) ?? null;
}

const LEVEL_RANK: Readonly<Record<UsmSecurityLevel, number>> = Object.freeze({ 'no-auth-no-priv': 0, 'auth-no-priv': 1, 'auth-priv': 2 });

export function levelReaches(level: UsmSecurityLevel, required: UsmSecurityLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[required];
}

function supportedLevel(credentials: UsmCredentials): UsmSecurityLevel {
  const { auth, priv } = credentials.localized ?? credentials;
  if (auth === undefined) return 'no-auth-no-priv';
  return priv === undefined ? 'auth-no-priv' : 'auth-priv';
}

export interface UsmUser {
  readonly name: string;
  readonly credentials: UsmCredentials;
}

export interface UsmAgentUser extends UsmUser {
  readonly minimumLevel: UsmSecurityLevel;
  readonly queryPort: PortNumber;
  readonly access: SnmpCommunityAcl;
}

export type UsmAdmission =
  | { readonly kind: 'accepted'; readonly level: UsmSecurityLevel; readonly scoped: ScopedPdu }
  | { readonly kind: 'fault'; readonly fault: UsmFault; readonly report: SnmpV3Message | null }
  | { readonly kind: 'malformed' };

export interface UsmEngineHost {
  engineId(): Uint8Array;
  clock(): EngineClock;
}

export class UsmEngine {
  private readonly faults = new Map<UsmFault, number>();

  constructor(private readonly host: UsmEngineHost) {}

  engineId(): Uint8Array { return this.host.engineId(); }

  faultCount(fault: UsmFault): number { return this.faults.get(fault) ?? 0; }

  admit(message: SnmpV3Message, user: UsmUser | undefined): UsmAdmission {
    const { security, level } = message;
    if (!equalBytes(security.engineId, this.host.engineId())) return this.fault(message, 'unknown-engine-id');
    if (user === undefined) return this.fault(message, 'unknown-user-name');
    if (!levelReaches(supportedLevel(user.credentials), level)) return this.fault(message, 'unsupported-security-level');
    const keys = this.keysOf(user);
    if (level !== 'no-auth-no-priv') {
      if (!isAuthentic(message, keys)) return this.fault(message, 'wrong-digest');
      if (!this.isTimely(security.engineBoots, security.engineTime)) return this.fault(message, 'not-in-time-window', user);
    }
    const reading = readScopedPdu(message, keys);
    if (reading.kind === 'undecipherable') return this.fault(message, 'decryption-error');
    if (reading.kind === 'malformed') return { kind: 'malformed' };
    return { kind: 'accepted', level, scoped: reading.scoped };
  }

  issue(messageId: number, user: UsmUser, level: UsmSecurityLevel, pdu: SnmpPacket, contextName = ''): SnmpV3Message | null {
    const engineId = this.host.engineId();
    return protect({
      messageId, level, reportable: false, engineId, clock: this.host.clock(), userName: user.name,
      scoped: { contextEngineId: engineId, contextName, pdu },
    }, this.keysOf(user));
  }

  private keysOf(user: UsmUser): UsmLocalizedKeys {
    return localizeCredentials(user.credentials, this.host.engineId());
  }

  private isTimely(boots: number, time: number): boolean {
    const clock = this.host.clock();
    return boots === clock.boots && Math.abs(clock.time - time) <= TIME_WINDOW_SEC;
  }

  private fault(message: SnmpV3Message, fault: UsmFault, user?: UsmUser): UsmAdmission {
    const count = this.faultCount(fault) + 1;
    this.faults.set(fault, count);
    if (!message.reportable) return { kind: 'fault', fault, report: null };
    const requestId = message.data.kind === 'plain' ? message.data.scoped.pdu.requestId : 0;
    const pdu: SnmpPacket = {
      type: 'snmp', version: 'v2c', community: '', pduType: 'report', requestId, errorStatus: 'no-error', errorIndex: 0,
      varBindings: [vb(`${USM_STATISTICS}.${FAULT_ARC[fault]}.0`, v('counter32', count))],
    };
    const report = this.issue(message.messageId, user ?? { name: message.security.userName, credentials: {} },
      user === undefined ? 'no-auth-no-priv' : 'auth-no-priv', pdu);
    return { kind: 'fault', fault, report };
  }
}
