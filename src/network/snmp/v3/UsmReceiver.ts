import { equalBytes, bytesToHex } from '@/crypto/encoding';
import type { SnmpPacket } from '../types';
import type { NotificationPrincipal } from '../trapd/ReceivedNotification';
import type { SnmpV3Message } from './SnmpV3Message';
import { localizeCredentials } from './UsmKeys';
import type { UsmUserDirective } from './UsmOptions';
import { isAuthentic, readScopedPdu, type EngineClock } from './UsmSecurity';

const TIME_WINDOW_SEC = 150;

export class UsmReceiver {
  private readonly latest = new Map<string, EngineClock>();

  constructor(private readonly users: readonly UsmUserDirective[]) {}

  open(message: SnmpV3Message): { readonly pdu: SnmpPacket; readonly principal: NotificationPrincipal } | null {
    const { security, level } = message;
    const user = this.users.find((candidate) => candidate.name === security.userName
      && candidate.engineId !== null && equalBytes(candidate.engineId, security.engineId));
    if (user === undefined) return null;
    const keys = localizeCredentials(user.credentials, security.engineId);
    if (level !== 'no-auth-no-priv' && !(isAuthentic(message, keys) && this.isTimely(message))) return null;
    const reading = readScopedPdu(message, keys);
    if (reading.kind !== 'read') return null;
    return { pdu: reading.scoped.pdu, principal: { user: user.name, level, contextName: reading.scoped.contextName } };
  }

  private isTimely(message: SnmpV3Message): boolean {
    const engine = bytesToHex(message.security.engineId);
    const { engineBoots: boots, engineTime: time } = message.security;
    const known = this.latest.get(engine);
    if (known !== undefined && (boots < known.boots || (boots === known.boots && time < known.time - TIME_WINDOW_SEC))) return false;
    if (known === undefined || boots > known.boots || time > known.time) this.latest.set(engine, { boots, time });
    return true;
  }
}
