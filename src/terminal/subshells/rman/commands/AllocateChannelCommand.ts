/**
 * AllocateChannelCommand — ALLOCATE CHANNEL <alias> DEVICE TYPE DISK|SBT.
 *
 * Reaches into the session's channel pool directly. The newly allocated
 * handle is renamed to the user-supplied alias (the pool emits a
 * CHANNEL_ALLOCATED event with the alias as channelId) and stored on
 * the cmdCtx.userChannels map so RELEASE CHANNEL can find it.
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { parallelismWarningLines } from '../core/maintenanceChannels';
import { rememberChannelOptions } from '../core/channelAllocation';

export class AllocateChannelCommand implements IRmanCommand<string[]> {
  readonly name = 'ALLOCATE CHANNEL';

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const alias = args[0];
    const deviceType = (args[1] ?? 'DISK').toUpperCase() as 'DISK' | 'SBT';
    if (!alias) return err(rmanFailure(RMAN_ERRORS.RMAN_00558_ALLOCATE_ALIAS));
    if (!cmdCtx.pool || !cmdCtx.userChannels) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_00558_ALLOCATE_POOL));
    }
    if (cmdCtx.userChannels.has(alias)) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'allocate', formatFailureTime(rmanWall(cmdCtx.ctx))), rmanMessage(RMAN_ERRORS.RMAN_06013, alias)));
    }
    const warning = cmdCtx.userChannels.size >= 1 && cmdCtx.parallelismWarning !== undefined ? parallelismWarningLines(cmdCtx.parallelismWarning) : [];
    const r = cmdCtx.pool.allocate(alias);
    if (!r.ok) return r as Result<string[], RmanError>;
    const handle = r.value;
    cmdCtx.userChannels.set(alias, handle);
    rememberChannelOptions(handle, args[2] ?? '');
    return ok([
      ...warning,
      `allocated channel: ${alias}`,
      `channel ${alias}: SID=${handle.sid} device type=${deviceType}`,
    ]);
  }
}
