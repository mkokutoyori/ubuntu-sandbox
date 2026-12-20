/**
 * V$BGPROCESS — directory of every known background process.
 *
 * Catalogue + status. The catalogue is the union of process names that
 * a 19c instance can start (we include the common ones); the STATUS
 * column is set from the live background processes maintained by
 * OracleInstance, which are driven by
 * `oracle.instance.background-process-started/stopped` events.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { BACKGROUND_PROCESS_DESCRIPTIONS } from '../OracleConfig';

registerView({
  name: 'V$BGPROCESS',
  comment: 'Catalogue of background processes',
  query({ instance }) {
    const live = new Map<string, number>();
    for (const p of instance.getBackgroundProcesses()) live.set(p.name, p.pid);
    const known = new Set<string>([...Object.keys(BACKGROUND_PROCESS_DESCRIPTIONS), ...live.keys()]);
    return queryResult(
      [
        col.num('PADDR'),
        col.num('PSERIAL#'),
        col.str('NAME', 5),
        col.str('DESCRIPTION', 64),
        col.str('ERROR', 1),
      ],
      [...known].map(name => {
        const pid = live.get(name);
        return [pid ?? 0, pid ?? 0, name, BACKGROUND_PROCESS_DESCRIPTIONS[name] ?? '', pid ? 'Y' : 'N'];
      })
    );
  },
});
