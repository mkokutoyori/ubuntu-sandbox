import { getDefaultScheduler, type TimerHandle } from '@/events/Scheduler';
import type { BrokerRequest, ObservedConfiguration, ObservedMember } from './BrokerRequest';

export const OBSERVER_PING_INTERVAL_MS = 3000;

const WATCHER = 'W000';
const FAILOVER_WORKER = 'S002';

export type BrokerAnswer = { readonly reached: true; readonly lines: string[] } | { readonly reached: false; readonly error: string };

export interface ObserverPorts {
  ask(identifier: string, request: BrokerRequest): BrokerAnswer;
  wallTime(): string;
}

type LineSink = (line: string) => void;

interface RunningObserver {
  timer: TimerHandle | null;
  readonly sinks: Set<LineSink>;
  readonly whenStopped: Set<() => void>;
}

const running = new Map<string, RunningObserver>();

const keyOf = (deviceId: string, name: string): string => `${deviceId}|${name.toLowerCase()}`;

export function stopObserver(deviceId: string, name: string): void {
  const observer = running.get(keyOf(deviceId, name));
  if (observer === undefined) return;
  running.delete(keyOf(deviceId, name));
  if (observer.timer !== null) getDefaultScheduler().clear(observer.timer);
  observer.whenStopped.forEach((notify) => notify());
}

export function followObserver(deviceId: string, name: string, sink: LineSink, stopped: () => void): void {
  const observer = running.get(keyOf(deviceId, name));
  if (observer === undefined) { stopped(); return; }
  observer.sinks.add(sink);
  observer.whenStopped.add(stopped);
}

function observedIn(answer: BrokerAnswer): ObservedConfiguration | null {
  if (answer.reached === false) return null;
  try { return JSON.parse(answer.lines.join('\n')) as ObservedConfiguration; } catch { return null; }
}

const plural = (count: number): string => `${count} second${count === 1 ? '' : 's'}`;

class FailoverObserver {
  private unreachableMs = 0;
  private connected = false;
  private lastTargetPing = getDefaultScheduler().now();
  private lastTargetLag = 0;
  private readonly reinstating = new Set<string>();
  private readonly awaited = new Set<string>();

  constructor(private readonly name: string, private view: ObservedConfiguration, private readonly ports: ObserverPorts, private readonly print: LineSink, private readonly retire: () => void) {}

  begin(): void {
    const target = this.target();
    if (target !== null) this.log(`FSFO target standby is ${target.label}`);
    this.print(`Observer '${this.name}' started`);
    this.log('Observer trace level is set to USER');
    this.log('Try to connect to the primary.');
    this.watch();
  }

  watch(): void {
    const { primaryIdentifier } = this.view;
    const reply = this.ports.ask(primaryIdentifier, { kind: 'ping', observer: this.name, targetAtMs: this.lastTargetPing });
    if (reply.reached === true && reply.lines[0] === 'unknown') { this.finish(); return; }
    if (reply.reached === true && reply.lines[0] === 'registered') { this.primaryAnswered(); return; }
    this.primaryLost(reply.reached === false ? reply.error : null);
  }

  private log(text: string, worker = WATCHER): void {
    this.print(`[${worker} ${this.ports.wallTime()}] ${text}`);
  }

  private target(): ObservedMember | null {
    const { failover, members } = this.view;
    return failover.enabled ? members.find(({ name }) => name === failover.target) ?? null : null;
  }

  private finish(): void {
    this.print(this.ports.wallTime());
    this.print(`Observer '${this.name}' stopped`);
    this.retire();
  }

  private primaryAnswered(): void {
    this.unreachableMs = 0;
    this.view = observedIn(this.ports.ask(this.view.primaryIdentifier, { kind: 'observed' })) ?? this.view;
    const { primaryIdentifier, members, failover } = this.view;
    const target = members.find(({ name }) => name === failover.target) ?? members[0];
    if (!this.connected) this.announceConnection(target);
    if (target === undefined) return;
    if (this.ports.ask(target.identifier, { kind: 'observed' }).reached) this.lastTargetPing = getDefaultScheduler().now();
    const lag = this.ports.ask(primaryIdentifier, { kind: 'lag', member: target.name });
    this.lastTargetLag = lag.reached === true ? Number(lag.lines[0]) || 0 : this.lastTargetLag;
    if (this.view.autoReinstate) members.forEach((member) => this.reinstateWhenBack(member));
  }

  private announceConnection(target: ObservedMember | undefined): void {
    this.connected = true;
    this.log(`Try to connect to the primary ${this.view.primaryIdentifier}.`);
    if (target !== undefined && this.view.failover.enabled && !target.needsReinstate) this.log(`The standby ${target.label} is ready to be a FSFO target`);
    this.log('Connection to the primary restored!');
    this.log(`Disconnecting from database ${this.view.primaryIdentifier}.`);
  }

