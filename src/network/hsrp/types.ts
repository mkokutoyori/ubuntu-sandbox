import { simulationNowMs } from '@/network/core/SystemClock';

import type { FhrpGroupBase } from '../fhrp/types';
import type { NetworkPdu } from '@/network/core/NetworkPdu';
import { createDefaultFhrpConfig, trackedPriority, type FhrpTrackEntry } from '../fhrp/types';
export const UDP_PORT_HSRP = 1985;
export const HSRP_MULTICAST_V1 = '224.0.0.2';
export const HSRP_MULTICAST_V2 = '224.0.0.102';

export type HsrpOpcode = 'hello' | 'coup' | 'resign';
export type HsrpState =
  | 'init' | 'listen' | 'learn' | 'speak' | 'standby' | 'active';

export interface HsrpPacket extends NetworkPdu {
  type: 'hsrp';
  version: 1 | 2;
  opcode: HsrpOpcode;
  state: HsrpState;
  helloSec: number;
  holdSec: number;
  priority: number;
  group: number;
  authText: string;
  vip: string;
  senderIp: string;
}

export type HsrpTrackEntry = FhrpTrackEntry;

export interface HsrpGroupRuntime extends FhrpGroupBase {
  iface: string;
  group: number;
  state: HsrpState;
  vip: string | null;
  priority: number;
  preempt: boolean;
  helloSec: number;
  holdSec: number;
  version: 1 | 2;
  authText: string;
  activeRouterIp: string | null;
  activeRouterPriority: number;
  standbyRouterIp: string | null;
  standbyRouterPriority: number;
  lastHeardActiveMs: number;
  lastHeardStandbyMs: number;
  lastTransitionMs: number;
  stateChanges: number;
  tracks: HsrpTrackEntry[];
  vipLearn: boolean;
  /**
   * Synchronous stand-in for the RFC 2281 Listen/Learn phase: a fresh
   * group first advertises in Speak ("probes"); only if no active
   * router answers does it claim Active. Reset on link loss.
   */
  probed: boolean;
}

export interface HsrpConfig {
  enabled: boolean;
  groups: Map<string, HsrpGroupRuntime>;
}

export { makeFhrpKey as makeKey } from '../fhrp/types';

export function createDefaultHsrpConfig(): HsrpConfig {
  return createDefaultFhrpConfig<HsrpGroupRuntime>();
}

export function defaultGroupRuntime(iface: string, group: number, version: 1 | 2 = 1): HsrpGroupRuntime {
  return {
    iface, group, state: 'init', vip: null, priority: 100, preempt: false,
    helloSec: 3, holdSec: 10, version, authText: 'cisco',
    activeRouterIp: null, activeRouterPriority: 0,
    standbyRouterIp: null, standbyRouterPriority: 0,
    lastHeardActiveMs: 0, lastHeardStandbyMs: 0, lastTransitionMs: simulationNowMs(), stateChanges: 0,
    tracks: [],
    vipLearn: false,
    probed: false,
  };
}

export function effectivePriority(g: HsrpGroupRuntime): number {
  return trackedPriority(g.priority, g.tracks, 0, 255);
}

/** HSRPv1 carries the group in one octet (RFC 2281: 00-00-0C-07-AC-XX). */
export const HSRP_V1_MAX_GROUP = 255;
/** HSRPv2 carries the group in the low 12 bits (0000.0C9F.F000-FFFF). */
export const HSRP_V2_MAX_GROUP = 4095;

export function hsrpMaxGroup(version: 1 | 2): number {
  return version === 2 ? HSRP_V2_MAX_GROUP : HSRP_V1_MAX_GROUP;
}

export function hsrpVirtualMac(group: number, version: 1 | 2): string {
  const max = hsrpMaxGroup(version);
  if (!Number.isInteger(group) || group < 0 || group > max) {
    throw new RangeError(
      `HSRP version ${version} group ${group} is out of range (0-${max})`);
  }
  if (version === 2) {
    return `0000.0c9f.f${group.toString(16).padStart(3, '0')}`;
  }
  return `0000.0c07.ac${group.toString(16).padStart(2, '0')}`;
}

// Election comparison is shared across the FHRP family.
export { compareFhrpCandidates as compareSpeaker } from '../fhrp/types';
