import { OracleError } from '../../../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../../../OracleConfig';
import { isSystemPrivilege } from '../../systemPrivileges';
import { isObjectAction, objectActionsFor } from '../classic/AuditOptionCatalog';
import { COMPONENT_KEYWORDS, isComponentAction, isStandardAction, type UnifiedActionComponent } from './AuditableActions';
import type {
  EnablementKind, EvaluationScope, PolicyEnablement, UnifiedAuditEvent, UnifiedAuditPolicy,
  UnifiedComponentAction, UnifiedObjectAction,
} from './UnifiedAuditPolicy';
import type { PolicyEnablements } from './UnifiedAuditSession';
import { refusedBeforeAuditing } from './UnifiedAuditTarget';

export interface UnifiedPolicyEnvironment {
  userExists(name: string): boolean;
  roleExists(name: string): boolean;
  roleHolds(role: string, systemPrivilege: string): boolean;
  findObject(schema: string, name: string): { type: string } | null;
}

export interface PolicySpec {
  name: string;
  privileges: string[];
  standardActions: string[];
  objectActions: { action: string; objectSchema?: string; objectName: string; objectType?: string }[];
  componentActions: { component: string; action: string; objectName?: string; objectType?: string }[];
  roles: string[];
  condition?: string | null;
  evaluation?: EvaluationScope | null;
  onlyToplevel?: boolean;
  container?: 'CURRENT' | 'ALL';
  oracleSupplied?: boolean;
}

export interface PolicyAlteration {
  add?: Omit<PolicySpec, 'name' | 'condition' | 'evaluation' | 'onlyToplevel' | 'container' | 'oracleSupplied'>;
  drop?: Omit<PolicySpec, 'name' | 'condition' | 'evaluation' | 'onlyToplevel' | 'container' | 'oracleSupplied'>;
  condition?: { text: string; evaluation: EvaluationScope | null } | 'DROP';
  onlyToplevel?: boolean;
}

const ALLOWED_CONDITION_FUNCTIONS: ReadonlySet<string> = new Set([
  'BITAND', 'CEIL', 'FLOOR', 'POWER', 'CONCAT', 'LOWER', 'UPPER', 'INSTR', 'LENGTH', 'SYS_CONTEXT', 'UID',
]);

const SQL_WORDS: ReadonlySet<string> = new Set(['AND', 'OR', 'NOT', 'IS', 'NULL', 'BETWEEN', 'IN', 'LIKE']);

function failure(template: string, ...values: readonly (string | number)[]): OracleError {
  const message = oracleError(template, ...values);
  return new OracleError(oracleErrorCode(message), message);
}

function upper(values: readonly string[]): string[] {
  return values.map(v => v.toUpperCase());
}

export class UnifiedPolicyStore {
  private readonly policies = new Map<string, UnifiedAuditPolicy>();
  private readonly contexts: { namespace: string; attribute: string; user: string | null }[] = [];

  constructor(private readonly environment: UnifiedPolicyEnvironment) {}

  list(): readonly UnifiedAuditPolicy[] { return [...this.policies.values()]; }

  get(name: string): UnifiedAuditPolicy | undefined { return this.policies.get(name.toUpperCase()); }

  listContexts(): readonly { namespace: string; attribute: string; user: string | null }[] { return this.contexts; }

  create(spec: PolicySpec): void {
    const name = spec.name.toUpperCase();
    if (this.policies.has(name)) throw failure(ORACLE_ERRORS.ORA_46358, name);
    const policy: UnifiedAuditPolicy = {
      name, privileges: [], standardActions: [], objectActions: [], componentActions: [], roles: [],
      condition: null, evaluation: null, onlyToplevel: spec.onlyToplevel ?? false,
      container: spec.container ?? 'CURRENT', oracleSupplied: spec.oracleSupplied ?? false, enabledFor: [],
    };
    this.apply(policy, spec, 'add');
    if (spec.condition) this.setCondition(policy, spec.condition, spec.evaluation ?? 'STATEMENT');
    this.policies.set(name, policy);
  }

