import { u32 } from '@/network/core/WireBytes';
import type { BfdDiagnostic, BfdPacket, BfdState } from './types';

export const BFD_CONTROL_BYTES = 24;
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

export function bfdControlBytes(packet: BfdPacket): number[] {
  const flags = (STATE_CODES[packet.state] << STATE_SHIFT)
    | (packet.poll ? 0x20 : 0) | (packet.final ? 0x10 : 0) | (packet.controlPlaneIndependent ? 0x08 : 0)
    | (packet.demand ? 0x02 : 0) | (packet.multipoint ? 0x01 : 0);
  return [
    (packet.version << VERSION_SHIFT) | DIAGNOSTIC_CODES[packet.diagnostic], flags, packet.detectMultiplier, BFD_CONTROL_BYTES,
    ...u32(packet.myDiscriminator), ...u32(packet.yourDiscriminator),
    ...u32(packet.desiredMinTxIntervalUs), ...u32(packet.requiredMinRxIntervalUs), ...u32(packet.requiredMinEchoRxIntervalUs),
  ];
}
