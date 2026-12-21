import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$SGA_CURRENT_RESIZE_OPS',
  comment: 'In-flight SGA resize operations',
  query() {
    return queryResult(
      [
        col.str('COMPONENT', 64), col.str('OPER_TYPE', 13), col.str('OPER_MODE', 9), col.str('PARAMETER', 80),
        col.num('INITIAL_SIZE'), col.num('TARGET_SIZE'), col.num('CURRENT_SIZE'), col.date('START_TIME'), col.date('LAST_UPDATE_TIME'),
      ],
      [],
    );
  },
});
