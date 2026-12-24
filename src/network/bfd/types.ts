import { simulationNowMs } from '@/network/core/SystemClock';

import type { NetworkPdu } from '@/network/core/NetworkPdu';
export const UDP_PORT_BFD_CONTROL = 3784;
export const UDP_PORT_BFD_ECHO = 3785;

export type BfdState = 'admin-down' | 'down' | 'init' | 'up';

export type BfdDiagnostic =
  | 'none'
  | 'control-detection-time-expired'
  | 'echo-function-failed'
  | 'neighbor-signaled-session-down'
  | 'forwarding-plane-reset'
  | 'path-down'
  | 'concatenated-path-down'
  | 'admin-down'
  | 'reverse-concatenated-path-down'
  | 'mis-connectivity-defect';

export interface BfdPacket extends NetworkPdu {
  type: 'bfd';
  version: 1;
  diagnostic: BfdDiagnostic;
  state: BfdState;
  poll: boolean;
  final: boolean;
  controlPlaneIndependent: boolean;
  authPresent: boolean;
  demand: boolean;
  multipoint: boolean;
  detectMultiplier: number;
  myDiscriminator: number;
  yourDiscriminator: number;
  desiredMinTxIntervalUs: number;
  requiredMinRxIntervalUs: number;
  requiredMinEchoRxIntervalUs: number;
}

export interface BfdSessionRuntime {
  iface: string;
  neighborIp: string;
  localDiscriminator: number;
  remoteDiscriminator: number;
  state: BfdState;
  remoteState: BfdState;
  localDiag: BfdDiagnostic;
  remoteDiag: BfdDiagnostic;
  desiredMinTxUs: number;
  requiredMinRxUs: number;
  detectMultiplier: number;
  remoteMinTxUs: number;
  remoteMinRxUs: number;
  lastHeardMs: number;
  lastTxMs: number;
  lastTransitionMs: number;
  adminUp: boolean;
}

export interface BfdConfig {
  enabled: boolean;
  sessions: Map<string, BfdSessionRuntime>;
}

export function bfdNextState(local: BfdState, remote: BfdState, adminUp: boolean): BfdState {
  if (!adminUp) return 'admin-down';
  if (remote === 'admin-down') return 'down';
  if (local === 'admin-down') return 'down';
  if (local === 'down') {
    if (remote === 'down') return 'init';
    if (remote === 'init') return 'up';
    return 'down';
  }
  if (local === 'init') {
    if (remote === 'init' || remote === 'up') return 'up';
    return 'init';
  }
  if (remote === 'down') return 'down';
  return 'up';
}

export function makeKey(iface: string, neighborIp: string): string {
  return `${iface}|${neighborIp}`;
}

export function createDefaultBfdConfig(): BfdConfig {
  return { enabled: true, sessions: new Map() };
}

let discCounter = 1;
export function nextDiscriminator(): number {
  return ++discCounter;
}

export function defaultSession(iface: string, neighborIp: string): BfdSessionRuntime {
  return {
    iface, neighborIp,
    localDiscriminator: nextDiscriminator(),
    remoteDiscriminator: 0,
    state: 'down', remoteState: 'down',
    localDiag: 'none', remoteDiag: 'none',
    desiredMinTxUs: 1_000_000,
    requiredMinRxUs: 1_000_000,
    detectMultiplier: 3,
    remoteMinTxUs: 0, remoteMinRxUs: 0,
    lastHeardMs: 0, lastTxMs: 0,
    lastTransitionMs: simulationNowMs(),
    adminUp: true,
  };
}

export interface BfdTimers {
  readonly txMs: number;
  readonly rxMs: number;
  readonly multiplier: number;
}

export function applyTimers(session: BfdSessionRuntime, timers: BfdTimers): void {
  session.desiredMinTxUs = Math.max(50_000, timers.txMs * 1000);
  session.requiredMinRxUs = Math.max(50_000, timers.rxMs * 1000);
  session.detectMultiplier = Math.max(1, Math.min(50, timers.multiplier));
}

export function detectionTimeMs(s: BfdSessionRuntime): number {
  const txUs = Math.max(s.desiredMinTxUs, s.remoteMinRxUs);
  const mult = s.detectMultiplier;
  return Math.max(50, (txUs * mult) / 1000);
}

export function negotiatedTxIntervalMs(s: BfdSessionRuntime): number {
  const txUs = Math.max(s.desiredMinTxUs, s.remoteMinRxUs || s.desiredMinTxUs);
  return Math.max(50, txUs / 1000);
}
