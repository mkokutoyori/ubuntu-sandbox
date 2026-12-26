import type { BaseCatalog } from '../../engine/catalog/BaseCatalog';

export type PrivilegeCaptureType = 'DATABASE' | 'ROLE' | 'CONTEXT';

export type CaptureFault = 'EXISTS' | 'MISSING' | 'ENABLED' | 'ALREADY_ENABLED' | 'ALREADY_DISABLED' | 'ROLES_MISMATCH';

export class PrivilegeCaptureError extends Error {
  constructor(readonly fault: CaptureFault, readonly captureName: string) {
    super(fault);
  }
}

export interface PrivilegeUse {
  readonly user: string;
  readonly usedRole: string;
  readonly path: readonly string[];
  readonly sysPriv: string | null;
  readonly objPriv: string | null;
  readonly objectOwner: string | null;
  readonly objectName: string | null;
  readonly objectType: string | null;
  readonly adminOption: boolean;
  readonly osUser: string;
  readonly userHost: string;
  readonly module: string;
}

export interface UsedRow extends PrivilegeUse {
  readonly sequence: number;
}

export interface UnusedRow {
  readonly username: string | null;
  readonly roleName: string | null;
  readonly sysPriv: string | null;
  readonly objPriv: string | null;
  readonly objectOwner: string | null;
  readonly objectName: string | null;
  readonly objectType: string | null;
  readonly adminOption: boolean;
  readonly path: readonly string[];
}

interface Capture {
  readonly name: string;
  readonly description: string;
  readonly type: PrivilegeCaptureType;
  readonly roles: readonly string[];
  readonly condition: string | null;
  enabled: boolean;
  runName: string | null;
  uses: Map<string, PrivilegeUse>;
  result: { runName: string | null; used: UsedRow[]; unused: UnusedRow[] } | null;
}

export type ConditionEvaluator = (condition: string, user: string) => boolean;

const DEPENDENCY_CAPTURE = 'ORA$DEPENDENCY';

export class PrivilegeCaptureManager {
  private captures = new Map<string, Capture>();
  private conditionEvaluator: ConditionEvaluator = () => false;
  private evaluating = false;

  constructor(private readonly catalog: BaseCatalog) {
    this.captures.set(DEPENDENCY_CAPTURE, {
      name: DEPENDENCY_CAPTURE, description: '', type: 'DATABASE', roles: [], condition: null,
      enabled: false, runName: null, uses: new Map(), result: { runName: null, used: [], unused: [] },
    });
  }

  setConditionEvaluator(evaluator: ConditionEvaluator): void {
    this.conditionEvaluator = evaluator;
  }

  private require(name: string): Capture {
    const capture = this.captures.get(name.toUpperCase());
    if (!capture) throw new PrivilegeCaptureError('MISSING', name.toUpperCase());
    return capture;
  }

  create(name: string, description: string, type: PrivilegeCaptureType, roles: readonly string[], condition: string | null): void {
    const upper = name.toUpperCase();
    if (this.captures.has(upper)) throw new PrivilegeCaptureError('EXISTS', upper);
    if (type !== 'ROLE' && roles.length > 0) throw new PrivilegeCaptureError('ROLES_MISMATCH', upper);
    this.captures.set(upper, { name: upper, description, type, roles: roles.map(r => r.toUpperCase()), condition, enabled: false, runName: null, uses: new Map(), result: null });
  }

  enable(name: string, runName: string | null): void {
    const capture = this.require(name);
    if (capture.enabled) throw new PrivilegeCaptureError('ALREADY_ENABLED', capture.name);
    capture.enabled = true;
    capture.runName = runName;
    capture.uses = new Map();
  }

  disable(name: string): void {
    const capture = this.require(name);
    if (!capture.enabled) throw new PrivilegeCaptureError('ALREADY_DISABLED', capture.name);
    capture.enabled = false;
  }

  drop(name: string): void {
    const capture = this.require(name);
    if (capture.enabled) throw new PrivilegeCaptureError('ENABLED', capture.name);
    this.captures.delete(capture.name);
  }

  anyEnabled(): boolean {
    for (const capture of this.captures.values()) if (capture.enabled) return true;
    return false;
  }

