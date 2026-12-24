/**
 * RecoverCommand — RECOVER granularity.
 *
 *   RECOVER DATABASE [UNTIL (SCN <n> | TIME '<date>' | CANCEL)]
 *   RECOVER TABLESPACE <name>
 *   RECOVER DATAFILE  <n>
 *
 * Dispatcher captures:
 *   args[0] = scope (DATABASE | TABLESPACE | DATAFILE)
 *   args[1] = scope arg (name or fileNo) — only for TABLESPACE/DATAFILE
 *   args[N] = trailing text (UNTIL ...)
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { parseUntilClause } from './untilClause';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';

interface RecoverOpts {
  untilScn?: number;
  untilTime?: string;
  untilCancel?: boolean;
  tablespace?: string;
  fileNo?: ReadonlyArray<number>;
  noRedo?: boolean;
  preview?: boolean;
  untilRestorePoint?: string;
}

export class RecoverCommand implements IRmanCommand<void> {
  readonly name = 'RECOVER';

  execute(args: string[], { engine, setUntil, ctx }: RmanCommandContext): Result<void, RmanError> {
    const scope = (args[0] ?? 'DATABASE').toUpperCase();
    const trailing = (scope === 'DATABASE' ? args[1] : args[2]) ?? '';
    const opts: RecoverOpts = {};
    // Inherit any SET UNTIL TIME/SCN that ran earlier in the same RUN block.
    if (setUntil?.untilTime) opts.untilTime = setUntil.untilTime;
    if (setUntil?.untilScn !== undefined) opts.untilScn = setUntil.untilScn;
    if (setUntil?.untilRestorePoint !== undefined) opts.untilRestorePoint = setUntil.untilRestorePoint;

    if (scope === 'TABLESPACE') {
      const ts = (args[1] ?? '').toUpperCase().replace(/\s+/g, '');
      if (!ts) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_TABLESPACE));
      opts.tablespace = ts;
    } else if (scope === 'DATAFILE') {
      const numbers = (args[1] ?? '').split(',').map(part => Number(part.trim()));
      if (numbers.length === 0 || !numbers.every(Number.isFinite)) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_DATAFILE));
      }
      opts.fileNo = numbers;
    } else if (scope !== 'DATABASE') {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_SCOPE, scope));
    }

    if (/^PREVIEW$/i.test(trailing.trim())) opts.preview = true;
    else if (scope === 'DATABASE' && /^NOREDO$/i.test(trailing.trim())) opts.noRedo = true;
    else if (trailing.trim()) {
      const until = parseUntilClause(trailing, ctx);
      if (until.ok === false) return until;
      if (until.value !== null) Object.assign(opts, until.value);
      else if (scope === 'DATABASE') return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_CLAUSE, trailing));
    }

    return engine.run(JobBuilder.recoverDatabase(opts));
  }
}
