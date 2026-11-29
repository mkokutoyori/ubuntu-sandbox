/**
 * ReleaseChannelCommand — RELEASE CHANNEL <alias>.
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';

export class ReleaseChannelCommand implements IRmanCommand<string[]> {
  readonly name = 'RELEASE CHANNEL';

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const alias = args[0];
    if (!alias) return err(rmanFailure(RMAN_ERRORS.RMAN_00558_RELEASE_ALIAS));
    if (!cmdCtx.pool || !cmdCtx.userChannels) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_00558_RELEASE_POOL));
    }
    const h = cmdCtx.userChannels.get(alias);
    if (!h) {
      // Idempotent: still emit a release event so subscribers can react.
      cmdCtx.bus.emit({ type: 'CHANNEL_RELEASED', channelId: alias });
      return ok([`released channel: ${alias}`]);
    }
    cmdCtx.pool.release(h);
    // Re-publish with the user alias for visibility.
    cmdCtx.bus.emit({ type: 'CHANNEL_RELEASED', channelId: alias });
    cmdCtx.userChannels.delete(alias);
    return ok([`released channel: ${alias}`]);
  }
}
