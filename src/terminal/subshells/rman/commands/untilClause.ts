import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';
import { parseRmanTime } from '../core/completedTime';
import { archivedLogOfSequence, inCurrentIncarnation } from '../core/archivedLogRange';
import { IncarnationLineage } from '@/database/oracle/storage/IncarnationLineage';
import { rmanNowMs } from '../core/pureUtils';
import { Scn } from '../values/Scn';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';

export interface UntilBound {
  untilScn?: number;
  untilTime?: string;
  untilCancel?: boolean;
  untilRestorePoint?: string;
}

const UNTIL = /^UNTIL\s+(SCN|TIME|SEQUENCE|CANCEL|RESTORE\s+POINT)\b\s*(.*)$/i;

export function parseUntilClause(trailing: string, ctx: IRmanOracleContext): Result<UntilBound | null, RmanError> {
  const match = UNTIL.exec(trailing.trim());
  if (match === null) return ok(null);
  const kind = match[1].toUpperCase().replace(/\s+/g, ' ');
  const rest = match[2].trim();
  if (kind === 'CANCEL') return ok({ untilCancel: true });
  if (kind === 'RESTORE POINT') {
    const name = /^(?:'([^']*)'|"([^"]*)"|([A-Za-z_][\w$#]*))/.exec(rest);
    if (name === null) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_CLAUSE, trailing));
    return ok({ untilRestorePoint: name[1] ?? name[2] ?? name[3].toUpperCase() });
  }
  if (kind === 'SCN') {
    const value = Scn.of(/^(\S+)/.exec(rest)?.[1] ?? '');
    if (value.ok === false) return value;
    return ok({ untilScn: value.value.value });
  }
  if (kind === 'TIME') {
    const quoted = /^(?:'([^']*)'|"([^"]*)")/.exec(rest);
    if (quoted === null) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_CLAUSE, trailing));
    const text = quoted[1] ?? quoted[2];
    const bound = parseRmanTime(text, rmanNowMs(ctx), ctx.hostZoneName?.());
    if (bound === null) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_CLAUSE, trailing));
    const lineage = new IncarnationLineage(ctx);
    const later = (ctx.getArchivedLogs?.() ?? [])
      .filter(log => log.firstTime !== undefined && log.firstTime > bound && lineage.holdsRedo(log))
      .sort((a, b) => a.firstScn - b.firstScn)[0];
    return ok(later === undefined ? { untilTime: text } : { untilTime: text, untilScn: later.firstScn });
  }
  const sequence = /^(\d+)(?:\s+THREAD\s+(\d+))?$/i.exec(rest);
  if (sequence === null) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_RECOVER_CLAUSE, trailing));
  const wanted = Number(sequence[1]);
  const thread = sequence[2] === undefined ? 1 : Number(sequence[2]);
  const log = archivedLogOfSequence(ctx.getArchivedLogs?.() ?? [], thread, wanted, inCurrentIncarnation(ctx));
  if (log !== undefined) return ok({ untilScn: log.firstScn });
  return ok(ctx.getCurrentScn === undefined ? {} : { untilScn: ctx.getCurrentScn() + 1 });
}
