import { inSequence, whenReady, type Eventual } from '@/events/Eventual';
import { DependencyGraph, fullUnitName, unitName } from '@/network/devices/linux/systemd/DependencyGraph';
import { orderUnits } from '@/network/devices/linux/systemd/UnitOrdering';
import type { Job, JobEngineHooks, JobResult, OperationResult } from '@/network/devices/linux/systemd/JobTypes';

export interface Transaction {
  readonly jobs: readonly Job[];
  readonly conflicts: readonly string[];
  readonly requiredDeps: ReadonlyMap<string, readonly string[]>;
  readonly error?: string;
}

const UNLOADED_KINDS = /\.(mount|automount|swap|device|slice)$/;

const EMPTY_TRANSACTION_MAPS = {
  conflicts: [] as string[],
  requiredDeps: new Map<string, readonly string[]>(),
};

export class SystemdJobEngine {
  constructor(private readonly hooks: JobEngineHooks) {}

  private isMasked(unit: string): boolean { return this.hooks.isMasked?.(unit) === true; }

  buildStartTransaction(unit: string): Transaction {
    const graph = this.hooks.graph();
    const closure = [...graph.activationClosure(unit)].filter((u) => this.hooks.exists(u) && !this.isMasked(u));
    for (const u of closure) {
      const missing = [...graph.edges(u, 'requires'), ...graph.edges(u, 'bindsTo')]
        .find((dep) => !UNLOADED_KINDS.test(dep) && (!this.hooks.exists(dep) || this.isMasked(dep)));
      if (missing) {
        return {
          jobs: [], ...EMPTY_TRANSACTION_MAPS,
          error: `Unit ${fullUnitName(missing)} ${this.isMasked(missing) ? 'is masked' : 'not found'}.`,
        };
      }
    }
    const { order, cycle } = orderUnits([...closure].sort(), graph);
    if (cycle) {
      return {
        jobs: [], ...EMPTY_TRANSACTION_MAPS,
        error: `ordering cycle detected: ${cycle.join(' → ')}`,
      };
    }

    const inClosure = new Set(closure);
    const requiredDeps = new Map<string, readonly string[]>();
    for (const u of order) {
      const deps = [...graph.edges(u, 'requires'), ...graph.edges(u, 'bindsTo')]
        .filter((d) => inClosure.has(d));
      requiredDeps.set(u, deps);
    }

    const jobs: Job[] = order.map((u) => ({ unit: u, type: 'start', required: true }));
    return { jobs, conflicts: this.collectConflicts(closure, graph), requiredDeps };
  }

  start(unit: string): Eventual<OperationResult> {
    return this.executeStart(this.buildStartTransaction(unit), unit);
  }

  isolate(unit: string): Eventual<OperationResult> {
    const transaction = this.buildStartTransaction(unit);
    if (transaction.error) return { ok: false, error: transaction.error };
    const graph = this.hooks.graph();
    const keep = new Set(transaction.jobs.map((j) => j.unit));
    const outside = graph.allUnits().filter((u) => !keep.has(u) && this.hooks.isActive(u));
    return whenReady(this.deactivateAll(this.stopOrder(outside, graph)), () => this.executeStart(transaction, unit));
  }

  private deactivateAll(units: readonly string[]): Eventual<boolean> {
    return inSequence(units, (unit) => whenReady(this.hooks.isActive(unit) ? this.hooks.deactivate(unit) : { ok: true }, () => true));
  }

  private executeStart(transaction: Transaction, unit: string): Eventual<OperationResult> {
    if (transaction.error) return { ok: false, error: transaction.error };
    return whenReady(this.run(transaction), (results) => this.verdictFor(unit, results));
  }

  private verdictFor(unit: string, results: readonly JobResult[]): OperationResult {
    const target = unitName(unit);
    const targetResult = results.find((r) => r.unit === target);
    if (targetResult && targetResult.outcome !== 'done' && targetResult.outcome !== 'skipped') {
      return {
        ok: false,
        error: targetResult.error ?? `failed to start ${target}`,
        verbatim: targetResult.verbatim,
      };
    }
    return { ok: true };
  }

