import { err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';

const TARGET = /^(BEFORE\s+)?(SCN|TIME|SEQUENCE|RESTORE\s+POINT)\s+('[^']*'|"[^"]*"|\S+)(?:\s+THREAD\s+(\d+))?(?:\s+(PREVIEW|VALIDATE).*)?$/i;

export class FlashbackCommand implements IRmanCommand<void> {
  readonly name = 'FLASHBACK';

  execute(args: string[], { engine }: RmanCommandContext): Result<void, RmanError> {
    if (/^BEFORE\s+RESETLOGS$/i.test((args[0] ?? '').trim())) return engine.run(JobBuilder.flashbackDatabase({ kind: 'RESETLOGS', before: true }));
    const match = TARGET.exec((args[0] ?? '').trim());
    if (match === null) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `flashback database to ${args[0] ?? ''}`));
    const kind = match[2].toUpperCase().replace(/\s+/g, '_') as 'SCN' | 'TIME' | 'SEQUENCE' | 'RESTORE_POINT';
    const raw = match[3];
    const quoted = /^['"]/.test(raw);
    const value = quoted ? raw.slice(1, -1) : kind === 'RESTORE_POINT' ? raw.toUpperCase() : raw;
    return engine.run(JobBuilder.flashbackDatabase({
      kind, value, before: match[1] !== undefined, thread: match[4] === undefined ? undefined : Number(match[4]), preview: match[5] !== undefined,
    }));
  }
}
