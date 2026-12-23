import type { FirewallLogRecord } from '../logging/FirewallLogStore';
import { recordField } from '../logging/FirewallLogStore';
import { nextScheduledTrigger } from './AutomationSchedule';
import type {
  ActionInput, ActionOutcome, AutomationAction, AutomationStitch, AutomationTrigger, DeliveryCounters, RunCounters, StitchStep,
} from './AutomationTypes';

export interface AutomationClock {
  readonly now: () => number;
  readonly localNow: () => number;
  readonly after: (ms: number, run: () => void) => unknown;
  readonly cancel: (timer: unknown) => void;
}

export interface AutomationEngineDeps {
  readonly clock: AutomationClock;
  readonly perform: (action: AutomationAction, input: ActionInput) => Promise<ActionOutcome>;
  readonly announce: (stitch: AutomationStitch) => void;
}

const DEFAULT_MAX_CONCURRENT = 512;
const LOW_MEMORY_MESSAGE = 22011;
const CONFIG_CHANGE_MESSAGES = { from: 44544, to: 44547 } as const;
const MESSAGE_DIGITS = 6;

export function messageIdOf(record: FirewallLogRecord): number {
  return Number(record.id.slice(-MESSAGE_DIGITS));
}

const LOG_EVENTS: Readonly<Record<string, (record: FirewallLogRecord) => boolean>> = Object.freeze({
  'low-memory': record => record.type === 'event' && messageIdOf(record) === LOW_MEMORY_MESSAGE,
  'config-change': record => record.type === 'event'
    && messageIdOf(record) >= CONFIG_CHANGE_MESSAGES.from && messageIdOf(record) <= CONFIG_CHANGE_MESSAGES.to,
  'virus-logs': record => record.type === 'utm' && record.subtype === 'virus',
  'ips-logs': record => record.type === 'utm' && record.subtype === 'ips',
  'anomaly-logs': record => record.type === 'utm' && record.subtype === 'anomaly',
  'ssh-logs': record => record.type === 'utm' && record.subtype === 'ssh',
  'webfilter-violation': record => record.type === 'utm' && record.subtype === 'webfilter' && record.fields.get('action') === 'blocked',
  'traffic-violation': record => record.type === 'traffic' && record.fields.get('action') === 'deny',
});

export class AutomationEngine {
  private readonly triggers = new Map<string, AutomationTrigger>();
  private readonly actions = new Map<string, AutomationAction>();
  private readonly stitches = new Map<string, AutomationStitch>();
  private readonly stitchRuns = new Map<string, RunCounters>();
  private readonly actionRuns = new Map<string, RunCounters>();
  private readonly deliveries = new Map<string, DeliveryCounters>();
  private readonly messageHits = new Map<number, number>();
  private readonly timers = new Map<string, unknown>();
  private readonly running = new Set<string>();
  private maxConcurrent = DEFAULT_MAX_CONCURRENT;
  private dump: Map<number, number> | null = null;

  constructor(private readonly deps: AutomationEngineDeps) {}

  setTrigger(trigger: AutomationTrigger): void { this.triggers.set(trigger.name, trigger); this.rearm(); }

  removeTrigger(name: string): void { this.triggers.delete(name); this.rearm(); }

  setAction(action: AutomationAction): void { this.actions.set(action.name, action); }

  removeAction(name: string): void { this.actions.delete(name); }

  setStitch(stitch: AutomationStitch): void { this.stitches.set(stitch.name, stitch); this.rearm(); }

  removeStitch(name: string): void { this.stitches.delete(name); this.rearm(); }

  setMaxConcurrent(limit: number): void { this.maxConcurrent = limit; }

  stitch(name: string): AutomationStitch | undefined { return this.stitches.get(name); }

  action(name: string): AutomationAction | undefined { return this.actions.get(name); }

  trigger(name: string): AutomationTrigger | undefined { return this.triggers.get(name); }

  activated(): readonly AutomationStitch[] {
    return Object.freeze([...this.stitches.values()].filter(stitch => stitch.enabled));
  }

  runsOf(stitch: string): Readonly<RunCounters> { return counters(this.stitchRuns, stitch); }

  actionRunsOf(stitch: string, action: string): Readonly<RunCounters> { return counters(this.actionRuns, `${stitch}\n${action}`); }

  deliveriesOf(type: string): Readonly<DeliveryCounters> { return this.delivery(type); }

  hitsOfMessage(id: number): number { return this.messageHits.get(id) ?? 0; }

  nextRunOf(stitch: AutomationStitch): number | null {
    const schedule = this.triggers.get(stitch.trigger)?.schedule;
    return schedule === undefined ? null : nextScheduledTrigger(schedule, this.deps.clock.localNow());
  }

  toggleDump(): ReadonlyMap<number, number> | null {
    const dumped = this.dump;
    this.dump = dumped === null ? new Map() : null;
    return dumped;
  }

