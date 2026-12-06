/**
 * V$SGA — SGA memory areas, from the live instance SGA info.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { col } from './_columns';
import { registerView } from './registry';

registerView({
  name: 'V$SGA',
  comment: 'SGA memory areas',
  query({ instance }) {
    return queryResult(
      [col.str('NAME', 20), col.num('VALUE', 22), col.num('CON_ID', 22)],
      instance.getSgaAreas().map(area => [area.name, area.bytes, 0]),
    );
  },
});
