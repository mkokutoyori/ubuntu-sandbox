import { hasNoCost, hasNoEstimate, PlanNode, type PlanOperation } from './ExecutionPlan';
import { FREE, totalCost, type Cost } from './AccessPath';

export interface AccessedObject {
  readonly owner: string;
  readonly name: string;
  readonly type: 'TABLE' | 'INDEX' | 'INDEX (UNIQUE)' | 'PROCEDURE';
}

export interface PlanStep {
  readonly operation: PlanOperation;
  readonly options?: string;
  readonly object?: AccessedObject;
  readonly rows: number;
  readonly width: number;
  readonly cost: Cost;
  readonly access?: string | null;
  readonly filter?: string | null;
  readonly children?: readonly PlanStep[];
  readonly sortedBy?: readonly string[];
}

export type StatementOperation = Extract<PlanOperation, `${string} STATEMENT`>;

function nodeOf(step: PlanStep, id: number, parent: PlanNode | null, position: number): PlanNode {
  const cost = Math.max(0, Math.round(totalCost(step.cost)));
  return new PlanNode(
    id, parent?.id ?? null, position, parent === null ? 0 : parent.depth + 1, step.operation, step.options ?? '',
    step.object?.owner ?? null, step.object?.name ?? null, step.object?.type ?? null, cost, step.rows, Math.round(step.rows * step.width),
    Math.max(1, Math.round(step.cost.cpu)), Math.min(cost, Math.round(step.cost.io)), step.access ?? null, step.filter ?? null, null,
  );
}

function firstEstimated(steps: readonly PlanNode[]): PlanNode | undefined {
  return steps.find(node => !hasNoEstimate(node) && !hasNoCost(node)) ?? steps.find(node => !hasNoEstimate(node));
}

export function planNodes(statement: StatementOperation, body: PlanStep | null, whole?: Pick<PlanStep, 'rows' | 'width' | 'cost'>, width = 0): PlanNode[] {
  const nodes: PlanNode[] = [nodeOf({ operation: statement, rows: 1, width, cost: { io: 1, cpu: 0 } }, 0, null, 0)];
  const place = (step: PlanStep, parent: PlanNode, position: number): void => {
    const node = nodeOf(step, nodes.length, parent, position);
    nodes.push(node);
    (step.children ?? []).forEach((child, at) => place(child, node, at + 1));
  };
  if (body !== null) place(body, nodes[0], 1);
  const below = nodes.slice(1);
  const estimated = below.find(node => !hasNoEstimate(node));
  const costed = firstEstimated(below);
  if (estimated !== undefined && costed !== undefined) {
    const own = whole === undefined ? null : nodeOf({ operation: statement, ...whole }, 0, null, 0);
    const { cost, ioCost, cpuCost } = own ?? costed;
    const { cardinality, bytes } = own ?? estimated;
    nodes[0] = new PlanNode(0, null, 0, 0, statement, '', null, null, null, cost, cardinality, bytes, cpuCost, ioCost, null, null, null);
  }
  return nodes;
}

export const costOf = (step: PlanStep | null): Cost => step?.cost ?? FREE;
