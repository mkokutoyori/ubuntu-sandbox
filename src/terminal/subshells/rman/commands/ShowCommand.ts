/**
 * ShowCommand — SHOW ALL. Synchronous render of session configuration.
 */

import { ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { configurationLines, type ConfiguredScope } from '../core/configurationLines';
import { RMAN_ERRORS, rmanMessage } from '../core/RmanMessages';

export type ShowScope = 'ALL' | ConfiguredScope;

const NO_PARAMETERS = 'RMAN configuration has no stored or default parameters';

export class ShowCommand implements IRmanCommand<string[]> {
  readonly name = 'SHOW';

  constructor(private readonly scope: ShowScope = 'ALL') {}

  execute(_args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, userChannels } = cmdCtx;

    const header = `RMAN configuration parameters for database with db_unique_name ${ctx.dbName} are:`;
    if (this.scope === 'CHANNEL') {
      const channelLines = configurationLines(cmdCtx).filter(entry => entry.scope === 'CHANNEL').map(entry => entry.text);
      const lines: string[] = [header, ...(channelLines.length === 0 && !(userChannels && userChannels.size > 0) ? [NO_PARAMETERS] : channelLines)];
      if (userChannels && userChannels.size > 0) {
        for (const [alias, h] of userChannels.entries()) {
          lines.push(`allocated channel: ${alias} (SID=${h.sid}, type=${h.deviceType})`);
        }
      }
      lines.push('');
      return ok(lines);
    }

    const entries = configurationLines(cmdCtx, this.scope === 'DEVICE_TYPE');
    if (this.scope !== 'ALL') {
      const matching = entries.filter(entry => entry.scope === this.scope).map(entry => entry.text);
      const snapshot = cmdCtx.config?.snapshot();
      if (this.scope === 'DEVICE_TYPE' && snapshot?.tapeDevice != null && snapshot.tapeDevice.parallelism > 1 && !snapshot.parallelismWarningShown) {
        cmdCtx.config?.markParallelismWarningShown();
        const tapeAt = matching.findIndex(text => text.startsWith("CONFIGURE DEVICE TYPE 'SBT_TAPE'"));
        matching.splice(tapeAt + 1, 0, rmanMessage(RMAN_ERRORS.RMAN_06908), rmanMessage(RMAN_ERRORS.RMAN_06909));
      }
      return ok([header, ...(matching.length === 0 ? [NO_PARAMETERS] : matching), '']);
    }
    return ok([
      header,
      ...entries.map(entry => entry.text),
      '',
    ]);
  }
}
