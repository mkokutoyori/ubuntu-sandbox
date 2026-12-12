import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';

const DEBUG_OFF_TYPES = 'DUPLICATE, IDR, IO, MISC, PLSQL, RECOVERY, RESTORE, RESYNC, RPC, SQL, TSPITR, STBYSYNC';

export class ScriptFileCommand implements IRmanCommand<string[]> {
  readonly name = 'SCRIPT FILE';

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const path = (args[0] ?? '').trim();
    if (cmdCtx.ctx.vfs.fileExists(path)) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `@${path}`));
    return err(rmanStack(RMAN_ERRORS.RMAN_00558, RMAN_ERRORS.RMAN_01006, rmanMessage(RMAN_ERRORS.RMAN_00556, path)));
  }
}

export class SendCommand implements IRmanCommand<string[]> {
  readonly name = 'SEND';

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if ((cmdCtx.userChannels?.size ?? 0) > 0) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `send ${args.join(' ')}`));
    return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'send', formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_06422));
  }
}

export class DebugOffCommand implements IRmanCommand<string[]> {
  readonly name = 'DEBUG';

  execute(): Result<string[], RmanError> {
    return ok([`Debugging set to level=0[HIGHEST], types=${DEBUG_OFF_TYPES}`]);
  }
}
