/**
 * Classic Oracle 19c role catalogue.
 *
 * One declarative table — name, description, the system privileges
 * granted to it, and the nested roles it includes. OracleCatalog
 * consumes this list at boot time so the role inventory matches what
 * `dba_roles` reports on a real 19c instance.
 *
 * Object-level grants (e.g. SELECT_CATALOG_ROLE getting SELECT on every
 * SYS.DBA_* view) are seeded separately by `seedCatalogRoleObjectGrants`
 * so the dictionary views aren't tied to a hardcoded list — they read
 * the live view registry instead.
 */

import type { OracleCatalog } from '../OracleCatalog';
import { listRegisteredViews } from '../views/registry';
import { ORACLE_MAINTAINED_ROLE_NAMES, ROLE_NESTED_ROLES, ROLE_SYSTEM_PRIVILEGES } from './oracleFreeBuiltinGrants';

export interface ClassicRoleDef {
  name: string;
  description: string;
}

/** The 19c default role catalogue. */
export const CLASSIC_ROLES: readonly ClassicRoleDef[] = [
  // ── Application-level legacy roles ────────────────────────────────
  {
    name: 'CONNECT',
    description: 'Login privilege (CREATE SESSION and, since 12c, SET CONTAINER).',
  },
  {
    name: 'RESOURCE',
    description: 'Object-creation privileges for application schemas.',
  },
  {
    name: 'DBA',
    description: 'Full database administration.',
  },

  // ── Catalog access roles ─────────────────────────────────────────
  {
    name: 'SELECT_CATALOG_ROLE',
    description: 'SELECT on every SYS dictionary view.',
  },
  {
    name: 'EXECUTE_CATALOG_ROLE',
    description: 'EXECUTE on every catalog DBMS_* package.',
  },
  {
    name: 'DELETE_CATALOG_ROLE',
    description: 'DELETE on AUD$ and the FGA_LOG$ audit trail tables.',
  },

  // ── Export / Import / Data Pump ──────────────────────────────────
  {
    name: 'EXP_FULL_DATABASE',
    description: 'Full database export (legacy exp).',
  },
  {
    name: 'IMP_FULL_DATABASE',
    description: 'Full database import (legacy imp).',
  },
  {
    name: 'DATAPUMP_EXP_FULL_DATABASE',
    description: 'Data Pump full export (expdp).',
  },
  {
    name: 'DATAPUMP_IMP_FULL_DATABASE',
    description: 'Data Pump full import (impdp).',
  },

  // ── Advanced Queuing ─────────────────────────────────────────────
  {
    name: 'AQ_USER_ROLE',
    description: 'Advanced Queueing — basic user access.',
  },
  {
    name: 'AQ_ADMINISTRATOR_ROLE',
    description: 'Advanced Queueing — administration.',
  },

  // ── Scheduler / Backup / Stats ───────────────────────────────────
  {
    name: 'SCHEDULER_ADMIN',
    description: 'DBMS_SCHEDULER administration.',
  },
  {
    name: 'RECOVERY_CATALOG_OWNER',
    description: 'Owner of the RMAN recovery catalog.',
  },
  {
    name: 'GATHER_SYSTEM_STATISTICS',
    description: 'Run DBMS_STATS.GATHER_SYSTEM_STATS.',
  },

  // ── Heterogeneous Services ───────────────────────────────────────
  {
    name: 'HS_ADMIN_EXECUTE_ROLE',
    description: 'Heterogeneous Services — EXECUTE on admin packages.',
  },
  {
    name: 'HS_ADMIN_SELECT_ROLE',
    description: 'Heterogeneous Services — SELECT on admin views.',
  },
  {
    name: 'HS_ADMIN_ROLE',
    description: 'Heterogeneous Services — full administration.',
  },

  // ── Auditing (Unified Auditing) ──────────────────────────────────
  {
    name: 'AUDIT_ADMIN',
    description: 'Manages unified-audit policies and trail.',
  },
  {
    name: 'AUDIT_VIEWER',
    description: 'Read-only access to the unified audit trail.',
  },

  // ── Modern access roles ─────────────────────────────────────────
  {
    name: 'SODA_APP',
    description: 'Simple Oracle Document Access (SODA) for JSON.',
  },
  {
    name: 'XS_CONNECT',
    description: 'Real Application Security — basic session.',
  },
  {
    name: 'XS_SESSION_ADMIN',
    description: 'Real Application Security — session administration.',
  },
  {
    name: 'OPTIMIZER_PROCESSING_RATE',
    description: 'Manage DBMS_STATS optimizer processing-rate stats.',
  },
  {
    name: 'PDB_DBA',
    description: 'Local DBA inside a Pluggable Database.',
  },
];

/**
 * Provision every classic role in the catalog along with its system
 * privileges and nested-role grants. Idempotent — running twice has
 * no effect because BaseCatalog dedupes.
 */
export function provisionClassicRoles(catalog: OracleCatalog): void {
  const known = new Set(catalog.getAllRoles().map(role => role.name));
  const names = new Set<string>([...CLASSIC_ROLES.map(role => role.name), ...ORACLE_MAINTAINED_ROLE_NAMES]);
  for (const name of names) {
    if (!known.has(name)) catalog.createRole(name);
  }
  for (const [role, grants] of Object.entries(ROLE_SYSTEM_PRIVILEGES)) {
    for (const [privilege, adminOption] of grants) catalog.grantSystemPrivilege(role, privilege, adminOption);
  }
  for (const [role, grants] of Object.entries(ROLE_NESTED_ROLES)) {
    for (const [nested, adminOption] of grants) catalog.grantRole(role, nested, adminOption);
  }
}

/**
 * Seed object-level grants for the catalog access roles — derived
 * from the live view registry so adding a view automatically extends
 * the role's coverage, and no fabricated table list ever drifts.
 */
export function seedCatalogRoleObjectGrants(catalog: OracleCatalog): void {
  for (const role of ['EXP_FULL_DATABASE', 'IMP_FULL_DATABASE']) {
    for (const privilege of ['READ', 'WRITE']) catalog.grantTablePrivilege(role, privilege, 'SYS', 'DATA_PUMP_DIR');
  }
  for (const role of ['AUDIT_ADMIN', 'AUDIT_VIEWER']) catalog.grantTablePrivilege(role, 'READ', 'AUDSYS', 'UNIFIED_AUDIT_TRAIL');
  for (const name of ['UTL_FILE', 'UTL_HTTP', 'UTL_INADDR', 'UTL_SMTP', 'UTL_TCP']) catalog.grantTablePrivilege('PUBLIC', 'EXECUTE', 'SYS', name);
  for (const role of ['DBA', 'EXECUTE_CATALOG_ROLE']) catalog.grantTablePrivilege(role, 'EXECUTE', 'SYS', 'DBMS_NETWORK_ACL_ADMIN');
  const views = listRegisteredViews();
  for (const v of views) {
    const upper = v.name.toUpperCase();
    if (upper.startsWith('V$') || upper.startsWith('V_$')
        || upper.startsWith('DBA_') || upper.startsWith('ALL_')
        || upper.startsWith('USER_') || upper.startsWith('SYS.')) {
      catalog.grantTablePrivilege('SELECT_CATALOG_ROLE', 'SELECT', 'SYS', upper);
    }
  }
}
