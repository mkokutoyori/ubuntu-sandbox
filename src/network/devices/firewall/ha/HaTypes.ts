import type { FirewallRoute } from '../l3/RouteTable';
import type { IPv6RouteEntry } from '../../router/IPv6DataPlane';
import type { SessionTable } from '../session/SessionTable';

export type HaMode = 'standalone' | 'a-a' | 'a-p';

export type HaRole = 'standalone' | 'master' | 'slave';

export interface HaHeartbeatDevice {
  readonly iface: string;
  readonly priority: number;
}

export interface HaRouteTimers {
  readonly ttlSec: number;
  readonly waitSec: number;
  readonly holdSec: number;
}

export interface HaSyncedRoutes {
  readonly ipv4: readonly { readonly vdom: string; readonly route: FirewallRoute }[];
  readonly ipv6: readonly {
    readonly prefix: string; readonly prefixLength: number; readonly nextHop: string | null; readonly iface: string;
    readonly type: IPv6RouteEntry['type']; readonly metric: number;
  }[];
}

export interface HaRouteUpdate {
  readonly type: 'fgcp-routes';
  readonly groupId: number;
  readonly groupName: string;
  readonly passwordDigest: string;
  readonly fromSerial: string;
  readonly routes: HaSyncedRoutes;
}

export interface HaConfiguration {
  readonly mode: HaMode;
  readonly groupId: number;
  readonly groupName: string;
  readonly password: string;
  readonly priority: number;
  readonly override: boolean;
  readonly sessionPickup: boolean;
  readonly syncConfiguration?: boolean;
  readonly heartbeatDevices: readonly HaHeartbeatDevice[];
  readonly monitored: readonly string[];
  readonly heartbeatIntervalTicks: number;
  readonly lostThreshold: number;
  readonly helloHolddownSec: number;
  readonly gratuitousArps: number;
  readonly gratuitousArpIntervalSec: number;
  readonly routeTimers: HaRouteTimers;
  readonly managementStatus: boolean;
  readonly managementInterfaces: readonly string[];
}

export const HA_DEFAULTS: HaConfiguration = Object.freeze({
  mode: 'standalone',
  groupId: 0,
  groupName: '',
  password: '',
  priority: 128,
  override: false,
  sessionPickup: false,
  heartbeatDevices: Object.freeze([]),
  monitored: Object.freeze([]),
  heartbeatIntervalTicks: 2,
  lostThreshold: 6,
  helloHolddownSec: 20,
  gratuitousArps: 5,
  gratuitousArpIntervalSec: 8,
  routeTimers: Object.freeze({ ttlSec: 10, waitSec: 0, holdSec: 10 }),
  managementStatus: false,
  managementInterfaces: Object.freeze([]),
});

export interface HaSyncedSession {
  readonly vdom: string;
  readonly key: string;
  readonly ingressZone: string;
  readonly egressZone: string;
  readonly ingressInterface: string;
  readonly egressInterface: string;
  readonly timeoutSec: number;
  readonly policyId?: string;
}

export interface VdomSessions {
  readonly vdom: string;
  readonly table: SessionTable;
}

export interface HaTrafficCounters {
  readonly bytes: number;
  readonly packets: number;
  readonly dropped: number;
  readonly errors: number;
}

export interface HaInterfaceStats {
  readonly iface: string;
  readonly medium: string;
  readonly up: boolean;
  readonly rx: HaTrafficCounters;
  readonly tx: HaTrafficCounters;
}

export interface HaMemberUsage {
  readonly sessions: number;
  readonly cpuUser: number;
  readonly cpuNice: number;
  readonly cpuSystem: number;
  readonly cpuIdle: number;
  readonly memoryPercent: number;
  readonly heartbeat: readonly HaInterfaceStats[];
  readonly monitored: readonly HaInterfaceStats[];
}

export const NO_MEMBER_USAGE: HaMemberUsage = Object.freeze({
  sessions: 0, cpuUser: 0, cpuNice: 0, cpuSystem: 0, cpuIdle: 100,
  memoryPercent: 0, heartbeat: Object.freeze([]), monitored: Object.freeze([]),
});

export interface HaHeartbeat {
  readonly type: 'fgcp-heartbeat';
  readonly groupId: number;
  readonly groupName: string;
  readonly passwordDigest: string;
  readonly serial: string;
  readonly hostname: string;
  readonly priority: number;
  readonly override: boolean;
  readonly monitoredUp: number;
  readonly uptimeMs: number;
  readonly role: HaRole;
  readonly configurationDigest: string;
  readonly configuration: string;
  readonly sessionPickup: boolean;
  readonly steppingDown: boolean;
  readonly sessions: readonly HaSyncedSession[];
  readonly usage: HaMemberUsage;
}

