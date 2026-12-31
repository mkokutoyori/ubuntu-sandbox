import { simulationNowMs } from '@/network/core/SystemClock';

import type { NetworkPdu } from '@/network/core/NetworkPdu';
export const UDP_PORT_BFD_CONTROL = 3784;
export const UDP_PORT_BFD_ECHO = 3785;
export const UDP_PORT_BFD_MULTIHOP = 4784;
export const DEFAULT_BFD_SLOW_TIMERS_MS = 1000;
export const BFD_SEQUENCE_SPACE = 2 ** 32;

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

export type BfdAuthenticationType = 'md5' | 'meticulous-md5' | 'sha-1' | 'meticulous-sha-1';

export interface BfdAuthenticationKey {
  readonly type: BfdAuthenticationType;
  readonly keyId: number;
  readonly secret: string;
}

export interface BfdAuthenticationSection {
  readonly type: BfdAuthenticationType;
  readonly keyId: number;
  readonly sequence: number;
  readonly digest: string;
}

export interface BfdEchoPacket extends NetworkPdu {
  type: 'bfd-echo';
  discriminator: number;
  sequence: number;
}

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
  authentication?: BfdAuthenticationSection;
}

export interface BfdPacketRhythm {
  count: number;
  shortestMs: number;
  longestMs: number;
  totalMs: number;
  lastMs: number;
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
  slowTimersUs: number;
  echoEnabled: boolean;
  multihopSource: string | null;
  authentication: BfdAuthenticationKey | undefined;
  sentSequence: number;
  receivedSequence: number | null;
  polling: boolean;
  announced: string;
  echoSequence: number;
  echoSentMs: number;
  echoHeardMs: number;
  remoteMinTxUs: number;
  remoteMinRxUs: number;
  remoteMinEchoRxUs: number;
  remoteDetectMultiplier: number;
  lastPacket: BfdPacket | null;
  received: BfdPacketRhythm;
  sent: BfdPacketRhythm;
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

export function silentRhythm(): BfdPacketRhythm {
  return { count: 0, shortestMs: 0, longestMs: 0, totalMs: 0, lastMs: 0 };
}

export function notePacket(rhythm: BfdPacketRhythm, nowMs: number): void {
  if (rhythm.count > 0) {
    const elapsed = nowMs - rhythm.lastMs;
    rhythm.shortestMs = rhythm.count === 1 ? elapsed : Math.min(rhythm.shortestMs, elapsed);
    rhythm.longestMs = Math.max(rhythm.longestMs, elapsed);
    rhythm.totalMs += elapsed;
  }
  rhythm.count++;
  rhythm.lastMs = nowMs;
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
    slowTimersUs: DEFAULT_BFD_SLOW_TIMERS_MS * 1000, echoEnabled: false, multihopSource: null, authentication: undefined,
    sentSequence: Math.floor(Math.random() * BFD_SEQUENCE_SPACE), receivedSequence: null, polling: false, announced: '',
    echoSequence: 0, echoSentMs: 0, echoHeardMs: 0,
    remoteMinTxUs: 0, remoteMinRxUs: 0, remoteMinEchoRxUs: 0, remoteDetectMultiplier: 0, lastPacket: null,
    received: silentRhythm(), sent: silentRhythm(),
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

export function echoIsActive(s: BfdSessionRuntime): boolean {
  return s.echoEnabled && s.state === 'up' && s.multihopSource === null && s.remoteMinEchoRxUs > 0;
}

export function announcedMinTxUs(s: BfdSessionRuntime): number {
  return s.state !== 'up' || echoIsActive(s) ? Math.max(s.desiredMinTxUs, s.slowTimersUs) : s.desiredMinTxUs;
}

export function announcedMinRxUs(s: BfdSessionRuntime): number {
  return echoIsActive(s) ? Math.max(s.requiredMinRxUs, s.slowTimersUs) : s.requiredMinRxUs;
}

export function detectionTimeMs(s: BfdSessionRuntime): number {
  return (Math.max(announcedMinRxUs(s), s.remoteMinTxUs) * (s.remoteDetectMultiplier || s.detectMultiplier)) / 1000;
}

export function negotiatedTxIntervalMs(s: BfdSessionRuntime): number {
  return Math.max(s.polling ? s.desiredMinTxUs : announcedMinTxUs(s), s.remoteMinRxUs) / 1000;
}

export function echoIntervalMs(s: BfdSessionRuntime): number {
  return Math.max(s.desiredMinTxUs, s.remoteMinEchoRxUs) / 1000;
}

export function echoDetectionTimeMs(s: BfdSessionRuntime): number {
  return echoIntervalMs(s) * s.detectMultiplier;
}
