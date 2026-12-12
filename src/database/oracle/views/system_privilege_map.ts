import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { SYSTEM_PRIVILEGE_MAP } from '../security/systemPrivileges';

registerView({
  name: 'SYSTEM_PRIVILEGE_MAP',
  comment: 'Description table for privilege type codes. Maps privilege type numbers to type names',
  query() {
    return queryResult(
      [col.num('PRIVILEGE'), col.str('NAME', 40), col.num('PROPERTY')],
      SYSTEM_PRIVILEGE_MAP.map(([id, name, property]) => [id, name, property]),
    );
  },
});
