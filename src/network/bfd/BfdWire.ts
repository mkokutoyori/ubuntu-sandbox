import { u32 } from '@/network/core/WireBytes';
import { hexToBytes } from '@/crypto/encoding';
import type { BfdAuthenticationSection, BfdAuthenticationType, BfdDiagnostic, BfdEchoPacket, BfdPacket, BfdState } from './types';

export const BFD_CONTROL_BYTES = 24;
export const BFD_ECHO_BYTES = 8;
const AUTHENTICATION_HEADER_BYTES = 8;
const AUTHENTICATION_FLAG = 0x04;
const VERSION_SHIFT = 5;
const STATE_SHIFT = 6;

const DIAGNOSTIC_CODES: Readonly<Record<BfdDiagnostic, number>> = {
  'none': 0,
  'control-detection-time-expired': 1,
  'echo-function-failed': 2,
  'neighbor-signaled-session-down': 3,
  'forwarding-plane-reset': 4,
  'path-down': 5,
  'concatenated-path-down': 6,
  'admin-down': 7,
  'reverse-concatenated-path-down': 8,
  'mis-connectivity-defect': 9,
};

const STATE_CODES: Readonly<Record<BfdState, number>> = { 'admin-down': 0, 'down': 1, 'init': 2, 'up': 3 };

const AUTHENTICATION_CODES: Readonly<Record<BfdAuthenticationType, number>> = {
  'md5': 2, 'meticulous-md5': 3, 'sha-1': 4, 'meticulous-sha-1': 5,
};

export const BFD_DIGEST_BYTES: Readonly<Record<BfdAuthenticationType, number>> = {
  'md5': 16, 'meticulous-md5': 16, 'sha-1': 20, 'meticulous-sha-1': 20,
};

function authenticationBytes(section: BfdAuthenticationSection): number[] {
  return [
    AUTHENTICATION_CODES[section.type], AUTHENTICATION_HEADER_BYTES + BFD_DIGEST_BYTES[section.type], section.keyId, 0,
    ...u32(section.sequence), ...hexToBytes(section.digest),
  ];
}

export function bfdControlLength({ authentication }: Pick<BfdPacket, 'authentication'>): number {
  return BFD_CONTROL_BYTES + (authentication === undefined ? 0 : AUTHENTICATION_HEADER_BYTES + BFD_DIGEST_BYTES[authentication.type]);
}

export function bfdEchoBytes(packet: BfdEchoPacket): number[] {
  return [...u32(packet.discriminator), ...u32(packet.sequence)];
}

export function bfdControlBytes(packet: BfdPacket): number[] {
  const flags = (STATE_CODES[packet.state] << STATE_SHIFT)
    | (packet.poll ? 0x20 : 0) | (packet.final ? 0x10 : 0) | (packet.controlPlaneIndependent ? 0x08 : 0)
    | (packet.authPresent ? AUTHENTICATION_FLAG : 0)
    | (packet.demand ? 0x02 : 0) | (packet.multipoint ? 0x01 : 0);
  return [
    (packet.version << VERSION_SHIFT) | DIAGNOSTIC_CODES[packet.diagnostic], flags, packet.detectMultiplier, bfdControlLength(packet),
    ...u32(packet.myDiscriminator), ...u32(packet.yourDiscriminator),
    ...u32(packet.desiredMinTxIntervalUs), ...u32(packet.requiredMinRxIntervalUs), ...u32(packet.requiredMinEchoRxIntervalUs),
    ...(packet.authentication === undefined ? [] : authenticationBytes(packet.authentication)),
  ];
}

export function bfdDiagnosticCode(diagnostic: BfdDiagnostic): number {
  return DIAGNOSTIC_CODES[diagnostic];
}
