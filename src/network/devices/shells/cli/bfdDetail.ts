import { formatIosElapsed } from '@/network/devices/shells/cisco/iosElapsed';
import { simulationNowMs } from '@/network/core/SystemClock';
import { bfdControlLength, bfdDiagnosticCode } from '@/network/bfd/BfdWire';
import {
  announcedMinRxUs, announcedMinTxUs, detectionTimeMs, echoIntervalMs, echoIsActive, negotiatedTxIntervalMs,
  type BfdPacket, type BfdPacketRhythm, type BfdSessionRuntime, type BfdState,
} from '@/network/bfd/types';
import { padToWidth } from './TextTable';

const STATE_LABELS: Readonly<Record<BfdState, string>> = { 'admin-down': 'AdminDown', 'down': 'Down', 'init': 'Init', 'up': 'Up' };
const LAST_PACKET_MARGIN = ' '.repeat(13);
const LAST_PACKET_COLUMN = 23;

const flag = (set: boolean): number => (set ? 1 : 0);

function rhythmText({ count, shortestMs, longestMs, totalMs, lastMs }: BfdPacketRhythm, now: number): string {
  const mean = count > 1 ? Math.round(totalMs / (count - 1)) : 0;
  return `Interval (ms) min/max/avg: ${Math.round(shortestMs)}/${Math.round(longestMs)}/${mean} last: ${count === 0 ? 0 : Math.round(now - lastMs)} ms ago`;
}

function lastPacketLines(packet: BfdPacket): string[] {
  const pair = (left: string, right: string): string => `${padToWidth(left, LAST_PACKET_COLUMN)}- ${right}`;
  return [
    `Last packet: ${pair(`Version: ${packet.version}`, `Diagnostic: ${bfdDiagnosticCode(packet.diagnostic)}`)}`,
    ...[
      pair(`State bit: ${STATE_LABELS[packet.state]}`, `Demand bit: ${flag(packet.demand)}`),
      pair(`Poll bit: ${flag(packet.poll)}`, `Final bit: ${flag(packet.final)}`),
      pair(`Multiplier: ${packet.detectMultiplier}`, `Length: ${bfdControlLength(packet)}`),
      pair(`My Discr.: ${packet.myDiscriminator}`, `Your Discr.: ${packet.yourDiscriminator}`),
      pair(`Min tx interval: ${packet.desiredMinTxIntervalUs}`, `Min rx interval: ${packet.requiredMinRxIntervalUs}`),
      `Min Echo interval: ${packet.requiredMinEchoRxIntervalUs}`,
    ].map((line) => `${LAST_PACKET_MARGIN}${line}`),
  ];
}

export function bfdSessionDetail(session: BfdSessionRuntime, protocols: readonly string[]): string[] {
  const now = simulationNowMs();
  const echo = echoIsActive(session);
  return [
    `Session state is ${session.state.toUpperCase()} and ${echo ? `using echo function with ${echoIntervalMs(session)} ms interval` : 'not using echo function'}.`,
    `Local Diag: ${bfdDiagnosticCode(session.localDiag)}, Demand mode: 0, Poll bit: ${flag(session.polling)}`,
    `MinTxInt: ${echo ? announcedMinTxUs(session) : session.desiredMinTxUs}, MinRxInt: ${announcedMinRxUs(session)}, Multiplier: ${session.detectMultiplier}`,
    `Received MinRxInt: ${session.remoteMinRxUs}, Received Multiplier: ${session.remoteDetectMultiplier}`,
    `Holdown (hits): ${detectionTimeMs(session)}(0), Hello (hits): ${negotiatedTxIntervalMs(session)}(${session.sent.count})`,
    `Rx Count: ${session.received.count}, Rx ${rhythmText(session.received, now)}`,
    `Tx Count: ${session.sent.count}, Tx ${rhythmText(session.sent, now)}`,
    ...(protocols.length === 0 ? [] : [`Registered protocols: ${protocols.join(' ')}`]),
    ...(session.state === 'up' ? [`Uptime: ${formatIosElapsed(now - session.lastTransitionMs)}`] : []),
    ...(session.lastPacket === null ? [] : lastPacketLines(session.lastPacket)),
  ];
}
