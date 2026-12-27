import { adjustTimeouts, unmeasured, type TimeoutInfo } from './TimeoutInfo';
import type { TimingTemplate } from './TimingTemplate';

export type ProbeReplies = ReadonlyArray<number | undefined>;

export interface PacedHost {
  readonly times: TimeoutInfo;
  readonly probes: readonly ProbeReplies[];
  readonly doneAtFirstReply: boolean;
  readonly answersTimingPings: boolean;
}

const INITIAL_CWND = 10;
const INITIAL_SSTHRESH = 75;
const CC_SCALE_MAX = 50;
const PING_MAGNIFIER = 3;
const PING_TIME_US = 1_250_000;
const LINK_PING_TIME_US = 250_000;
const PROBES_BETWEEN_PINGS = 10;
const PROBES_BEFORE_GROUP_TIMING = 80;
const RATE_LIMIT_DETECTION_US = 1_000_000;
const GROUP_DROP_CWND_DIVISOR = 2;

class CongestionWindow {
  cwnd: number;
  updates = 0;
  lastDropUs = 0;
  private ssthresh = INITIAL_SSTHRESH;
  private expected = 0;
  private received = 0;

  constructor(private readonly timing: TimingTemplate) {
    this.cwnd = Math.min(INITIAL_CWND, timing.maxParallelism);
  }

  settle(): void {
    this.expected++;
    this.updates++;
  }

  acknowledge(magnifier: number): void {
    this.received++;
    const scale = Math.min(this.expected / this.received, CC_SCALE_MAX) * magnifier;
    if (this.cwnd < this.ssthresh) this.cwnd = Math.min(this.ssthresh, this.cwnd + scale);
    else this.cwnd += ((this.timing.level < 4 ? 1 : 2) / this.cwnd) * scale;
    this.cwnd = Math.min(this.cwnd, this.timing.maxParallelism);
  }

  drop(sentUs: number, nowUs: number, inFlight: number, wholeGroup: boolean): void {
    if (sentUs <= this.lastDropUs) return;
    this.cwnd = wholeGroup ? Math.max(1, this.cwnd / GROUP_DROP_CWND_DIVISOR) : 1;
    this.ssthresh = Math.max(Math.trunc(inFlight / this.ssthreshDivisor()), 2);
    this.lastDropUs = nowUs;
  }

  private ssthreshDivisor(): number {
    if (this.timing.level <= 3) return 3 / 2;
    return this.timing.level === 4 ? 4 / 3 : 5 / 4;
  }
}

interface InFlight {
  readonly host: HostPace;
  readonly probe: number | null;
  readonly attempt: number;
  readonly sentUs: number;
  readonly replyUs: number;
}

class HostPace {
  times: TimeoutInfo;
  readonly window: CongestionWindow;
  readonly retransmits: Array<{ probe: number; attempt: number }> = [];
  nextProbe = 0;
  active = 0;
  sent = 0;
  lastSentUs = Number.NEGATIVE_INFINITY;
  lastReplyUs = 0;
  lastPingUs = 0;
  sentAtLastPing = 0;
  lastRttUs: number | undefined;
  highestAttempt = 0;
  heldUntilUs: number | null = null;
  answered = false;

  constructor(readonly plan: PacedHost, timing: TimingTemplate) {
    this.times = plan.times;
    this.window = new CongestionWindow(timing);
  }

  isDone(): boolean {
    if (this.answered && this.plan.doneAtFirstReply) return true;
    return this.active === 0 && this.retransmits.length === 0 && this.nextProbe >= this.plan.probes.length;
  }
}

export function pacedScanUs(
  plans: readonly PacedHost[], timing: TimingTemplate, linkLayer = false,
): number {
  return new UltraScanPacing(plans, timing, linkLayer ? LINK_PING_TIME_US : PING_TIME_US).run();
}

class UltraScanPacing {
  private nowUs = 0;
  private inFlight: InFlight[] = [];
  private hosts: HostPace[];
  private readonly group: CongestionWindow;
  private groupTimes: TimeoutInfo;
  private readonly severalProbes: boolean;

  constructor(
    plans: readonly PacedHost[], private readonly timing: TimingTemplate, private readonly pingTimeUs: number,
  ) {
    this.hosts = plans.filter((plan) => plan.probes.length > 0).map((plan) => new HostPace(plan, timing));
    this.group = new CongestionWindow(timing);
    this.groupTimes = unmeasured(timing);
    this.severalProbes = pingTimeUs === LINK_PING_TIME_US || plans.some((plan) => plan.probes.length > 1);
  }

  run(): number {
    while (this.hosts.length > 0) {
      this.sendTimingPings();
      this.sendWhatTheWindowsAllow((host) => this.nextRetransmit(host));
      this.sendWhatTheWindowsAllow((host) => this.nextFresh(host));
      this.nowUs = Math.max(this.nowUs, this.nextEventUs());
      this.settleInFlight();
      this.hosts = this.hosts.filter((host) => !host.isDone());
    }
    return this.nowUs;
  }

  private timeoutOf(host: HostPace): number {
    if (host.times.srtt > 0) return host.times.timeout;
    return this.groupTimes.srtt > 0 ? this.groupTimes.timeout : host.times.timeout;
  }

  private windowOf(host: HostPace): number {
    if (this.answersPings(host) || host.sent < PROBES_BEFORE_GROUP_TIMING) return host.window.cwnd;
    return this.group.updates > 1 ? this.group.cwnd : Math.min(INITIAL_CWND, this.timing.maxParallelism);
  }

