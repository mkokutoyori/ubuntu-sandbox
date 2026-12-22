import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { INTERNAL_PLAN, type ResourceCatalog } from '../resource/ResourceManager';

const COLUMNS: readonly ColumnSpec[] = [
  ['ID', 'num'], ['NAME', 'str', 32], ['IS_TOP_PLAN', 'str', 5], ['CPU_MANAGED', 'str', 3], ['INSTANCE_CAGING', 'str', 3],
  ['PARALLEL_SERVERS_ACTIVE', 'num'], ['PARALLEL_SERVERS_TOTAL', 'num'], ['PARALLEL_EXECUTION_MANAGED', 'str', 32],
];

function planTree(catalog: ResourceCatalog, plan: string, seen: Set<string> = new Set()): string[] {
  if (seen.has(plan)) return [];
  seen.add(plan);
  return [plan, ...catalog.directivesOf(plan).filter(directive => directive.type === 'PLAN').flatMap(directive => planTree(catalog, directive.groupOrSubplan, seen))];
}

registerView({
  name: 'V$RSRC_PLAN',
  comment: 'Active Resource Manager plans',
  query({ instance }) {
    const rm = instance.resourceManager;
    const top = rm.topPlan;
    const managed = top !== INTERNAL_PLAN;
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, planTree(rm.catalog, top).map(name => ({
      ID: rm.catalog.plans.get(name)?.id ?? null, NAME: name, IS_TOP_PLAN: name === top ? 'TRUE' : 'FALSE',
      CPU_MANAGED: managed ? 'ON' : 'OFF', INSTANCE_CAGING: 'OFF', PARALLEL_SERVERS_ACTIVE: 0,
      PARALLEL_SERVERS_TOTAL: Number(instance.getParameter('parallel_max_servers') ?? 0),
      PARALLEL_EXECUTION_MANAGED: managed ? 'FULL' : 'FIFO',
    }))));
  },
});
