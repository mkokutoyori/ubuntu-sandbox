/**
 * V$NLS_VALID_VALUES — supported NLS parameter values.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { CHARACTER_SETS, LANGUAGES, SORTS, TERRITORIES } from '../nls/NlsData';

const VALUES: Array<[string, string]> = [
  ...Object.keys(LANGUAGES).map((value): [string, string] => ['LANGUAGE', value]),
  ...Object.keys(TERRITORIES).map((value): [string, string] => ['TERRITORY', value]),
  ...CHARACTER_SETS.map((value): [string, string] => ['CHARACTERSET', value]),
  ...SORTS.map((value): [string, string] => ['SORT', value]),
];

registerView({
  name: 'V$NLS_VALID_VALUES',
  comment: 'NLS parameter valid value catalogue',
  query() {
    return queryResult(
      [col.str('PARAMETER', 64), col.str('VALUE', 64), col.str('ISDEPRECATED', 5), col.num('CON_ID')],
      VALUES.map(([p, v]) => [p, v, 'FALSE', 0])
    );
  },
});