  private answersPings(host: HostPace): boolean {
    return host.plan.answersTimingPings || host.lastRttUs !== undefined;
  }

  private maySend(host: HostPace): boolean {
    if (this.hosts.length > 1 && this.group.cwnd < this.inFlight.length + 0.5) return false;
    if (host.heldUntilUs !== null) return host.heldUntilUs <= this.nowUs;
    if (this.nowUs - host.lastSentUs < this.timing.scanDelayUs) return false;
    return this.windowOf(host) >= host.active + 0.5;
  }

  private sendWhatTheWindowsAllow(send: (host: HostPace) => boolean): void {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const host of this.hosts) {
        if (this.maySend(host) && send(host)) progressed = true;
      }
    }
  }

  private nextRetransmit(host: HostPace): boolean {
    const next = host.retransmits[0];
    if (next === undefined) return false;
    if (next.attempt > host.highestAttempt && this.severalProbes) {
      host.highestAttempt = next.attempt;
      host.heldUntilUs = this.nowUs + RATE_LIMIT_DETECTION_US;
      return false;
    }
    host.heldUntilUs = null;
    host.retransmits.shift();
    this.launch(host, next.probe, next.attempt, host.plan.probes[next.probe][next.attempt]);
    return true;
  }

  private nextFresh(host: HostPace): boolean {
    if (host.nextProbe >= host.plan.probes.length) return false;
    const probe = host.nextProbe++;
    this.launch(host, probe, 0, host.plan.probes[probe][0]);
    return true;
  }

  private sendTimingPings(): void {
    for (const host of this.hosts) {
      if (!this.answersPings(host) || host.heldUntilUs !== null) continue;
      if (host.sent < host.sentAtLastPing + PROBES_BETWEEN_PINGS) continue;
      if (this.nowUs - host.lastReplyUs <= this.pingTimeUs) continue;
      if (this.nowUs - host.lastPingUs <= this.pingTimeUs || !this.maySend(host)) continue;
      this.launch(host, null, 0, host.lastRttUs ?? Math.max(1, host.times.srtt));
      host.lastPingUs = this.nowUs;
      host.sentAtLastPing = host.sent;
    }
  }

  private launch(host: HostPace, probe: number | null, attempt: number, rttUs: number | undefined): void {
    this.inFlight.push({
      host, probe, attempt, sentUs: this.nowUs,
      replyUs: rttUs === undefined ? Number.POSITIVE_INFINITY : this.nowUs + rttUs,
    });
    host.active++;
    host.sent++;
    host.lastSentUs = this.nowUs;
  }

  private nextEventUs(): number {
    let next = Number.POSITIVE_INFINITY;
    for (const probe of this.inFlight) {
      next = Math.min(next, probe.replyUs, probe.sentUs + this.timeoutOf(probe.host));
    }
    for (const host of this.hosts) {
      const sendableAt = host.heldUntilUs ?? host.lastSentUs + this.timing.scanDelayUs;
      if (sendableAt > this.nowUs) next = Math.min(next, sendableAt);
    }
    return Number.isFinite(next) ? next : this.nowUs;
  }

  private settleInFlight(): void {
    const still: InFlight[] = [];
    const settled = this.inFlight.filter((probe) => {
      const over = probe.replyUs <= this.nowUs || probe.sentUs + this.timeoutOf(probe.host) <= this.nowUs;
      if (!over) still.push(probe);
      return over;
    });
    this.inFlight = still;
    for (const probe of settled) {
      probe.host.active--;
      if (probe.replyUs <= probe.sentUs + this.timeoutOf(probe.host)) this.answer(probe);
      else this.giveUp(probe);
    }
  }

  private settleWindows(probe: InFlight, replied: boolean): void {
    const isPing = probe.probe === null;
    this.group.settle();
    probe.host.window.settle();
    if (isPing ? !replied : replied && probe.attempt > 0) {
      probe.host.window.drop(probe.sentUs, this.nowUs, probe.host.active, false);
      this.group.drop(probe.sentUs, this.nowUs, this.inFlight.length, true);
    }
    if (!replied) return;
    this.group.acknowledge(isPing ? PING_MAGNIFIER : 1);
    probe.host.window.acknowledge(isPing ? PING_MAGNIFIER : 1);
  }

  private answer(probe: InFlight): void {
    const { host } = probe;
    const rttUs = probe.replyUs - probe.sentUs;
    host.times = adjustTimeouts(host.times, rttUs / 1000, this.timing);
    this.groupTimes = adjustTimeouts(this.groupTimes, rttUs / 1000, this.timing);
    host.lastRttUs = rttUs;
    host.lastReplyUs = this.nowUs;
    host.answered = true;
    this.settleWindows(probe, true);
    if (host.plan.doneAtFirstReply) this.inFlight = this.inFlight.filter((other) => other.host !== host);
  }

  private giveUp(probe: InFlight): void {
    this.settleWindows(probe, false);
    if (probe.probe === null || (probe.host.answered && probe.host.plan.doneAtFirstReply)) return;
    if (probe.attempt + 1 < probe.host.plan.probes[probe.probe].length) {
      probe.host.retransmits.push({ probe: probe.probe, attempt: probe.attempt + 1 });
    }
  }
}

export function pacedConversationsUs(durationsUs: readonly number[], parallelism: number): number {
  const lanes: number[] = new Array<number>(Math.max(1, parallelism)).fill(0);
  for (const duration of durationsUs) {
    lanes.sort((a, b) => a - b);
    lanes[0] += duration;
  }
  return Math.max(...lanes);
}
