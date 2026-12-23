import type { SecurityRule } from '../../../model/SecurityRule';
import type { ZoneTable } from '../../../model/ZoneTable';

export const IPROPE_POLICY_GROUP = '00100004';

export function isPolicyGroup(group: string): boolean {
  return group.replace(/^0+/, '') === IPROPE_POLICY_GROUP.replace(/^0+/, '');
}

const LOCAL_IN_DENY_GROUP = '00100000';

export function renderImplicitGroup(group: string): string {
  if (group.replace(/^0+/, '') !== LOCAL_IN_DENY_GROUP.replace(/^0+/, '')) return '';
  return [
    'policy index=4294967295 uuid_idx=0 action=drop', 'flag (0):', 'schedule()', 'cos_fwd=0  cos_rev=0',
    `group=${LOCAL_IN_DENY_GROUP} av=00000000 au=00000000 split=00000000`,
    'host=0 chk_client_info=0x0 app_list=0 ips_view=0', 'misc=0', 'zone(1): -1 -> zone(1): -1',
    'source(1): 0.0.0.0-0.0.0.0, uuid_idx=0,', 'dest(1): 0.0.0.0-0.0.0.0, uuid_idx=0,', 'service(0):',
  ].join('\n');
}

export interface IpropeDeps {
  readonly zones: ZoneTable;
  readonly vdom: number;
}

export function renderIpropeList(
  rules: readonly SecurityRule[], deps: IpropeDeps,
): string {
  const lines: string[] = [`policy group: ${IPROPE_POLICY_GROUP}`];
  for (const rule of rules) lines.push(...renderRule(rule, deps));
  return lines.join('\n');
}

export function renderIpropeShow(
  group: string, index: string, rules: readonly SecurityRule[], deps: IpropeDeps,
): string | null {
  if (!isPolicyGroup(group)) return null;

  const rule = rules.find(candidate => candidate.id === index);
  if (!rule) return null;
  return [`policy group: ${group}`, ...renderRule(rule, deps)].join('\n');
}

function renderRule(rule: SecurityRule, deps: IpropeDeps): string[] {
  return [
    `policy index=${rule.seq} policy id=${rule.id} action=${rule.action}`,
    `flag (0): ${rule.enabled ? 'enabled' : 'disabled'}`
    + `${rule.natEnabled ? ' nat' : ''}${rule.natPool ? ' ippool' : ''}`,
    `schedule(${rule.schedule ?? 'always'}) group=${IPROPE_POLICY_GROUP}`,
    `zone(${rule.from.length}): ${describeSide(rule.from, deps)}`
    + ` -> zone(${rule.to.length}): ${describeSide(rule.to, deps)}`,
    `source(${rule.source.length}): ${rule.source.join(', ')}`,
    `dest(${rule.destination.length}): ${rule.destination.join(', ')}`,
    `service(${rule.service.length}): ${rule.service.join(', ')}`,
    `hit count:${rule.hitCount}`,
    `first hit:${rule.createdAt} last hit:${rule.lastHitAt ?? 0}`,
  ];
}

function describeSide(names: readonly string[], deps: IpropeDeps): string {
  return names.map(name => {
    const zone = deps.zones.getZone(name);
    return zone ? `${name}(zone)` : name;
  }).join(', ');
}
