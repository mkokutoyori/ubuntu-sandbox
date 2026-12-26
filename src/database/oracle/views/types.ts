/**
 * Oracle view registry — shared types.
 *
 * Each Oracle dynamic / dictionary view lives in its own file under
 * `src/database/oracle/views/` and exports a `ViewDefinition` describing
 * how to produce a `ResultSet` from the current instance state.
 *
 * Some views are pure projections of static metadata (`V$VERSION`,
 * `V$LICENSE`). Others are reactive — they read from an
 * `OracleRuntimeState` whose collections are kept current by event
 * subscribers (sessions, locks, latches, sql cache, wait history, …).
 * In the reactive case the view itself never mutates state; it only
 * snapshots whatever the actors have already maintained.
 */

import type { ResultSet } from '../../engine/executor/ResultSet';
import type { OracleInstance } from '../OracleInstance';
import type { OracleStorage } from '../OracleStorage';
import type { OracleCatalog } from '../OracleCatalog';
import type { OracleRuntimeState } from './OracleRuntimeState';

export interface ViewContext {
  readonly instance: OracleInstance;
  readonly storage: OracleStorage;
  readonly runtime: OracleRuntimeState;
  readonly catalog: OracleCatalog;
  readonly currentUser: string;
  readonly onlyOwner?: string;
  /**
   * Roles the querying session has enabled, or `null` when every granted
   * role counts. `SESSION_ROLES` is the one view whose answer depends on
   * it — the administration views deliberately ignore it.
   */
  readonly enabledRoles?: ReadonlySet<string> | null;
  readonly sessionNls?: import('../nls/NlsSettings').NlsSettings;
  readonly sessionSid?: number;
  readonly sessionContainerId?: number;
}

export interface ViewDefinition {
  /** Canonical Oracle name, e.g. `V$LICENSE`, `DBA_HIST_SNAPSHOT`. */
  readonly name: string;
  /** Optional shared comment surfaced via DICT / DICTIONARY. */
  readonly comment?: string;
  /**
   * Optional synthetic `CREATE VIEW` text surfaced as the `TEXT` column
   * of `DBA_VIEWS` / `ALL_VIEWS` / `USER_VIEWS`. Real Oracle stores the
   * actual SQL behind dictionary/dynamic views; when a view file does
   * not supply one the registry derives a faithful placeholder so the
   * view still appears in the data dictionary. Keeping this here means
   * everything about a view lives in its own file — no parallel catalog
   * entry to maintain.
   */
  readonly text?: string;
  /** Materialise the view from current state. */
  query(ctx: ViewContext): ResultSet;
}
