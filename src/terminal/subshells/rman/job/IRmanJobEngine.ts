/**
 * IRmanJobEngine — interface implemented by RmanJobEngine.
 */

import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import type { Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { RmanJob } from './types';

export interface IRmanJobEngine {
  /**
   * Execute a job. The result is `ok(undefined)` even on failure — the
   * concrete error is published on the bus via JOB_FAILED. The Result
   * is only used for synchronous fatal pre-conditions.
   */
  run(job: RmanJob): Result<void, RmanError>;
  /** Whether the latest `run` published a JOB_FAILED. */
  lastRunFailed(): boolean;
  /** Cancel an in-flight job; emits JOB_CANCELLED if the job is still active. */
  cancel(jobId: string): void;
  setAuxiliaryContext?(ctx: IRmanOracleContext | null): void;
}