  record(use: PrivilegeUse): void {
    if (this.evaluating) return;
    for (const capture of this.captures.values()) {
      if (!capture.enabled) continue;
      if (capture.type === 'ROLE' && !use.path.some(p => capture.roles.includes(p)) ) continue;
      if (capture.type === 'CONTEXT' && !(capture.condition !== null && this.holds(capture.condition, use.user))) continue;
      const key = [use.user, use.usedRole, use.sysPriv, use.objPriv, use.objectOwner, use.objectName, use.path.join('/')].join('|');
      if (!capture.uses.has(key)) capture.uses.set(key, use);
    }
  }

  private holds(condition: string, user: string): boolean {
    this.evaluating = true;
    try {
      return this.conditionEvaluator(condition, user);
    } finally {
      this.evaluating = false;
    }
  }

  generate(name: string): void {
    const capture = this.require(name);
    if (capture.enabled) throw new PrivilegeCaptureError('ENABLED', capture.name);
    const used: UsedRow[] = [...capture.uses.values()].map((use, index) => ({ ...use, sequence: index + 1 }));
    capture.result = { runName: capture.runName, used, unused: this.unusedFor(capture, used) };
  }

  private unusedFor(capture: Capture, used: readonly UsedRow[]): UnusedRow[] {
    const usedKeys = new Set(used.map(u => [u.user, u.sysPriv, u.objPriv, u.objectOwner, u.objectName, u.path.join('/')].join('|')));
    const rows: UnusedRow[] = [];
    const roleGrants = this.catalog.getRoleGrants();
    const sysGrants = this.catalog.getSysPrivilegeGrants();
    const objGrants = this.catalog.getTablePrivilegeGrants();
    const grantsHeldBy = (holder: string, path: string[], seen: Set<string>, owner: string | null): void => {
      const roleName = owner === null ? path[0] : null;
      for (const grant of sysGrants.filter(g => g.grantee === holder)) {
        if (usedKeys.has([owner ?? holder, grant.privilege, null, null, null, path.join('/')].join('|'))) continue;
        rows.push({ username: owner, roleName, sysPriv: grant.privilege, objPriv: null, objectOwner: null, objectName: null, objectType: null, adminOption: grant.grantable, path });
      }
      for (const grant of objGrants.filter(g => g.grantee === holder)) {
        if (usedKeys.has([owner ?? holder, null, grant.privilege, grant.objectSchema ?? null, grant.objectName ?? null, path.join('/')].join('|'))) continue;
        rows.push({ username: owner, roleName, sysPriv: null, objPriv: grant.privilege, objectOwner: grant.objectSchema ?? null, objectName: grant.objectName ?? null, objectType: 'TABLE', adminOption: grant.grantable, path });
      }
      for (const roleGrant of roleGrants.filter(g => g.grantee === holder)) {
        if (seen.has(roleGrant.role)) continue;
        grantsHeldBy(roleGrant.role, [...path, roleGrant.role], new Set([...seen, roleGrant.role]), owner);
      }
    };
    if (capture.type === 'ROLE') {
      for (const role of capture.roles) grantsHeldBy(role, [role], new Set([role]), null);
    } else {
      const active = new Set(used.map(use => use.user));
      const observed = this.catalog.getAllUsers().filter(user => capture.type === 'DATABASE' || active.has(user.username));
      for (const user of observed) grantsHeldBy(user.username, [user.username], new Set([user.username]), user.username);
    }
    return rows;
  }

  getCaptures(): ReadonlyArray<{ name: string; description: string; type: PrivilegeCaptureType; enabled: boolean; roles: readonly string[]; condition: string | null; runName: string | null }> {
    return [...this.captures.values()].map(c => ({ name: c.name, description: c.description, type: c.type, enabled: c.enabled, roles: c.roles, condition: c.condition, runName: c.runName }));
  }

  getResults(): ReadonlyArray<{ capture: string; runName: string | null; used: readonly UsedRow[]; unused: readonly UnusedRow[] }> {
    return [...this.captures.values()].filter(c => c.result).map(c => ({ capture: c.name, runName: c.result!.runName, used: c.result!.used, unused: c.result!.unused }));
  }
}
