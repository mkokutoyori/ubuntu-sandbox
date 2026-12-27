import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { SEEDED_CONSUMER_GROUPS, SEEDED_DIRECTIVES, SEEDED_MAPPINGS, SEEDED_PLANS } from './seededResourceCatalog';

export type PlanMethod = 'EMPHASIS' | 'RATIO';
export type GroupMethod = 'ROUND-ROBIN' | 'RUN-TO-COMPLETION';

const PLAN_METHODS: readonly string[] = ['EMPHASIS', 'RATIO'];
const GROUP_METHODS: readonly string[] = ['ROUND-ROBIN', 'RUN-TO-COMPLETION'];
const CONSUMER_GROUP_CATEGORIES: readonly string[] = ['ADMINISTRATIVE', 'BATCH', 'INTERACTIVE', 'MAINTENANCE', 'OTHER'];
const MANAGEMENT_LEVELS = 8;

export const OTHER_GROUPS = 'OTHER_GROUPS';
export const DEFAULT_CONSUMER_GROUP = 'DEFAULT_CONSUMER_GROUP';
export const INTERNAL_PLAN = 'INTERNAL_PLAN';
const QUIESCE_PLAN = 'INTERNAL_QUIESCE';
export const SYS_GROUP = 'SYS_GROUP';

export interface ConsumerGroup {
  readonly id: number;
  readonly name: string;
  readonly method: GroupMethod;
  readonly category: string;
  readonly mandatory: boolean;
  readonly comment: string;
}

export interface ResourcePlan {
  readonly id: number;
  readonly name: string;
  readonly method: PlanMethod;
  readonly subPlan: boolean;
  readonly mandatory: boolean;
  readonly comment: string;
}

export interface PlanDirectiveLimits {
  readonly activeSessPool: number | null;
  readonly queueing: number | null;
  readonly switchGroup: string | null;
  readonly switchTime: number | null;
  readonly switchForCall: boolean;
  readonly maxEstExecTime: number | null;
  readonly maxIdleTime: number | null;
}

export interface PlanDirective extends PlanDirectiveLimits {
  readonly plan: string;
  readonly groupOrSubplan: string;
  readonly type: 'CONSUMER_GROUP' | 'PLAN';
  readonly mgmt: readonly number[];
  readonly mandatory: boolean;
  readonly comment: string;
  readonly unenforced: Readonly<Record<string, number | string>>;
}

export const MAPPING_ATTRIBUTES = [
  'ORACLE_USER', 'ORACLE_FUNCTION', 'SERVICE_NAME', 'CLIENT_OS_USER', 'CLIENT_PROGRAM', 'CLIENT_MACHINE',
  'CLIENT_ID', 'MODULE_NAME', 'MODULE_NAME_ACTION', 'SERVICE_MODULE', 'SERVICE_MODULE_ACTION', 'PERFORMANCE_CLASS',
] as const;
export type MappingAttribute = typeof MAPPING_ATTRIBUTES[number];

export interface GroupMapping {
  readonly attribute: MappingAttribute;
  readonly value: string;
  readonly consumerGroup: string;
}

export const MAPPING_PRIORITY_ATTRIBUTES = [
  'EXPLICIT', 'ORACLE_USER', 'SERVICE_NAME', 'CLIENT_OS_USER', 'CLIENT_PROGRAM', 'CLIENT_MACHINE',
  'MODULE_NAME', 'MODULE_NAME_ACTION', 'SERVICE_MODULE', 'SERVICE_MODULE_ACTION', 'CLIENT_ID',
] as const;
export type MappingPriorityAttribute = typeof MAPPING_PRIORITY_ATTRIBUTES[number];