export type HaCommandKind =
  | 'sync-pull' | 'authenticate' | 'cli' | 'disconnect' | 'set-priority';

export interface HaCommandRequest {
  readonly type: 'fgcp-command-request';
  readonly groupId: number;
  readonly groupName: string;
  readonly passwordDigest: string;
  readonly fromSerial: string;
  readonly toSerial: string;
  readonly exchangeId: number;
  readonly kind: HaCommandKind;
  readonly admin: string;
  readonly secret: string;
  readonly token: string;
  readonly line: string;
}

export interface HaCommandReply {
  readonly type: 'fgcp-command-reply';
  readonly groupId: number;
  readonly groupName: string;
  readonly passwordDigest: string;
  readonly fromSerial: string;
  readonly toSerial: string;
  readonly exchangeId: number;
  readonly accepted: boolean;
  readonly token: string;
  readonly output: string;
}

export interface HaPeer {
  readonly serial: string;
  hostname: string;
  priority: number;
  override: boolean;
  monitoredUp: number;
  uptimeMs: number;
  role: HaRole;
  steppingDown: boolean;
  configurationDigest: string;
  silentTicks: number;
  lastSeenAt: number;
  usage: HaMemberUsage;
}

export interface HaCandidate {
  readonly serial: string;
  readonly priority: number;
  readonly monitoredUp: number;
  readonly uptimeMs: number;
}

export type HaElectionReason =
  | 'only-member'
  | 'monitored-interfaces'
  | 'priority'
  | 'uptime'
  | 'serial'
  | 'forced-failover';

export interface HaElection {
  readonly winner: string;
  readonly reason: HaElectionReason;
  readonly runnerUp?: string;
}

const UPTIME_GRANULARITY_MS = 5 * 60 * 1000;

export function electPrimary(
  candidates: readonly HaCandidate[], override = false,
): HaElection {
  if (candidates.length === 1) {
    return { winner: candidates[0].serial, reason: 'only-member' };
  }

  const sorted = [...candidates].sort((left, right) =>
    compareCandidates(left, right, override));
  return { winner: sorted[0].serial, reason: reasonAgainst(sorted[0], sorted[1], override), runnerUp: sorted[1].serial };
}

function uptimeSteps(candidate: HaCandidate): number {
  return Math.floor(candidate.uptimeMs / UPTIME_GRANULARITY_MS);
}

function compareCandidates(
  left: HaCandidate, right: HaCandidate, override: boolean,
): number {
  if (left.monitoredUp !== right.monitoredUp) return right.monitoredUp - left.monitoredUp;

  for (const criterion of orderedCriteria(override)) {
    if (criterion === 'priority' && left.priority !== right.priority) {
      return right.priority - left.priority;
    }
    if (criterion === 'uptime' && uptimeSteps(left) !== uptimeSteps(right)) {
      return uptimeSteps(right) - uptimeSteps(left);
    }
  }

  return left.serial < right.serial ? 1 : -1;
}

function orderedCriteria(override: boolean): readonly HaElectionReason[] {
  return override ? ['priority', 'uptime'] : ['uptime', 'priority'];
}

function reasonAgainst(
  winner: HaCandidate, runnerUp: HaCandidate, override: boolean,
): HaElectionReason {
  if (winner.monitoredUp !== runnerUp.monitoredUp) return 'monitored-interfaces';

  for (const criterion of orderedCriteria(override)) {
    if (criterion === 'priority' && winner.priority !== runnerUp.priority) return 'priority';
    if (criterion === 'uptime' && uptimeSteps(winner) !== uptimeSteps(runnerUp)) return 'uptime';
  }

  return 'serial';
}

export interface HaElectionRecord {
  readonly at: number;
  readonly serial: string;
  readonly reason: HaElectionReason;
  readonly peer?: string;
  readonly linkFailures: number;
}

export function electionSentence(record: HaElectionRecord): string {
  const peer = `peer member ${record.peer ?? ''}`;
  const because: Record<HaElectionReason, string> = {
    'only-member': "it's the only member in the cluster",
    'monitored-interfaces': `the value ${record.linkFailures} of link-failure + pingsvr-failure is less than ${peer}`,
    priority: `its override priority is larger than ${peer}`,
    uptime: `its uptime is larger than ${peer}`,
    serial: 'it has the largest value of serial number',
    'forced-failover': `EXE_FAIL_OVER flag is set on ${peer}`,
  };
  return `${record.serial} is selected as the primary because ${because[record.reason]}.`;
}
