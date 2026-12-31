import { hexToBytes } from '@/crypto/encoding';
import { PortNumber } from '../core/ports/PortNumber';
import type { SnmpPrivAlgo, SnmpService, SnmpUser, SnmpV3Level } from '../devices/router/management/SnmpService';
import type { SnmpAgent } from './SnmpAgent';
import { UDP_PORT_SNMP } from './types';
import { UsmEngine, type UsmAgentUser } from './v3/UsmEngine';
import type { UsmSecurityLevel } from './v3/SnmpV3Message';
import type { UsmCredentials, UsmPrivProtocol } from './v3/UsmKeys';

const TICKS_PER_SECOND = 100;
const ENGINE_BOOTS = 1;

const SECURITY_LEVELS: Readonly<Record<SnmpV3Level, UsmSecurityLevel>> = {
  noauth: 'no-auth-no-priv', auth: 'auth-no-priv', priv: 'auth-priv',
};

export const securityLevelOf = (level: SnmpV3Level | undefined): UsmSecurityLevel => SECURITY_LEVELS[level ?? 'noauth'];

function privacyOf(algorithm: SnmpPrivAlgo, keyBits: number | undefined): UsmPrivProtocol {
  if (algorithm !== 'aes') return algorithm;
  if (keyBits === 192) return 'aes192-cisco';
  return keyBits === 256 ? 'aes256-cisco' : 'aes128';
}

function credentialsOf(user: SnmpUser): UsmCredentials {
  if (user.authAlgo === undefined || user.authPassword === undefined) return {};
  const auth = { protocol: user.authAlgo === 'sha' ? 'sha1' as const : 'md5' as const, passphrase: user.authPassword };
  if (user.privAlgo === undefined || user.privPassword === undefined) return { auth };
  return { auth, priv: { protocol: privacyOf(user.privAlgo, user.privKeyBits), passphrase: user.privPassword } };
}

function usmUsersOf(service: SnmpService): UsmAgentUser[] {
  return service.getUsers().flatMap((user) => {
    const group = service.getGroups().find((candidate) => candidate.name === user.group && candidate.version === '3');
    if (user.version !== '3' || group === undefined) return [];
    return [{
      name: user.name, credentials: credentialsOf(user), minimumLevel: securityLevelOf(group.v3Level), queryPort: PortNumber.of(UDP_PORT_SNMP),
      access: { community: user.name, access: group.writeView === undefined ? 'ro' as const : 'rw' as const, aclName: user.acl ?? group.acl, viewName: group.readView },
    }];
  });
}

export function secureIosAgent(service: SnmpService, agent: SnmpAgent): void {
  if (agent.servesSecuredRequests()) return;
  const engine = new UsmEngine({
    engineId: () => hexToBytes(service.getEngineId()),
    clock: () => ({ boots: ENGINE_BOOTS, time: Math.floor(agent.uptimeTicks() / TICKS_PER_SECOND) }),
  });
  agent.setSecurity(engine, () => usmUsersOf(service), (port) => service.isEnabled() && port.value === UDP_PORT_SNMP);
}
