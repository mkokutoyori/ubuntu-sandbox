import { unitName, unitSuffix, type DependencyKind } from '@/network/devices/linux/systemd/DependencyGraph';

const SERVICE_START_COST = 1;

export interface OrderedUnits {
  edges(unit: string, kind: Extract<DependencyKind, 'after' | 'before'>): readonly string[];
}

export interface OrderingResult {
  readonly order: string[];
  readonly cycle: string[] | null;
}

export function predecessorsWithin(units: readonly string[], graph: OrderedUnits): Map<string, Set<string>> {
  const members = new Set(units.map(unitName));
  const predecessors = new Map<string, Set<string>>();
  for (const unit of members) predecessors.set(unit, new Set());

  for (const unit of members) {
    for (const target of graph.edges(unit, 'after')) {
      if (members.has(target)) predecessors.get(unit)!.add(target);
    }
    for (const target of graph.edges(unit, 'before')) {
      if (members.has(target)) predecessors.get(target)!.add(unit);
    }
  }
  return predecessors;
}

export function orderUnits(units: readonly string[], graph: OrderedUnits): OrderingResult {
  const members = new Set(units.map(unitName));
  const predecessors = predecessorsWithin(units, graph);

  const order: string[] = [];
  const placed = new Set<string>();
  const startsAt = new Map<string, number>();
  const startTime = (unit: string): number =>
    Math.max(0, ...[...predecessors.get(unit)!].map((p) => startsAt.get(p)! + (unitSuffix(p) === 'service' ? SERVICE_START_COST : 0)));
  const ready = new Set<string>();
  while (order.length < members.size) {
    for (const unit of members) {
      if (startsAt.has(unit) || ![...predecessors.get(unit)!].every((p) => placed.has(p))) continue;
      startsAt.set(unit, startTime(unit));
      ready.add(unit);
    }
    if (ready.size === 0) {
      return { order, cycle: findCycle(members, predecessors, placed) };
    }
    const next = [...ready].reduce((first, unit) => (startsAt.get(unit)! < startsAt.get(first)! ? unit : first));
    ready.delete(next);
    order.push(next);
    placed.add(next);
  }
  return { order, cycle: null };
}

function findCycle(
  members: Set<string>, predecessors: Map<string, Set<string>>, placed: Set<string>,
): string[] {
  const remaining = [...members].filter((u) => !placed.has(u));
  const inStack = new Set<string>();
  const path: string[] = [];

  const walk = (node: string): string[] | null => {
    inStack.add(node);
    path.push(node);
    for (const pred of predecessors.get(node)!) {
      if (placed.has(pred)) continue;
      if (inStack.has(pred)) {
        return path.slice(path.indexOf(pred));
      }
      const found = walk(pred);
      if (found) return found;
    }
    inStack.delete(node);
    path.pop();
    return null;
  };

  for (const node of remaining) {
    const found = walk(node);
    if (found) return found;
  }
  return remaining.sort();
}