  alter(nameText: string, change: PolicyAlteration): void {
    const policy = this.require(nameText);
    if (change.add && change.drop) this.rejectAddAndDrop(change.add, change.drop);
    if (change.add) this.apply(policy, { name: policy.name, ...change.add }, 'add');
    if (change.drop) this.apply(policy, { name: policy.name, ...change.drop }, 'drop');
    if (change.condition === 'DROP') { policy.condition = null; policy.evaluation = null; }
    else if (change.condition) this.setCondition(policy, change.condition.text, change.condition.evaluation ?? 'STATEMENT');
    if (change.onlyToplevel !== undefined) policy.onlyToplevel = change.onlyToplevel;
  }

  drop(nameText: string): void {
    const policy = this.require(nameText);
    if (policy.enabledFor.length > 0) throw failure(ORACLE_ERRORS.ORA_46361);
    this.policies.delete(policy.name);
  }

  enable(nameText: string, kind: EnablementKind, entities: readonly string[], outcome: { success: boolean; failure: boolean }): void {
    const policy = this.require(nameText);
    if (kind === 'EXCEPT USER' && policy.enabledFor.some(e => e.kind !== 'EXCEPT USER')) {
      throw failure(ORACLE_ERRORS.ORA_46350, policy.name);
    }
    if (kind !== 'EXCEPT USER' && policy.enabledFor.some(e => e.kind === 'EXCEPT USER')) {
      throw failure(ORACLE_ERRORS.ORA_46351, policy.name);
    }
    const names = kind === 'ALL USERS' ? [null] : upper(entities);
    for (const entity of names) {
      if (entity !== null) this.requireEntity(kind, entity);
      const existing = policy.enabledFor.find(e => e.kind === kind && e.entity === entity);
      if (existing) { existing.success = existing.success || outcome.success; existing.failure = existing.failure || outcome.failure; }
      else policy.enabledFor.push({ kind, entity, success: outcome.success, failure: outcome.failure });
    }
  }

  disable(nameText: string, kind: EnablementKind | null, entities: readonly string[]): void {
    const policy = this.require(nameText);
    if (kind === null || entities.length === 0) {
      if (kind === null || kind === 'ALL USERS') {
        policy.enabledFor = policy.enabledFor.filter(e => e.kind === 'BY USER' && entities.length > 0);
        if (entities.length === 0) policy.enabledFor = [];
        return;
      }
    }
    const names = new Set(upper(entities));
    policy.enabledFor = policy.enabledFor.filter(e => !(e.kind === kind && e.entity !== null && names.has(e.entity)));
  }

  disableExcept(nameText: string): never {
    this.require(nameText);
    throw failure(ORACLE_ERRORS.ORA_46352);
  }

  audit(namespace: string, attributes: readonly string[], user: string | null): void {
    for (const attribute of attributes) {
      const exists = this.contexts.some(c => c.namespace === namespace.toUpperCase() && c.attribute === attribute.toUpperCase() && c.user === user);
      if (!exists) this.contexts.push({ namespace: namespace.toUpperCase(), attribute: attribute.toUpperCase(), user });
    }
  }

  noaudit(namespace: string, attributes: readonly string[], user: string | null): void {
    const wanted = new Set(upper(attributes));
    for (let i = this.contexts.length - 1; i >= 0; i--) {
      const c = this.contexts[i];
      if (c.namespace === namespace.toUpperCase() && wanted.has(c.attribute) && c.user === user) this.contexts.splice(i, 1);
    }
  }

  enablements(): PolicyEnablements {
    return new Map([...this.policies.values()].map(policy => [policy.name, policy.enabledFor.map(entry => ({ ...entry }))]));
  }

  matching(
    event: UnifiedAuditEvent, conditionHolds: (policy: UnifiedAuditPolicy) => boolean, sessionEnablements: PolicyEnablements | null = null,
  ): string[] {
    const hits: string[] = [];
    for (const policy of this.policies.values()) {
      const enabledFor = sessionEnablements === null ? policy.enabledFor : sessionEnablements.get(policy.name) ?? [];
      if (!this.enabledFor(enabledFor, event)) continue;
      if (policy.onlyToplevel && !event.topLevel) continue;
      if (!this.covers(policy, event)) continue;
      if (policy.condition !== null && !conditionHolds(policy)) continue;
      hits.push(policy.name);
    }
    return hits;
  }

