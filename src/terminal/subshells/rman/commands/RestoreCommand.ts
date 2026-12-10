/**
 * RestoreCommand — RESTORE granularity.
 *
 *   RESTORE DATABASE [FROM TAG '<x>'] [PREVIEW | VALIDATE]
 *   RESTORE TABLESPACE <name> [FROM TAG '<x>'] [PREVIEW | VALIDATE]
 *   RESTORE DATAFILE  <n>    [FROM TAG '<x>'] [PREVIEW | VALIDATE]
 *
 * Args:
 *   args[0] = scope keyword (DATABASE | TABLESPACE | DATAFILE)
 *   args[1] = scope argument (tablespace name or datafile number) — optional
 *   args[2] = optional trailing clauses (FROM TAG, PREVIEW, VALIDATE)
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { parseUntilClause } from './untilClause';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';

export class RestoreCommand implements IRmanCommand<void> {
  readonly name = 'RESTORE';

  execute(args: string[], { engine, setUntil, ctx }: RmanCommandContext): Result<void, RmanError> {
    const scope = (args[0] ?? 'DATABASE').toUpperCase();
    const trailing = (scope === 'DATABASE' ? args[1] : args[2]) ?? '';
    const tagMatch = trailing.match(/\bFROM\s+TAG\s+'([^']+)'/i);
    const preview  = /\bPREVIEW\b/i.test(trailing);
    const validate = /\bVALIDATE\b/i.test(trailing);
    const opts: { tag?: string; preview: boolean; validate: boolean; untilScn?: number; untilTime?: string } = {
      tag: tagMatch?.[1].toUpperCase(),
      preview, validate,
    };
    if (setUntil?.untilScn !== undefined) opts.untilScn = setUntil.untilScn;
    if (setUntil?.untilTime) opts.untilTime = setUntil.untilTime;
    const until = parseUntilClause(trailing.replace(/\b(?:FROM\s+TAG\s+'[^']*'|PREVIEW|VALIDATE)\b/gi, '').trim(), ctx);
    if (until.ok === false) return until;
    if (until.value !== null) {
      if (until.value.untilScn !== undefined) opts.untilScn = until.value.untilScn;
      if (until.value.untilTime !== undefined) opts.untilTime = until.value.untilTime;
    }

    if (scope === 'DATABASE') {
      return engine.run(JobBuilder.restoreDatabase(opts));
    }
    if (scope === 'TABLESPACE') {
      const ts = (args[1] ?? '').toUpperCase();
      if (!ts) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RESTORE_TABLESPACE));
      return engine.run(JobBuilder.restoreTablespace(ts, opts));
    }
    if (scope === 'DATAFILE') {
      const n = Number(args[1]);
      if (!Number.isFinite(n)) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RESTORE_DATAFILE));
      }
      return engine.run(JobBuilder.restoreDatafile(n, opts));
    }
    return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RESTORE_SCOPE, scope));
  }
}

export class RestoreArchivelogCommand implements IRmanCommand<void> {
  readonly name = 'RESTORE ARCHIVELOG';

  constructor(private readonly range: 'ALL' | 'SEQUENCE' | 'SCN') {}

  execute(args: string[], { engine }: RmanCommandContext): Result<void, RmanError> {
    const validate = args.some(arg => /^VALIDATE$/i.test(arg.trim()));
    const bound = this.range === 'ALL' || args[0] === undefined ? undefined : Number(args[0]);
    if (this.range === 'SEQUENCE') return engine.run(JobBuilder.restoreArchivelog({ fromSequence: bound, validate }));
    if (this.range === 'SCN') return engine.run(JobBuilder.restoreArchivelog({ fromScn: bound, validate }));
    return engine.run(JobBuilder.restoreArchivelog({ validate }));
  }
}