const DEFAULT_MAPPING_PRIORITIES: ReadonlyArray<readonly [MappingPriorityAttribute, number]> = [
  ['EXPLICIT', 1], ['SERVICE_MODULE_ACTION', 2], ['SERVICE_MODULE', 3], ['MODULE_NAME_ACTION', 4], ['MODULE_NAME', 5],
  ['SERVICE_NAME', 6], ['ORACLE_USER', 7], ['CLIENT_PROGRAM', 8], ['CLIENT_OS_USER', 9], ['CLIENT_MACHINE', 10], ['CLIENT_ID', 11],
];

export interface SessionMappingIdentity {
  readonly username: string;
  readonly service: string;
  readonly osUser: string;
  readonly program: string;
  readonly machine: string;
  readonly module: string | null;
  readonly action: string | null;
  readonly clientIdentifier: string | null;
}

export interface SessionGroupResolution {
  readonly consumerGroup: string;
  readonly mappingAttribute: MappingAttribute | 'EXPLICIT' | null;
  readonly mappedConsumerGroup: string | null;
}

export interface SwitchGrant {
  readonly grantee: string;
  readonly group: string;
  readonly grantOption: boolean;
  readonly grantor: string;
}

const SEEDED_SWITCH_GRANTS: readonly SwitchGrant[] = [
  { grantee: 'PUBLIC', group: DEFAULT_CONSUMER_GROUP, grantOption: true, grantor: 'SYS' },
  { grantee: 'PUBLIC', group: 'LOW_GROUP', grantOption: false, grantor: 'SYS' },
  { grantee: 'SYSTEM', group: 'SYS_GROUP', grantOption: false, grantor: 'SYS' },
];

export type ResourceManagerCheck =
  | 'missing-user' | 'missing-session' | 'switch-privilege' | 'several-tops' | 'mandatory-directive' | 'other-groups-target'
  | 'pending' | 'exists' | 'missing-plan' | 'missing-group' | 'missing-object' | 'missing-directive' | 'mandatory'
  | 'referenced' | 'method' | 'category' | 'attribute' | 'explicit-priority' | 'duplicate-priority' | 'other-groups' | 'validation';

export class ResourceManagerRefusal extends Error {
  constructor(readonly check: ResourceManagerCheck, readonly lines: readonly string[]) {
    super(lines.join('\n'));
  }
}

function refuse(check: ResourceManagerCheck, ...lines: string[]): never {
  throw new ResourceManagerRefusal(check, lines);
}

export class ResourceCatalog {
  constructor(
    readonly groups: Map<string, ConsumerGroup>,
    readonly plans: Map<string, ResourcePlan>,
    readonly directives: PlanDirective[],
    readonly mappings: GroupMapping[],
    readonly priorities: Map<MappingPriorityAttribute, number>,
  ) {}

  static seeded(): ResourceCatalog {
    return new ResourceCatalog(
      new Map(SEEDED_CONSUMER_GROUPS.map(group => [group.name, group])),
      new Map(SEEDED_PLANS.map(plan => [plan.name, plan])),
      [...SEEDED_DIRECTIVES],
      [...SEEDED_MAPPINGS],
      new Map(DEFAULT_MAPPING_PRIORITIES),
    );
  }

  copy(): ResourceCatalog {
    return new ResourceCatalog(new Map(this.groups), new Map(this.plans), [...this.directives], [...this.mappings], new Map(this.priorities));
  }

  directivesOf(plan: string): PlanDirective[] {
    return this.directives.filter(directive => directive.plan === plan);
  }

  membersOf(plan: string, visited: Set<string> = new Set()): string[] {
    if (visited.has(plan)) return [];
    visited.add(plan);
    return this.directivesOf(plan).flatMap(({ type, groupOrSubplan }) =>
      type === 'PLAN' ? [groupOrSubplan, ...this.membersOf(groupOrSubplan, visited)] : [groupOrSubplan]);
  }

  prioritiesInOrder(): Array<[MappingPriorityAttribute, number]> {
    return [...this.priorities.entries()].sort((a, b) => a[1] - b[1]);
  }