  private enabledFor(enabledFor: readonly PolicyEnablement[], event: UnifiedAuditEvent): boolean {
    const succeeded = event.returncode === 0;
    const user = event.user.toUpperCase();
    let allowed = false;
    for (const entry of enabledFor) {
      if (entry.kind === 'EXCEPT USER' && entry.entity === user) return false;
    }
    for (const entry of enabledFor) {
      if (!(succeeded ? entry.success : entry.failure)) continue;
      if (entry.kind === 'ALL USERS' || entry.kind === 'EXCEPT USER') allowed = true;
      else if (entry.kind === 'BY USER' && entry.entity === user) allowed = true;
      else if (entry.kind === 'BY GRANTED ROLE' && entry.entity !== null && event.grantedRoles().includes(entry.entity)) allowed = true;
    }
    return allowed;
  }

  private covers(policy: UnifiedAuditPolicy, event: UnifiedAuditEvent): boolean {
    if (policy.privileges.some(p => event.privilegesUsed.includes(p))) return true;
    if (policy.roles.some(role => event.privilegesUsed.some(p => this.environment.roleHolds(role, p)))) return true;
    if (event.component === 'Standard') {
      if (policy.standardActions.includes('ALL')) return true;
      if (refusedBeforeAuditing(event.action, event.returncode)) return false;
      if (policy.standardActions.includes(event.action)) return true;
      return policy.objectActions.some(o => this.objectActionMatches(o, event));
    }
    return policy.componentActions.some(c => c.component === event.component && (c.action === 'ALL' || c.action === event.action));
  }

  private objectActionMatches(o: UnifiedObjectAction, event: UnifiedAuditEvent): boolean {
    if (event.objectName === null) return false;
    if (o.objectName !== event.objectName.toUpperCase()) return false;
    if (event.objectOwner !== null && o.objectSchema !== event.objectOwner.toUpperCase()) return false;
    return o.action === 'ALL' || o.action === event.action;
  }

  private require(nameText: string): UnifiedAuditPolicy {
    const policy = this.policies.get(nameText.toUpperCase());
    if (!policy) throw failure(ORACLE_ERRORS.ORA_46357, nameText.toUpperCase());
    return policy;
  }

  private requireEntity(kind: EnablementKind, entity: string): void {
    if (kind === 'BY GRANTED ROLE') {
      if (!this.environment.roleExists(entity)) throw failure(ORACLE_ERRORS.ORA_01919, entity);
    } else if (!this.environment.userExists(entity)) throw failure(ORACLE_ERRORS.ORA_01435);
  }

  private rejectAddAndDrop(add: PolicyAlteration['add'], drop: PolicyAlteration['drop']): void {
    const keys = (side: PolicyAlteration['add']): string[] => [
      ...upper(side?.privileges ?? []).map(p => `P:${p}`),
      ...upper(side?.standardActions ?? []).map(a => `A:${a}`),
      ...(side?.objectActions ?? []).map(o => `O:${o.action.toUpperCase()}:${(o.objectSchema ?? '').toUpperCase()}:${o.objectName.toUpperCase()}`),
      ...(side?.componentActions ?? []).map(c => `C:${c.component.toUpperCase()}:${c.action.toUpperCase()}`),
      ...upper(side?.roles ?? []).map(r => `R:${r}`),
    ];
    const dropped = new Set(keys(drop));
    if (keys(add).some(k => dropped.has(k))) throw failure(ORACLE_ERRORS.ORA_46360);
  }