  buildStopTransaction(unit: string): Transaction {
    const graph = this.hooks.graph();
    const target = unitName(unit);
    const affected = new Set<string>([target]);
    const stack = [target];
    while (stack.length > 0) {
      const current = stack.pop()!;
      for (const dependent of graph.activeDependents(current)) {
        if (!affected.has(dependent)) {
          affected.add(dependent);
          stack.push(dependent);
        }
      }
    }
    const active = [...affected].filter((u) => this.hooks.exists(u) && this.hooks.isActive(u));
    const jobs: Job[] = this.stopOrder(active, graph).map((u) => ({ unit: u, type: 'stop', required: true }));
    return { jobs, ...EMPTY_TRANSACTION_MAPS };
  }

  private stopOrder(units: readonly string[], graph: DependencyGraph): string[] {
    const members = new Set(units);
    const predecessors = new Map<string, Set<string>>();
    for (const u of members) predecessors.set(u, new Set());

    const dependsOn = (u: string): string[] => [
      ...graph.edges(u, 'requires'), ...graph.edges(u, 'bindsTo'),
      ...graph.edges(u, 'partOf'), ...graph.edges(u, 'after'),
    ];
    for (const u of members) {
      for (const dep of dependsOn(u)) {
        if (members.has(dep)) predecessors.get(dep)!.add(u);
      }
      for (const target of graph.edges(u, 'before')) {
        if (members.has(target)) predecessors.get(u)!.add(target);
      }
    }

    const order: string[] = [];
    const placed = new Set<string>();
    while (order.length < members.size) {
      const ready = [...members]
        .filter((u) => !placed.has(u) && [...predecessors.get(u)!].every((p) => placed.has(p)))
        .sort();
      if (ready.length === 0) {
        for (const u of [...members].filter((x) => !placed.has(x)).sort()) order.push(u);
        break;
      }
      order.push(ready[0]);
      placed.add(ready[0]);
    }
    return order;
  }

  stop(unit: string): Eventual<OperationResult> {
    return whenReady(this.run(this.buildStopTransaction(unit)), () => ({ ok: true }));
  }

  run(transaction: Transaction): Eventual<JobResult[]> {
    const results = new Map<string, JobResult>();
    const runJob = (job: Job): Eventual<JobResult> => {
      if (job.type === 'stop') return whenReady(this.deactivateAll([job.unit]), () => ({ unit: job.unit, outcome: 'done' as const }));
      const failedDep = (transaction.requiredDeps.get(job.unit) ?? [])
        .find((d) => results.get(d)?.outcome === 'failed' || results.get(d)?.outcome === 'dependency-failed');
      if (failedDep) return { unit: job.unit, outcome: 'dependency-failed', error: `required dependency ${failedDep} failed` };
      if (this.hooks.isActive(job.unit)) return { unit: job.unit, outcome: 'skipped' };
      return whenReady(this.hooks.activate(job.unit), (outcome): JobResult => (outcome.ok
        ? { unit: job.unit, outcome: 'done' }
        : { unit: job.unit, outcome: 'failed', error: outcome.error, verbatim: outcome.verbatim }));
    };
    return whenReady(this.deactivateAll(transaction.conflicts), () => whenReady(
      inSequence(transaction.jobs, (job) => whenReady(runJob(job), (result) => { results.set(job.unit, result); return true; })),
      () => [...results.values()],
    ));
  }

  private collectConflicts(closure: readonly string[], graph: DependencyGraph): string[] {
    const inClosure = new Set(closure);
    const conflicts = new Set<string>();
    for (const u of closure) {
      for (const target of graph.edges(u, 'conflicts')) {
        if (!inClosure.has(target)) conflicts.add(target);
      }
    }
    for (const other of graph.allUnits()) {
      if (inClosure.has(other)) continue;
      for (const u of graph.edges(other, 'conflicts')) {
        if (inClosure.has(u)) conflicts.add(other);
      }
    }
    return [...conflicts].sort();
  }
}
