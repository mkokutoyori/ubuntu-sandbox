import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { processAddr } from './_processAddr';
import { registerView } from './registry';
import { BACKGROUND_PROCESS_DESCRIPTIONS } from '../OracleConfig';

const SLAVE_PROCESS = /^W\d{3}$/;
const NO_ERROR = 448;

registerView({
  name: 'V$BGPROCESS',
  comment: 'Catalogue of background processes',
  query({ instance }) {
    const live = new Map(instance.getBackgroundProcesses().map(process => [process.name, process.pid]));
    const known = new Set([...Object.keys(BACKGROUND_PROCESS_DESCRIPTIONS), ...live.keys()]);
    return queryResult(
      [
        col.str('PADDR', 16),
        col.num('PSERIAL#'),
        col.str('NAME', 5),
        col.str('DESCRIPTION', 64),
        col.num('ERROR'),
        col.str('TYPE', 5),
        col.str('PRIORITY', 8),
        col.num('CON_ID'),
      ],
      [...known].sort().map(name => {
        const pid = live.get(name);
        const type = SLAVE_PROCESS.test(name) ? 'SLAVE' : ' ';
        return [pid === undefined ? '00' : processAddr(pid), pid === undefined ? 0 : 1, name, BACKGROUND_PROCESS_DESCRIPTIONS[name] ?? '', NO_ERROR, type, 'TS', 0];
      })
    );
  },
});