  planTreeHolds(top: string, plan: string, visited: Set<string> = new Set()): boolean {
    if (top === plan) return true;
    if (visited.has(top)) return false;
    visited.add(top);
    return this.directivesOf(top).some(directive => directive.type === 'PLAN' && this.planTreeHolds(directive.groupOrSubplan, plan, visited));
  }

  planTreeIncludes(plan: string, group: string, visited: Set<string> = new Set()): boolean {
    if (visited.has(plan)) return false;
    visited.add(plan);
    return this.directivesOf(plan).some(directive => directive.type === 'PLAN'
      ? this.planTreeIncludes(directive.groupOrSubplan, group, visited)
      : directive.groupOrSubplan === group);
  }
}

export interface CatalogVersion {
  readonly catalog: ResourceCatalog;
  readonly status: 'PENDING' | null;
}

export interface PlanDirectiveChange extends Partial<PlanDirectiveLimits> {
  readonly comment?: string;
  readonly mgmt: ReadonlyArray<number | null>;
  readonly unenforced: Readonly<Record<string, number | string | null>>;
}

export interface NewPlanDirective extends Partial<PlanDirectiveLimits> {
  readonly plan: string;
  readonly groupOrSubplan: string;
  readonly comment: string;
  readonly mgmt: ReadonlyArray<number | null>;
  readonly unenforced: Readonly<Record<string, number | string>>;
}

export function topPlanOf(parameterValue: string): string {
  const name = parameterValue.trim().replace(/^'|'$/g, '').replace(/^FORCE:/i, '').replace(/^SCHEDULER\[[^\]]*\]:/i, '');
  return name === '' ? INTERNAL_PLAN : name.toUpperCase();
}

function mappingKey(attribute: MappingAttribute, session: SessionMappingIdentity): string | null {
  const joined = (...parts: Array<string | null>): string | null => parts.some(part => part === null || part === '') ? null : parts.join('.');
  switch (attribute) {
    case 'ORACLE_USER': return session.username;
    case 'SERVICE_NAME': return session.service;
    case 'CLIENT_OS_USER': return session.osUser;
    case 'CLIENT_PROGRAM': return session.program;
    case 'CLIENT_MACHINE': return session.machine;
    case 'CLIENT_ID': return session.clientIdentifier;
    case 'MODULE_NAME': return session.module;
    case 'MODULE_NAME_ACTION': return joined(session.module, session.action);
    case 'SERVICE_MODULE': return joined(session.service, session.module);
    case 'SERVICE_MODULE_ACTION': return joined(session.service, session.module, session.action);
    case 'ORACLE_FUNCTION':
    case 'PERFORMANCE_CLASS':
      return null;
  }
}

export type ResourceContents = Pick<ResourceCatalog, 'groups' | 'plans' | 'directives' | 'mappings' | 'priorities'>
  & { readonly switchGrants?: readonly SwitchGrant[] };

export class ResourceManager {
  private current = ResourceCatalog.seeded();
  private pending: ResourceCatalog | null = null;
  private switchGrants: readonly SwitchGrant[] = SEEDED_SWITCH_GRANTS;
  private nextObjectId = Math.max(...SEEDED_CONSUMER_GROUPS.map(group => group.id), ...SEEDED_PLANS.map(plan => plan.id)) + 1;
  private readPlanParameter: () => string = () => '';
  private readonly submitted: Array<() => void> = [];
  private readonly requests = new Map<string, number>();
  private readonly idleKills = new Map<string, number>();

  bindPlanParameter(read: () => string): void {
    this.readPlanParameter = read;
  }

  onSubmitted(listener: () => void): void {
    this.submitted.push(listener);
  }

  get topPlan(): string {
    return topPlanOf(this.readPlanParameter());
  }

  versions(): CatalogVersion[] {
    return this.pending === null
      ? [{ catalog: this.current, status: null }]
      : [{ catalog: this.current, status: null }, { catalog: this.pending, status: 'PENDING' }];
  }

  get catalog(): ResourceCatalog {
    return this.current;
  }

