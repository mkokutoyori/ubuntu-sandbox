/**
 * ShowCommand — SHOW ALL. Synchronous render of session configuration.
 */

import { dbUniqueNameOf } from '../core/databaseRole';
import { ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { configurationLines, TAPE, type ConfiguredScope } from '../core/configurationLines';
import { RMAN_ERRORS, rmanMessage } from '../core/RmanMessages';

export type ShowScope = 'ALL' | ConfiguredScope;

const NO_PARAMETERS = 'RMAN configuration has no stored or default parameters';

const SNAPSHOT_CONTROL_FILE = /^CONFIGURE SNAPSHOT CONTROLFILE\b/;

export class ShowCommand implements IRmanCommand<string[]> {
  readonly name = 'SHOW';

  constructor(private readonly scope: ShowScope = 'ALL') {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, userChannels } = cmdCtx;

    const header = `RMAN configuration parameters for database with db_unique_name ${dbUniqueNameOf(ctx)} are:`;
    if (this.scope === 'CHANNEL') {
      const device = args[0]?.toUpperCase().replace(/^SBT$/, TAPE);
      const channelLines = configurationLines(cmdCtx).filter(entry => entry.scope === 'CHANNEL' && (device === undefined || entry.device === device)).map(entry => entry.text);
      const lines: string[] = [header, ...(channelLines.length === 0 && !(userChannels && userChannels.size > 0) ? [NO_PARAMETERS] : channelLines)];
      if (userChannels && userChannels.size > 0) {
        for (const [alias, h] of userChannels.entries()) {
          lines.push(`allocated channel: ${alias} (SID=${h.sid}, type=${h.deviceType})`);
        }
      }
      lines.push('');
      return ok(lines);
    }

    const entries = configurationLines(cmdCtx);
    if (this.scope !== 'ALL') {
      const matching = entries.filter(entry => entry.scope === this.scope).map(entry => entry.text);
      return ok([header, ...(matching.length === 0 ? [NO_PARAMETERS] : matching), '']);
    }
    return ok([
      header,
      ...entries.map(entry => entry.text).filter(text => ctx.getInstanceState?.() !== 'NOMOUNT' || !SNAPSHOT_CONTROL_FILE.test(text)),
      '',
    ]);
  }
}
