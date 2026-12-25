import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { ENUMERATED_PARAMETERS } from '../parameterValidValues';
import { parameterDefinition } from '../parameterDefinitions';

registerView({
  name: 'V$PARAMETER_VALID_VALUES',
  comment: 'Valid values of the enumerated parameters',
  query() {
    return queryResult(
      [col.num('NUM'), col.str('NAME', 64), col.num('ORDINAL'), col.str('VALUE', 255), col.str('ISDEFAULT', 64), col.num('CON_ID')],
      ENUMERATED_PARAMETERS.flatMap(({ name, values, defaultValue }) => values.map((value, index) => [
        parameterDefinition(name)?.num ?? null, name, index + 1, value, value === defaultValue ? 'TRUE' : 'FALSE', 0,
      ])),
    );
  },
});
