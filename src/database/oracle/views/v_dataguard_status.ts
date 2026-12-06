

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { hostNowDate } from '../time/OracleHostClock';

registerView({
  name: 'V$DATAGUARD_STATUS',
  comment: 'Data Guard runtime status messages',
  query({ instance }) {
    const dg = instance.dataGuard;
    const rows: (string | number | null)[][] = [
      ['Log Transport Services', 'Informational', 0, 1, 0, 'NO', hostNowDate().toISOString(),
        `Configuration ${dg.configurationName} (${dg.protectionMode})`, 1],
    ];
    dg.getStandbys().forEach((s, i) => {
      rows.push(['Log Apply Services', 'Informational', s.destId, i + 2, 0, 'NO', hostNowDate().toISOString(),
        `${s.dbUniqueName} apply=${s.applyMode} transport=${s.transportMode}`, 1]);
    });
    return queryResult(
      [
        col.str('FACILITY', 24),
        col.str('SEVERITY', 13),
        col.num('DEST_ID'),
        col.num('MESSAGE_NUM'),
        col.num('ERROR_CODE'),
        col.str('CALLOUT', 3),
        col.date('TIMESTAMP'),
        col.str('MESSAGE', 256),
        col.num('CON_ID'),
      ],
      rows,
    );
  },
});
