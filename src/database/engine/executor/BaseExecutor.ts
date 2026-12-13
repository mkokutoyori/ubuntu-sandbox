/**
 * BaseExecutor — Abstract SQL statement executor.
 *
 * Takes a parsed AST and executes it against a storage/catalog layer.
 * Subclasses implement dialect-specific execution behaviour.
 */

import type { Statement } from '../parser/ASTNode';
import type { ResultSet } from './ResultSet';
import type { BaseStorage } from '../storage/BaseStorage';
import type { BaseCatalog } from '../catalog/BaseCatalog';

export interface ExecutionContext {
  /** Current authenticated user */
  currentUser: string;
  /** Current schema (defaults to current user's schema in Oracle) */
  currentSchema: string;
  /** Auto-commit mode */
  autoCommit: boolean;
  /** Server output enabled (DBMS_OUTPUT) */
  serverOutput: boolean;
  /** DBMS_OUTPUT buffer limit in characters (SET SERVEROUTPUT ... SIZE n); null is UNLIMITED */
  serverOutputLimit?: number | null;
  dbmsOutputDisabled?: boolean;
  /** Feedback (show row count) */
  feedback: boolean;
  /** Timing (show execution time) */
  timing: boolean;
  /**
   * Reference to the live OracleSession (when running under Oracle).
   * Holds every USERENV attribute, NLS settings, application info,
   * V$SESSION state, etc. Optional so the engine remains usable from
   * non-Oracle dialects.
   *
   * Typed as `unknown` here to avoid a circular import from
   * `oracle/security`; callers cast at the boundary.
   */
  session?: unknown;
}

export abstract class BaseExecutor {
  protected storage: BaseStorage;
  protected catalog: BaseCatalog;
  protected context: ExecutionContext;

  constructor(storage: BaseStorage, catalog: BaseCatalog, context: ExecutionContext) {
    this.storage = storage;
    this.catalog = catalog;
    this.context = context;
  }

  /**
   * Execute a parsed SQL statement and return the result.
   */
  abstract execute(statement: Statement): ResultSet;

  /**
   * Get the current execution context.
   */
  getContext(): ExecutionContext {
    return this.context;
  }

  /**
   * Update the current execution context.
   */
  updateContext(updates: Partial<ExecutionContext>): void {
    Object.assign(this.context, updates);
  }
}