  private unableToConnect(identifier: string, error: string): void {
    this.print(error);
    this.print('');
    this.print(`Unable to connect to database using ${identifier}`);
  }

  private reinstateWhenBack(member: ObservedMember): void {
    if (!member.needsReinstate) { this.reinstating.delete(member.name); this.awaited.delete(member.name); return; }
    if (!this.awaited.has(member.name)) this.log(`The standby ${member.label} needs to be reinstated`);
    const reply = this.ports.ask(member.identifier, { kind: 'facts' });
    if (reply.reached === false) {
      this.reinstating.delete(member.name);
      if (!this.awaited.has(member.name)) { this.log(`Try to connect to the new standby ${member.label}.`); this.unableToConnect(member.identifier, reply.error); }
      this.awaited.add(member.name);
      return;
    }
    if (this.reinstating.has(member.name)) return;
    this.reinstating.add(member.name);
    this.log(`Try to connect to the new standby ${member.label}.`);
    this.log('Connection to the new standby restored!');
    this.log('Issuing REINSTATE command.');
    this.print('');
    this.print(this.ports.wallTime());
    this.print(`Initiating reinstatement for database "${member.label}"...`);
    const done = this.ports.ask(this.view.primaryIdentifier, { kind: 'command', typed: `REINSTATE DATABASE '${member.label}'`, link: { byOperatingSystem: false, role: 'SYSDBA' } });
    const lines = done.reached === true ? done.lines : [done.error];
    lines.forEach((line) => this.print(line));
    this.print(this.ports.wallTime());
    if (lines.some((line) => /succeeded$/.test(line))) this.log(`Successfully reinstated database ${member.label}.`);
  }

  private primaryLost(error: string | null): void {
    const { failover, primaryIdentifier } = this.view;
    this.connected = false;
    this.log('Primary database cannot be reached.');
    const raised = error === null;
    const remaining = failover.threshold - this.unreachableMs / 1000;
    this.unreachableMs += OBSERVER_PING_INTERVAL_MS;
    if (failover.enabled && !raised && remaining > 0) this.log(`Fast-Start Failover threshold has not exceeded. Retry for the next ${plural(remaining)}`);
    this.log('Try to connect to the primary.');
    if (error !== null) this.unableToConnect(primaryIdentifier, error);
    if (failover.enabled && (raised || this.unreachableMs >= failover.threshold * 1000)) this.takeOver(raised);
  }

  private takeOver(raised: boolean): void {
    const target = this.target();
    if (target === null || target.needsReinstate) return;
    if (!raised) this.log('Fast-Start Failover threshold has expired.');
    this.log('Try to connect to the standby.');
    if (!this.ports.ask(target.identifier, { kind: 'facts' }).reached) return;
    this.log('Making a last connection attempt to primary database before proceeding with Fast-Start Failover.');
    this.log('Check if the standby is ready for failover.');
    if (this.view.losesData && this.lastTargetLag > this.view.failover.lagLimit) return;
    this.log('Fast-Start Failover started...', FAILOVER_WORKER);
    this.print('');
    this.print(this.ports.wallTime());
    this.print(`Initiating Fast-Start Failover to database "${target.label}"...`);
    this.log('Initiating Fast-start Failover.', FAILOVER_WORKER);
    const answer = this.ports.ask(target.identifier, { kind: 'take-over', member: target.name });
    const lines = answer.reached === true ? answer.lines : [answer.error];
    lines.forEach((line) => this.print(line));
    this.print(this.ports.wallTime());
    this.log('Fast-Start Failover finished...', FAILOVER_WORKER);
    const next = observedIn(this.ports.ask(target.identifier, { kind: 'observed' }));
    if (next === null || next.primary === this.view.primary) return;
    this.view = next;
    this.unreachableMs = 0;
    this.log('Failover succeeded. Restart pinging.');
    this.log(`Primary database has changed to ${target.label}.`);
    this.log('Try to connect to the primary.');
  }
}

export function startObserver(deviceId: string, name: string, view: ObservedConfiguration, ports: ObserverPorts): string[] {
  stopObserver(deviceId, name);
  const opening: string[] = [];
  const record: RunningObserver = { timer: null, sinks: new Set([(line) => opening.push(line)]), whenStopped: new Set() };
  running.set(keyOf(deviceId, name), record);
  const observer = new FailoverObserver(name, view, ports, (line) => record.sinks.forEach((sink) => sink(line)), () => stopObserver(deviceId, name));
  observer.begin();
  record.sinks.clear();
  if (running.get(keyOf(deviceId, name)) === record) record.timer = getDefaultScheduler().setInterval(() => observer.watch(), OBSERVER_PING_INTERVAL_MS);
  return opening;
}
