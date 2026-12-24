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
import { parseArchivedLogRange } from '../core/archivedLogRange';
import { excludedFromWholeDatabase } from './BackupCommand';
import { parseUntilClause } from './untilClause';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';
import { rmanNowMs } from '../core/pureUtils';

export class RestoreCommand implements IRmanCommand<void> {
  readonly name = 'RESTORE';

  execute(args: string[], cmdCtx: RmanCommandContext): Result<void, RmanError> {
    const { engine, setUntil, ctx, setNewname } = cmdCtx;
    const scope = (args[0] ?? 'DATABASE').toUpperCase();
    const trailing = (scope === 'DATABASE' ? args[1] : args[2]) ?? '';
    const tagMatch = trailing.match(/\bFROM\s+TAG\s+'([^']+)'/i);
    const preview  = /\bPREVIEW\b/i.test(trailing);
    const summary  = preview && /\bPREVIEW\s+SUMMARY\b/i.test(trailing);
    const validate = /\bVALIDATE\b/i.test(trailing);
    const header   = validate && /\bVALIDATE\s+HEADER\b/i.test(trailing);
    const opts: { tag?: string; preview: boolean; summary: boolean; validate: boolean; header: boolean; untilScn?: number; untilTime?: string; untilRestorePoint?: string; oddConvertPatterns?: number; newnames?: Record<number, string> } = {
      tag: tagMatch?.[1].toUpperCase(),
      preview, summary, validate, header,
    };
    if (setUntil?.untilScn !== undefined) opts.untilScn = setUntil.untilScn;
    if (setUntil?.untilTime) opts.untilTime = setUntil.untilTime;
    if (setUntil?.untilRestorePoint !== undefined) opts.untilRestorePoint = setUntil.untilRestorePoint;
    const newnames = setNewname === undefined || setNewname.size === 0 ? undefined : Object.fromEntries(setNewname.entries());
    if (newnames !== undefined) opts.newnames = newnames;
    const until = parseUntilClause(trailing.replace(/\b(?:FROM\s+TAG\s+'[^']*'|PREVIEW(?:\s+(?:SUMMARY|RECALL))?|VALIDATE(?:\s+HEADER)?)\b/gi, '').trim(), ctx);
    if (until.ok === false) return until;
    if (until.value !== null) {
      if (until.value.untilScn !== undefined) opts.untilScn = until.value.untilScn;
      if (until.value.untilTime !== undefined) opts.untilTime = until.value.untilTime;
      if (until.value.untilRestorePoint !== undefined) opts.untilRestorePoint = until.value.untilRestorePoint;
    }

    const convert = /\bFILE_NAME_CONVERT\s+((?:(?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)\s*,?\s*)+)$/i.exec(trailing);
    if (convert !== null) {
      const patterns = [...convert[1].matchAll(/'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*/g)].length;
      if (patterns % 2 === 1) opts.oddConvertPatterns = patterns;
    }

    if (scope === 'DATABASE') {
      return engine.run(JobBuilder.withoutTablespaces(JobBuilder.restoreDatabase(opts), excludedFromWholeDatabase(cmdCtx)));
    }
    if (scope === 'TABLESPACE') {
      const ts = (args[1] ?? '').toUpperCase().replace(/\s+/g, '');
      if (!ts) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RESTORE_TABLESPACE));
      return engine.run(JobBuilder.restoreTablespace(ts, opts));
    }
    if (scope === 'DATAFILE') {
      const numbers = (args[1] ?? '').split(',').map(part => Number(part.trim()));
      if (numbers.length === 0 || !numbers.every(Number.isFinite)) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RESTORE_DATAFILE));
      }
      return engine.run(JobBuilder.restoreDatafile(numbers, opts));
    }
    return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RESTORE_SCOPE, scope));
  }
}

export class RestoreArchivelogCommand implements IRmanCommand<void> {
  readonly name = 'RESTORE ARCHIVELOG';

  execute(args: string[], { engine, ctx }: RmanCommandContext): Result<void, RmanError> {
    const flags = args.slice(1).join(' ');
    const validate = /\bVALIDATE\b/i.test(flags);
    const preview = /\bPREVIEW\b/i.test(flags);
    const range = parseArchivedLogRange(args[0] ?? 'ALL', rmanNowMs(ctx), ctx.hostZoneName?.());
    const summary = /\bPREVIEW\s+SUMMARY\b/i.test(flags);
    return engine.run(JobBuilder.restoreArchivelog({ ...range, validate, preview, summary, statement: `restore archivelog ${args.join(' ').trim()}` }));
  }
}