  private watches(record: FirewallLogRecord): boolean {
    return this.activated().some(stitch => this.triggers.get(stitch.trigger)?.logIds.includes(messageIdOf(record)) === true);
  }

  observe(record: FirewallLogRecord): void {
    if (this.dump !== null && this.watches(record)) this.dump.set(messageIdOf(record), (this.dump.get(messageIdOf(record)) ?? 0) + 1);
    for (const stitch of this.activated()) {
      const trigger = this.triggers.get(stitch.trigger);
      if (trigger === undefined || !admits(trigger, record)) continue;
      if (trigger.eventType === 'event-log') {
        const id = messageIdOf(record);
        this.messageHits.set(id, this.hitsOfMessage(id) + 1);
      }
      this.fire(stitch, record);
    }
  }

  raise(eventType: string): void {
    for (const stitch of this.activated()) {
      const trigger = this.triggers.get(stitch.trigger);
      if (trigger !== undefined && trigger.schedule === undefined && trigger.eventType === eventType) this.fire(stitch);
    }
  }

  test(name: string): boolean {
    const stitch = this.stitches.get(name);
    if (stitch === undefined) return false;
    this.fire(stitch);
    return true;
  }

  private fire(stitch: AutomationStitch, record?: FirewallLogRecord): void {
    const run = counters(this.stitchRuns, stitch.name);
    run.hits += 1;
    run.lastAt = this.deps.clock.now();
    if (this.running.has(stitch.name) || this.running.size >= this.maxConcurrent) return;
    this.running.add(stitch.name);
    this.deps.announce(stitch);
    void this.runChain(stitch, record).finally(() => { this.running.delete(stitch.name); });
    this.fireFollowers(stitch, record);
  }

  private fireFollowers(source: AutomationStitch, record?: FirewallLogRecord): void {
    for (const stitch of this.activated()) {
      const trigger = this.triggers.get(stitch.trigger);
      if (trigger?.eventType === 'stitch' && trigger.stitchName === source.name) this.fire(stitch, record);
    }
  }

  private async runChain(stitch: AutomationStitch, record?: FirewallLogRecord): Promise<void> {
    let results = '';
    for (const step of stitch.steps) {
      if (step.delaySec > 0) await new Promise<void>(resolve => { this.deps.clock.after(step.delaySec * 1000, resolve); });
      const outcome = await this.runStep(stitch, step, { stitch: stitch.name, record, results });
      if (outcome.results !== undefined) results = outcome.results;
      if (!outcome.ok && step.required) return;
    }
  }

  private async runStep(stitch: AutomationStitch, step: StitchStep, input: ActionInput): Promise<ActionOutcome> {
    const action = this.actions.get(step.action);
    if (action === undefined) return { ok: false };
    const run = counters(this.actionRuns, `${stitch.name}\n${action.name}`);
    const now = this.deps.clock.now();
    const delivery = this.delivery(action.type);
    if (run.lastAt !== null && now - run.lastAt < action.minimumIntervalSec * 1000) {
      delivery.dropped += 1;
      return { ok: true };
    }
    run.lastAt = now;
    delivery.total += 1;
    delivery.running += 1;
    const outcome = await this.deps.perform(action, input).catch((): ActionOutcome => ({ ok: false }));
    delivery.running -= 1;
    if (outcome.ok) { delivery.done += 1; run.hits += 1; } else delivery.dropped += 1;
    return outcome;
  }

  private delivery(type: string): DeliveryCounters {
    const held = this.deliveries.get(type) ?? { total: 0, running: 0, done: 0, dropped: 0 };
    this.deliveries.set(type, held);
    return held;
  }

  private rearm(): void {
    for (const timer of this.timers.values()) this.deps.clock.cancel(timer);
    this.timers.clear();
    for (const stitch of this.activated()) this.arm(stitch);
  }

  private arm(stitch: AutomationStitch): void {
    const next = this.nextRunOf(stitch);
    if (next === null) return;
    this.timers.set(stitch.name, this.deps.clock.after(Math.max(1, next - this.deps.clock.localNow()), () => {
      this.timers.delete(stitch.name);
      this.fire(stitch);
      this.arm(stitch);
    }));
  }
}

function counters(table: Map<string, RunCounters>, key: string): RunCounters {
  const held = table.get(key) ?? { hits: 0, lastAt: null };
  table.set(key, held);
  return held;
}

function admits(trigger: AutomationTrigger, record: FirewallLogRecord): boolean {
  if (trigger.schedule !== undefined) return false;
  if (trigger.vdoms.length > 0 && !trigger.vdoms.includes(record.vdom)) return false;
  if (trigger.eventType === 'event-log') {
    return trigger.logIds.includes(messageIdOf(record))
      && trigger.fields.every(field => recordField(record, field.name) === field.value);
  }
  return LOG_EVENTS[trigger.eventType]?.(record) ?? false;
}