  private apply(policy: UnifiedAuditPolicy, spec: PolicyAdd, mode: 'add' | 'drop'): void {
    for (const privilege of upper(spec.privileges)) {
      if (!policy.oracleSupplied && !isSystemPrivilege(privilege)) throw failure(ORACLE_ERRORS.ORA_46355);
      this.change(policy.privileges, privilege, mode);
    }
    for (const action of upper(spec.standardActions)) {
      if (!policy.oracleSupplied && !isStandardAction(action)) throw failure(ORACLE_ERRORS.ORA_46356).about(action);
      this.change(policy.standardActions, action, mode);
    }
    for (const item of spec.objectActions) this.applyObjectAction(policy, item, mode);
    for (const item of spec.componentActions) this.applyComponentAction(policy, item, mode);
    for (const role of upper(spec.roles)) {
      if (!this.environment.roleExists(role)) throw failure(ORACLE_ERRORS.ORA_01919, role);
      this.change(policy.roles, role, mode);
    }
  }

  private applyObjectAction(policy: UnifiedAuditPolicy, item: PolicySpec['objectActions'][number], mode: 'add' | 'drop'): void {
    const schema = (item.objectSchema ?? 'SYS').toUpperCase();
    const name = item.objectName.toUpperCase();
    if (policy.oracleSupplied && item.objectType !== undefined) {
      policy.objectActions.push({ action: item.action, objectSchema: schema, objectName: item.objectName, objectType: item.objectType });
      return;
    }
    const found = this.environment.findObject(schema, name) ?? (policy.oracleSupplied ? { type: 'PACKAGE' } : null);
    if (!found) throw failure(ORACLE_ERRORS.ORA_00942);
    const action = item.action.toUpperCase();
    if (action !== 'ALL' && !isObjectAction(action)) throw failure(ORACLE_ERRORS.ORA_46356).about(action);
    const allowed = objectActionsFor(found.type) ?? [];
    const expanded = action === 'ALL' ? ['ALL'] : [action];
    for (const a of expanded) {
      if (a !== 'ALL' && !allowed.includes(a)) throw failure(ORACLE_ERRORS.ORA_46359, found.type);
      const entry: UnifiedObjectAction = { action: a, objectSchema: schema, objectName: name, objectType: found.type };
      const index = policy.objectActions.findIndex(o => o.action === a && o.objectSchema === schema && o.objectName === name);
      if (mode === 'add' && index < 0) policy.objectActions.push(entry);
      if (mode === 'drop' && index >= 0) policy.objectActions.splice(index, 1);
    }
  }

  private applyComponentAction(policy: UnifiedAuditPolicy, item: PolicySpec['componentActions'][number], mode: 'add' | 'drop'): void {
    const component: UnifiedActionComponent | undefined = COMPONENT_KEYWORDS[item.component.toUpperCase()];
    if (component === undefined) throw failure(ORACLE_ERRORS.ORA_46373, policy.name);
    const action = item.action.toUpperCase();
    if (!policy.oracleSupplied && !isComponentAction(component, action)) throw failure(ORACLE_ERRORS.ORA_00956).about(action);
    const entry: UnifiedComponentAction = { component, action, objectName: item.objectName, objectType: item.objectType };
    const index = policy.componentActions.findIndex(c => c.component === component && c.action === action && c.objectName === item.objectName);
    if (mode === 'add' && index < 0) policy.componentActions.push(entry);
    if (mode === 'drop' && index >= 0) policy.componentActions.splice(index, 1);
  }

  private change(list: string[], value: string, mode: 'add' | 'drop'): void {
    const index = list.indexOf(value);
    if (mode === 'add' && index < 0) list.push(value);
    if (mode === 'drop' && index >= 0) list.splice(index, 1);
  }

  private setCondition(policy: UnifiedAuditPolicy, text: string, evaluation: EvaluationScope): void {
    for (const match of text.matchAll(/([A-Za-z_][A-Za-z0-9_$#.]*)\s*\(/g)) {
      const word = match[1].toUpperCase();
      if (SQL_WORDS.has(word)) continue;
      if (!ALLOWED_CONDITION_FUNCTIONS.has(word)) throw failure(ORACLE_ERRORS.ORA_46368);
    }
    if (text.length > 4000) throw failure(ORACLE_ERRORS.ORA_46368);
    policy.condition = text;
    policy.evaluation = evaluation;
  }
}

type PolicyAdd = Omit<PolicySpec, 'condition' | 'evaluation' | 'onlyToplevel' | 'container' | 'oracleSupplied'>;