  planParameterRefusal(value: string, intoSpfile: boolean): string | null {
    const invalid = (reason: string): string => `${ORACLE_ERRORS.ORA_02097}\n${reason}`;
    if (/^'?SCHEDULER\[/i.test(value.trim())) return invalid(ORACLE_ERRORS.ORA_07452);
    const plan = topPlanOf(value);
    if (plan === INTERNAL_PLAN) return null;
    if (plan === QUIESCE_PLAN) return invalid(ORACLE_ERRORS.ORA_56707);
    const known = this.current.plans.get(plan);
    if (known === undefined) return intoSpfile ? `${ORACLE_ERRORS.ORA_32017}\n${ORACLE_ERRORS.ORA_07452}` : invalid(ORACLE_ERRORS.ORA_07452);
    return known.subPlan ? invalid(ORACLE_ERRORS.ORA_56706) : null;
  }

  get changesPending(): boolean {
    return this.pending !== null;
  }

  createPendingArea(): void {
    this.pending = this.current.copy();
  }

  clearPendingArea(): void {
    this.pending = null;
  }

  validatePendingArea(): void {
    this.validate(this.requirePending());
  }

  submitPendingArea(): void {
    const pending = this.requirePending();
    this.dropMappingsOfDeletedGroups(pending);
    this.validate(pending);
    for (const [name, group] of pending.groups) {
      if (group.id === 0) pending.groups.set(name, { ...group, id: this.nextObjectId++ });
    }
    for (const [name, plan] of pending.plans) {
      if (plan.id === 0) pending.plans.set(name, { ...plan, id: this.nextObjectId++ });
    }
    this.current = pending;
    this.pending = null;
    this.switchGrants = this.switchGrants.filter(({ group }) => pending.groups.has(group));
    for (const listener of this.submitted) listener();
  }

  createConsumerGroup(name: string, comment: string, method: string, category: string): void {
    const pending = this.requirePending();
    const upper = name.toUpperCase();
    if (pending.groups.has(upper) || pending.plans.has(upper)) refuse('exists', oracleError(ORACLE_ERRORS.ORA_29357, upper));
    const chosen = method.toUpperCase();
    if (!GROUP_METHODS.includes(chosen)) refuse('method', oracleError(ORACLE_ERRORS.ORA_29369, method, upper));
    const chosenCategory = category.toUpperCase();
    if (!CONSUMER_GROUP_CATEGORIES.includes(chosenCategory)) refuse('category', oracleError(ORACLE_ERRORS.ORA_56716, category));
    pending.groups.set(upper, { id: 0, name: upper, method: chosen as GroupMethod, category: chosenCategory, mandatory: false, comment });
  }

  updateConsumerGroup(name: string, change: { comment: string | null; method: string | null; category: string | null }): void {
    const pending = this.requirePending();
    const upper = name.toUpperCase();
    const group = pending.groups.get(upper);
    if (group === undefined) refuse('missing-group', oracleError(ORACLE_ERRORS.ORA_29368, upper));
    if (group.mandatory) refuse('mandatory', oracleError(ORACLE_ERRORS.ORA_29386, upper));
    const method = change.method?.toUpperCase() ?? group.method;
    if (!GROUP_METHODS.includes(method)) refuse('method', oracleError(ORACLE_ERRORS.ORA_29369, change.method, upper));
    const category = change.category?.toUpperCase() ?? group.category;
    if (!CONSUMER_GROUP_CATEGORIES.includes(category)) refuse('category', oracleError(ORACLE_ERRORS.ORA_56716, change.category));
    pending.groups.set(upper, { ...group, comment: change.comment ?? group.comment, method: method as GroupMethod, category });
  }

  deleteConsumerGroup(name: string): void {
    const pending = this.requirePending();
    const upper = name.toUpperCase();
    const group = pending.groups.get(upper);
    if (group === undefined) refuse('missing-group', oracleError(ORACLE_ERRORS.ORA_29368, upper));
    if (group.mandatory) refuse('mandatory', oracleError(ORACLE_ERRORS.ORA_29386, upper));
    if (pending.directives.some(directive => directive.groupOrSubplan === upper)) refuse('referenced', oracleError(ORACLE_ERRORS.ORA_29381, upper));
    pending.groups.delete(upper);
  }

  createPlan(name: string, comment: string, method: string, subPlan: boolean): void {
    const pending = this.requirePending();
    const upper = name.toUpperCase();
    if (pending.plans.has(upper) || pending.groups.has(upper)) refuse('exists', oracleError(ORACLE_ERRORS.ORA_29357, upper));
    const chosen = method.toUpperCase();
    if (!PLAN_METHODS.includes(chosen)) refuse('method', oracleError(ORACLE_ERRORS.ORA_29359, method, upper));
    pending.plans.set(upper, { id: 0, name: upper, method: chosen as PlanMethod, subPlan, mandatory: false, comment });
  }

  updatePlan(name: string, change: { comment: string | null; method: string | null; subPlan: boolean | null }): void {
    const pending = this.requirePending();
    const upper = name.toUpperCase();
    const plan = this.requireOwnPlan(pending, upper);
    const method = change.method?.toUpperCase() ?? plan.method;
    if (!PLAN_METHODS.includes(method)) refuse('method', oracleError(ORACLE_ERRORS.ORA_29359, change.method, upper));
    pending.plans.set(upper, {
      ...plan, comment: change.comment ?? plan.comment, method: method as PlanMethod, subPlan: change.subPlan ?? plan.subPlan,
    });
  }

  private requireOwnPlan(pending: ResourceCatalog, upper: string): ResourcePlan {
    const plan = pending.plans.get(upper);
    if (plan === undefined) refuse('missing-plan', oracleError(ORACLE_ERRORS.ORA_29358, upper));
    if (plan.mandatory) refuse('mandatory', oracleError(ORACLE_ERRORS.ORA_29386, upper));
    return plan;
  }

  deletePlanCascade(name: string): void {
    const pending = this.requirePending();
    const upper = name.toUpperCase();
    this.requireOwnPlan(pending, upper);
    if (pending.directives.some(({ groupOrSubplan }) => groupOrSubplan === upper)) refuse('referenced', oracleError(ORACLE_ERRORS.ORA_29381, upper));
    const members = [...new Set(pending.membersOf(upper))].filter(member => (pending.plans.get(member) ?? pending.groups.get(member))?.mandatory === false);
    const deleted = new Set([upper, ...members]);
    const shared = members.find(member => pending.directives.some(({ plan, groupOrSubplan }) => groupOrSubplan === member && !deleted.has(plan)));
    if (shared !== undefined) refuse('several-tops', oracleError(ORACLE_ERRORS.ORA_29388, shared));
    for (const object of deleted) {
      pending.plans.delete(object);
      pending.groups.delete(object);
    }
    this.dropDirectives(pending, ({ plan }) => deleted.has(plan));
  }

  private dropDirectives(pending: ResourceCatalog, dropped: (directive: PlanDirective) => boolean): void {
    const kept = pending.directives.filter(directive => !dropped(directive));
    pending.directives.splice(0, pending.directives.length, ...kept);
  }

  deletePlan(name: string): void {
    const pending = this.requirePending();
    const upper = name.toUpperCase();
    this.requireOwnPlan(pending, upper);
    pending.plans.delete(upper);
    this.dropDirectives(pending, ({ plan }) => plan === upper);
  }

  requireNewDirective(planName: string, groupOrSubplan: string): void {
    this.newDirectivePlace(this.requirePending(), planName.toUpperCase(), groupOrSubplan.toUpperCase());
  }

  requirePendingGroup(name: string): void {
    if (!this.requirePending().groups.has(name.toUpperCase())) refuse('missing-group', oracleError(ORACLE_ERRORS.ORA_29368, name.toUpperCase()));
  }

  pendingObjectExists(name: string): boolean {
    const pending = this.requirePending();
    return pending.plans.has(name.toUpperCase()) || pending.groups.has(name.toUpperCase());
  }

  directiveToUpdate(planName: string, groupOrSubplan: string): PlanDirective {
    const pending = this.requirePending();
    const [plan, target] = [planName.toUpperCase(), groupOrSubplan.toUpperCase()];
    this.directiveTargetType(pending, plan, target);
    const existing = pending.directives.find(directive => directive.plan === plan && directive.groupOrSubplan === target);
    if (existing === undefined) refuse('missing-directive', oracleError(ORACLE_ERRORS.ORA_29362, plan, target));
    if (existing.mandatory) refuse('mandatory-directive', oracleError(ORACLE_ERRORS.ORA_29363, plan, target));
    return existing;
  }

  updatePlanDirective(existing: PlanDirective, { mgmt, unenforced, ...limits }: PlanDirectiveChange): void {
    const { directives } = this.requirePending();
    const given = Object.fromEntries(Object.entries(limits).filter(([, value]) => value !== undefined));
    directives[directives.indexOf(existing)] = {
      ...existing, ...given, mgmt: existing.mgmt.map((share, level) => mgmt[level] ?? share),
      unenforced: { ...existing.unenforced, ...unenforced },
    };
  }

  private directiveTargetType(pending: ResourceCatalog, plan: string, target: string): PlanDirective['type'] {
    if (!pending.plans.has(plan)) refuse('missing-plan', oracleError(ORACLE_ERRORS.ORA_29358, plan));
    if (pending.plans.has(target)) return 'PLAN';
    if (pending.groups.has(target)) return 'CONSUMER_GROUP';
    refuse('missing-object', oracleError(ORACLE_ERRORS.ORA_29367, target));
  }

  private newDirectivePlace(pending: ResourceCatalog, plan: string, target: string): PlanDirective['type'] {
    const type = this.directiveTargetType(pending, plan, target);
    if (pending.directives.some(existing => existing.plan === plan && existing.groupOrSubplan === target)) {
      refuse('exists', oracleError(ORACLE_ERRORS.ORA_29364, plan, target));
    }
    return type;
  }

  createPlanDirective(directive: NewPlanDirective): void {
    const pending = this.requirePending();
    const plan = directive.plan.toUpperCase();
    const target = directive.groupOrSubplan.toUpperCase();
    const type = this.newDirectivePlace(pending, plan, target);
    pending.directives.push({
      plan, groupOrSubplan: target, type, comment: directive.comment, mandatory: false,
      mgmt: Array.from({ length: MANAGEMENT_LEVELS }, (_, level) => directive.mgmt[level] ?? 0),
      activeSessPool: directive.activeSessPool ?? null, queueing: directive.queueing ?? null,
      switchGroup: directive.switchGroup?.toUpperCase() ?? null, switchTime: directive.switchTime ?? null,
      switchForCall: directive.switchForCall ?? false,
      maxEstExecTime: directive.maxEstExecTime ?? null, maxIdleTime: directive.maxIdleTime ?? null,
      unenforced: directive.unenforced,
    });
  }

  deletePlanDirective(plan: string, groupOrSubplan: string): void {
    const pending = this.requirePending();
    const upperPlan = plan.toUpperCase();
    const target = groupOrSubplan.toUpperCase();
    const index = pending.directives.findIndex(directive => directive.plan === upperPlan && directive.groupOrSubplan === target);
    if (index < 0) refuse('missing-directive', oracleError(ORACLE_ERRORS.ORA_29362, upperPlan, target));
    pending.directives.splice(index, 1);
  }

  setConsumerGroupMapping(attribute: string, value: string, consumerGroup: string | null): void {
    const pending = this.requirePending();
    const upperAttribute = attribute.toUpperCase();
    const known = MAPPING_ATTRIBUTES.find(candidate => candidate === upperAttribute);
    if (known === undefined) refuse('attribute', oracleError(ORACLE_ERRORS.ORA_29355, upperAttribute));
    const upperValue = value.toUpperCase();
    const index = pending.mappings.findIndex(mapping => mapping.attribute === known && mapping.value === upperValue);
    if (consumerGroup === null) {
      if (index >= 0) pending.mappings.splice(index, 1);
      return;
    }
    const group = consumerGroup.toUpperCase();
    if (!pending.groups.has(group)) refuse('missing-group', oracleError(ORACLE_ERRORS.ORA_29368, group));
    const mapping: GroupMapping = { attribute: known, value: upperValue, consumerGroup: group };
    if (index >= 0) pending.mappings[index] = mapping;
    else pending.mappings.push(mapping);
  }

  setConsumerGroupMappingPriorities(priorities: readonly number[]): void {
    const pending = this.requirePending();
    if (priorities[0] !== 1) refuse('explicit-priority', ORACLE_ERRORS.ORA_56704);
    if (new Set(priorities).size !== priorities.length) refuse('duplicate-priority', ORACLE_ERRORS.ORA_29378);
    MAPPING_PRIORITY_ATTRIBUTES.forEach((attribute, index) => pending.priorities.set(attribute, priorities[index]));
  }

  switchGrantsHeld(): readonly SwitchGrant[] {
    return this.switchGrants;
  }

  requireSwitchableGroup(name: string): string {
    const group = name.toUpperCase();
    if (!this.current.groups.has(group)) refuse('missing-group', oracleError(ORACLE_ERRORS.ORA_29368, group));
    return group;
  }

  grantSwitch(grantee: string, group: string, grantOption: boolean, grantor: string): void {
    const held = this.switchGrants.find(grant => grant.grantee === grantee && grant.group === group);
    this.switchGrants = [
      ...this.switchGrants.filter(grant => grant !== held),
      { grantee, group, grantOption: grantOption || held?.grantOption === true, grantor: held?.grantor ?? grantor },
    ];
  }

  revokeSwitch(grantee: string, group: string): void {
    this.switchGrants = this.switchGrants.filter(grant => grant.grantee !== grantee || grant.group !== group);
  }

  forgetPrincipal(name: string): void {
    this.switchGrants = this.switchGrants.filter(({ grantee }) => grantee !== name);
    this.setInitialConsumerGroup(name, null);
  }

  setInitialConsumerGroup(username: string, consumerGroup: string | null): void {
    for (const { mappings } of this.pending === null ? [this.current] : [this.current, this.pending]) {
      const index = mappings.findIndex(mapping => mapping.attribute === 'ORACLE_USER' && mapping.value === username);
      if (index >= 0) mappings.splice(index, 1);
      if (consumerGroup !== null) mappings.push({ attribute: 'ORACLE_USER', value: username, consumerGroup });
    }
  }

  initialConsumerGroup(username: string): string {
    const upper = username.toUpperCase();
    return this.current.mappings.find(mapping => mapping.attribute === 'ORACLE_USER' && mapping.value === upper)?.consumerGroup
      ?? DEFAULT_CONSUMER_GROUP;
  }

  resolveSession(session: SessionMappingIdentity, explicitGroup: string | null = null): SessionGroupResolution {
    const matched = explicitGroup !== null && this.current.groups.has(explicitGroup)
      ? { attribute: 'EXPLICIT' as const, consumerGroup: explicitGroup } : this.matchingMapping(session);
    const wanted = matched?.consumerGroup ?? this.initialConsumerGroup(session.username);
    return {
      consumerGroup: this.current.planTreeIncludes(this.topPlan, wanted) ? wanted : OTHER_GROUPS,
      mappingAttribute: matched?.attribute ?? null,
      mappedConsumerGroup: matched?.consumerGroup ?? null,
    };
  }

  groupId(name: string): number | null {
    return this.current.groups.get(name)?.id ?? null;
  }

  recordRequest(group: string): void {
    this.requests.set(group, (this.requests.get(group) ?? 0) + 1);
  }

  requestsOf(group: string): number {
    return this.requests.get(group) ?? 0;
  }

  idleLimitSeconds(group: string): number | null {
    return this.current.directives.find(directive => directive.groupOrSubplan === group && directive.maxIdleTime !== null
      && this.current.planTreeHolds(this.topPlan, directive.plan))?.maxIdleTime ?? null;
  }

  recordIdleKill(group: string): void {
    this.idleKills.set(group, this.idleSessionsKilledIn(group) + 1);
  }

  idleSessionsKilledIn(group: string): number {
    return this.idleKills.get(group) ?? 0;
  }

  resetRuntimeStatistics(): void {
    this.requests.clear();
    this.idleKills.clear();
  }

  private matchingMapping(session: SessionMappingIdentity): GroupMapping | null {
    for (const [attribute] of this.current.prioritiesInOrder()) {
      if (attribute === 'EXPLICIT') continue;
      const key = mappingKey(attribute, session)?.toUpperCase();
      if (key === undefined) continue;
      const mapping = this.current.mappings.find(candidate => candidate.attribute === attribute && candidate.value === key);
      if (mapping !== undefined) return mapping;
    }
    return null;
  }

  resolveSwitchTarget(group: string, executionSeconds: number): string | null {
    const [plan, consumer] = [this.topPlan, group.toUpperCase()];
    const directive = this.current.directives.find(candidate => candidate.plan === plan && candidate.groupOrSubplan === consumer);
    if (!directive || directive.switchTime === null || directive.switchGroup === null) return null;
    return executionSeconds >= directive.switchTime ? directive.switchGroup : null;
  }

  contents(): ResourceContents {
    const { groups, plans, directives, mappings, priorities } = this.current;
    return { groups, plans, directives, mappings, priorities, switchGrants: this.switchGrants };
  }

  adoptContents({ groups, plans, directives, mappings, priorities, switchGrants }: ResourceContents): void {
    this.switchGrants = switchGrants ?? SEEDED_SWITCH_GRANTS;
    this.current = new ResourceCatalog(groups, plans, directives, mappings, priorities);
    this.nextObjectId = Math.max(...[...groups.values(), ...plans.values()].map(({ id }) => id)) + 1;
  }

  private requirePending(): ResourceCatalog {
    if (this.pending === null) refuse('pending', ORACLE_ERRORS.ORA_29371);
    return this.pending;
  }

  private dropMappingsOfDeletedGroups(pending: ResourceCatalog): void {
    const kept = pending.mappings.filter(({ consumerGroup }) => pending.groups.has(consumerGroup) || !this.current.groups.has(consumerGroup));
    pending.mappings.splice(0, pending.mappings.length, ...kept);
  }

  private validate(catalog: ResourceCatalog): void {
    for (const plan of catalog.plans.values()) {
      if (!plan.subPlan && !catalog.planTreeIncludes(plan.name, OTHER_GROUPS)) {
        refuse('other-groups', oracleError(ORACLE_ERRORS.ORA_29377, plan.name));
      }
    }
    for (const plan of catalog.plans.values()) {
      if (plan.method === 'RATIO') continue;
      for (let level = 0; level < MANAGEMENT_LEVELS; level++) {
        const sum = catalog.directivesOf(plan.name).reduce((total, directive) => total + directive.mgmt[level], 0);
        if (sum > 100) refuse('validation', ORACLE_ERRORS.ORA_29382, oracleError(ORACLE_ERRORS.ORA_29375, sum, level + 1, plan.name));
      }
    }
    const missing = catalog.mappings.find(mapping => !catalog.groups.has(mapping.consumerGroup));
    if (missing !== undefined) refuse('validation', ORACLE_ERRORS.ORA_29382, oracleError(ORACLE_ERRORS.ORA_29368, missing.consumerGroup));
  }
}
