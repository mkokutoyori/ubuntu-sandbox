export const ETHERTYPE_STP = 0x4242;
export const STP_BRIDGE_MAC = '01:80:c2:00:00:00';
/**
 * Cisco's proprietary PVST+/SSTP destination MAC. Real IOS sends the CST
 * BPDU on a trunk's native VLAN untagged to `STP_BRIDGE_MAC` like plain
 * 802.1D, but sends one extra, 802.1Q-tagged BPDU per non-native VLAN to
 * this address (LLC/SNAP-encapsulated on the wire) so a receiving switch's
 * hardware can tell "PVST+ per-VLAN hello" apart from the common tree BPDU
 * without needing to already know the trunk's VLAN membership.
 */
export const PVST_PLUS_MAC = '01:00:0c:cc:cc:cd';

export type StpBpduType = 'config' | 'tcn';
/**
 * Port roles per IEEE 802.1D-2004 §17.7. Classic 802.1D only names
 * root/designated/blocked, but the rapid (802.1w) role taxonomy
 * distinguishes the two kinds of blocked port — and Cisco/Huawei show
 * commands report them separately even in legacy mode:
 *  - `alternate`: blocked because a *different* bridge offers a better
 *    path to the root (an alternate path to the root port);
 *  - `backup`: blocked because *our own* bridge offers a superior BPDU
 *    on the same shared segment (backs up a local designated port).
 * Both are in the Discarding/Blocking forwarding state.
 */
export type StpPortRole =
  | 'root' | 'designated' | 'alternate' | 'backup' | 'disabled';

export interface BridgeId {
  priority: number;
  mac: string;
}

export type StpProtocolMode = 'stp' | 'rstp' | 'mstp';

export interface StpBpdu {
  type: 'stp';
  bpduType: StpBpduType;
  vlan?: number;
  cist?: boolean;
  protocolId: 0x0000;
  version: 0 | 2;
  flags: number;
  proposal?: boolean;
  agreement?: boolean;
  senderRole?: StpPortRole;
  senderLearning?: boolean;
  senderForwarding?: boolean;
  rootBridge: BridgeId;
  rootPathCost: number;
  senderBridge: BridgeId;
  portId: number;
  messageAgeSec: number;
  maxAgeSec: number;
  helloSec: number;
  forwardDelaySec: number;
  topologyChange: boolean;
  topologyChangeAck: boolean;
  mstConfigId?: { name: string; revision: number; digest: string };
}

export interface StpPortGuards {
  portFast: boolean;
  bpduGuard: boolean;
  rootGuard: boolean;
  /** `spanning-tree bpdufilter enable` — hard per-port override, independent of portfast state. */
  bpduFilter: boolean;
  /** `spanning-tree guard loop` — hard per-port override, independent of the `loopguard default` global. */
  loopGuard: boolean;
}

export function defaultPortGuards(): StpPortGuards {
  return {
    portFast: false, bpduGuard: false, rootGuard: false,
    bpduFilter: false, loopGuard: false,
  };
}

export const UPLINKFAST_DEFAULT_RATE = 150;

export const UPLINKFAST_RATE_RANGE: readonly [number, number] = [0, 32000];

export interface StpConfig {
  enabled: boolean;
  /**
   * Les VLAN pour lesquels `no spanning-tree vlan <n>` a coupe l'arbre.
   *
   * C'est une notion PAR VLAN parce que la commande en nomme un :
   * `enabled` seul, qui est global, faisait couper tous les autres.
   */
  disabledVlans: Set<number>;
  mode: StpProtocolMode;
  bridgePriority: number;
  helloSec: number;
  maxAgeSec: number;
  forwardDelaySec: number;
  baseMac: string;
  bpduGuardGlobal: boolean;
  portfastDefault: boolean;
  bpduFilterGlobal: boolean;
  loopGuardGlobal: boolean;
  uplinkFast: boolean;
  uplinkFastMaxUpdateRate: number;
  backboneFast: boolean;
}

export interface MstRegion {
  name: string;
  revision: number;
  instances: Map<number, ReadonlySet<number>>;
}

export function createDefaultMstRegion(): MstRegion {
  return { name: '', revision: 0, instances: new Map() };
}


export interface StpPortInfo {
  role: StpPortRole;
  cost: number;
  designatedRoot: BridgeId;
  designatedBridge: BridgeId;
  designatedCost: number;
  designatedPort: number;
  ageMs: number;
  /**
   * Timers as advertised by whoever sent this BPDU. A non-root bridge runs
   * on the root's values, not on its own — that is what makes a Max Age or
   * Forward Delay set on the root take effect network-wide.
   */
  helloSec?: number;
  maxAgeSec?: number;
  forwardDelaySec?: number;
  /** Message Age carried by the BPDU, incremented at each relay. */
  messageAgeSec?: number;
}

export function createDefaultStpConfig(baseMac: string): StpConfig {
  return {
    enabled: true,
    disabledVlans: new Set<number>(),
    mode: 'stp',
    bridgePriority: 32768,
    helloSec: 2,
    maxAgeSec: 20,
    forwardDelaySec: 15,
    baseMac: baseMac.toLowerCase(),
    bpduGuardGlobal: false,
    portfastDefault: false,
    bpduFilterGlobal: false,
    loopGuardGlobal: false,
    uplinkFast: false,
    uplinkFastMaxUpdateRate: UPLINKFAST_DEFAULT_RATE,
    backboneFast: false,
  };
}

const SHORT_PATH_COSTS: ReadonlyArray<readonly [number, number]> = [
  [20_000_000, 1], [10_000_000, 2], [2_000_000, 3], [1_000_000, 4],
  [600_000, 6], [500_000, 7], [400_000, 8], [300_000, 9], [200_000, 12], [100_000, 19], [10_000, 100],
];
const LONG_PATH_COST_NUMERATOR = 20_000_000_000;
const LONG_PATH_COST_CEILING = 200_000_000;

export function defaultPathCost(speedKbps: number): number {
  return SHORT_PATH_COSTS.find(([kbps]) => speedKbps >= kbps)?.[1] ?? 200;
}

export function defaultPathCostLong(speedKbps: number): number {
  return speedKbps <= 0 ? LONG_PATH_COST_CEILING : Math.max(1, Math.round(LONG_PATH_COST_NUMERATOR / speedKbps));
}

export function compareBridge(a: BridgeId, b: BridgeId): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  const am = a.mac.toLowerCase();
  const bm = b.mac.toLowerCase();
  return am < bm ? -1 : am > bm ? 1 : 0;
}

export function bridgeEquals(a: BridgeId, b: BridgeId): boolean {
  return a.priority === b.priority
    && a.mac.toLowerCase() === b.mac.toLowerCase();
}

export function bridgeToString(b: BridgeId): string {
  return `${b.priority}/${b.mac}`;
}
