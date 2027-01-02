import type { FirewallRoute } from '../l3/RouteTable';
import type { IPv6RouteEntry } from '../../router/IPv6DataPlane';
import type { StreamNumbering } from '../../../nat/StreamShift';
import type { FirewallSession, SessionTable, SessionTranslation } from '../session/SessionTable';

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

export interface HaMemoryFailover {
  readonly thresholdPercent: number;
  readonly monitorPeriodSec: number;
  readonly sampleRateSec: number;
  readonly flipTimeoutMin: number;
}

export interface HaPingServerFailover {
  readonly interfaces: readonly string[];
  readonly threshold: number;
  readonly flipTimeoutMin: number;
  readonly resetsSecondary: boolean;
}

export interface HaConfiguration {
  readonly mode: HaMode;
  readonly groupId: number;
  readonly groupName: string;
  readonly password: string;
  readonly priority: number;
  readonly override: boolean;
  readonly sessionPickup: boolean;
  readonly pickupConnectionless: boolean;
  readonly pickupDelayed: boolean;
  readonly syncConfiguration?: boolean;
  readonly heartbeatDevices: readonly HaHeartbeatDevice[];
  readonly monitored: readonly string[];
  readonly heartbeatIntervalMs: number;
  readonly lostThreshold: number;
  readonly helloHolddownSec: number;
  readonly uptimeMarginSec: number;
  readonly failoverHoldSec: number;
  readonly overrideWaitSec: number;
  readonly linkFailedSignal: boolean;
  readonly memoryFailover: HaMemoryFailover | null;
  readonly pingServerFailover: HaPingServerFailover;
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
  pickupConnectionless: false,
  pickupDelayed: false,
  heartbeatDevices: Object.freeze([]),
  monitored: Object.freeze([]),
  heartbeatIntervalMs: 200,
  lostThreshold: 6,
  helloHolddownSec: 20,
  uptimeMarginSec: 300,
  failoverHoldSec: 0,
  overrideWaitSec: 0,
  linkFailedSignal: false,
  memoryFailover: null,
  pingServerFailover: Object.freeze({ interfaces: Object.freeze([]), threshold: 0, flipTimeoutMin: 60, resetsSecondary: true }),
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
  readonly replyKey?: string;
  readonly translation?: SessionTranslation;
  readonly numbering?: StreamNumbering;
  readonly nextSequence?: FirewallSession['nextSequence'];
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

export interface HaStanding {
  readonly linkFailures: number;
  readonly pingServerFailures: number;
  readonly memoryExhausted: boolean;
  readonly awaitingOverride: boolean;
  readonly uptimeMs: number;
}

export interface HaHeartbeat {
  readonly type: 'fgcp-heartbeat';
  readonly groupId: number;
  readonly groupName: string;
  readonly passwordDigest: string;
  readonly serial: string;
  readonly hostname: string;
  readonly priority: number;
  readonly override: boolean;
  readonly standing: HaStanding;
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
  standing: HaStanding;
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
  readonly standing: HaStanding;
}

export type HaElectionReason =
  | 'only-member'
  | 'failures'
  | 'memory'
  | 'priority'
  | 'uptime'
  | 'serial'
  | 'forced-failover';

export interface HaElection {
  readonly winner: string;
  readonly reason: HaElectionReason;
  readonly runnerUp?: string;
}

export function failuresOf({ standing }: HaCandidate): number {
  return standing.linkFailures + standing.pingServerFailures;
}

export function electPrimary(
  candidates: readonly HaCandidate[], rules: { readonly override: boolean; readonly uptimeMarginSec: number },
): HaElection {
  if (candidates.length === 1) return { winner: candidates[0].serial, reason: 'only-member' };
  const sorted = [...candidates].sort((left, right) => contest(left, right, rules).preference);
  return { winner: sorted[0].serial, reason: contest(sorted[0], sorted[1], rules).reason, runnerUp: sorted[1].serial };
}

interface Contest {
  readonly preference: number;
  readonly reason: HaElectionReason;
}

function contest(left: HaCandidate, right: HaCandidate, rules: Parameters<typeof electPrimary>[1]): Contest {
  const age = right.standing.uptimeMs - left.standing.uptimeMs;
  const uptime: Contest = { reason: 'uptime', preference: Math.abs(age) > rules.uptimeMarginSec * 1000 ? age : 0 };
  const priority: Contest = { reason: 'priority', preference: effectivePriority(right) - effectivePriority(left) };
  const contests: readonly Contest[] = [
    { reason: 'failures', preference: failuresOf(left) - failuresOf(right) },
    { reason: 'memory', preference: Number(left.standing.memoryExhausted) - Number(right.standing.memoryExhausted) },
    ...(rules.override ? [priority, uptime] : [uptime, priority]),
  ];
  return contests.find(({ preference }) => preference !== 0) ?? { reason: 'serial', preference: left.serial < right.serial ? 1 : -1 };
}

function effectivePriority({ priority, standing }: HaCandidate): number {
  return standing.awaitingOverride ? -1 : priority;
}

export interface HaElectionRecord {
  readonly at: number;
  readonly serial: string;
  readonly reason: HaElectionReason;
  readonly peer?: string;
  readonly failures: number;
}

export function electionSentence(record: HaElectionRecord): string {
  const peer = `peer member ${record.peer ?? ''}`;
  const because: Record<HaElectionReason, string> = {
    'only-member': "it's the only member in the cluster",
    memory: `there is high memory usage on ${peer}`,
    failures: `the value ${record.failures} of link-failure + pingsvr-failure is less than ${peer}`,
    priority: `its override priority is larger than ${peer}`,
    uptime: `its uptime is larger than ${peer}`,
    serial: 'it has the largest value of serial number',
    'forced-failover': `EXE_FAIL_OVER flag is set on ${peer}`,
  };
  return `${record.serial} is selected as the primary because ${because[record.reason]}.`;
}
