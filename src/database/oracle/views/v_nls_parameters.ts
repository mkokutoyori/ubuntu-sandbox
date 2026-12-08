/**
 * V$NLS_PARAMETERS — session NLS parameter values.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { col } from './_columns';
import { registerView } from './registry';
import { NlsSettings, type NlsParameterName } from '../nls/NlsSettings';

const ROWS: ReadonlyArray<NlsParameterName | readonly [string, string]> = [
  'NLS_LANGUAGE', 'NLS_TERRITORY', 'NLS_CURRENCY', 'NLS_ISO_CURRENCY', 'NLS_NUMERIC_CHARACTERS', 'NLS_CALENDAR', 'NLS_DATE_FORMAT', 'NLS_DATE_LANGUAGE',
  ['NLS_CHARACTERSET', 'AL32UTF8'], 'NLS_SORT', 'NLS_TIME_FORMAT', 'NLS_TIMESTAMP_FORMAT', 'NLS_TIME_TZ_FORMAT', 'NLS_TIMESTAMP_TZ_FORMAT', 'NLS_DUAL_CURRENCY',
  ['NLS_NCHAR_CHARACTERSET', 'AL16UTF16'], 'NLS_COMP', 'NLS_LENGTH_SEMANTICS', 'NLS_NCHAR_CONV_EXCP',
];

registerView({
  name: 'V$NLS_PARAMETERS',
  comment: 'NLS parameters',
  query({ sessionNls }) {
    const settings = sessionNls ?? new NlsSettings();
    return queryResult(
      [
        { name: 'PARAMETER', dataType: oracleVarchar2(64) },
        { name: 'VALUE', dataType: oracleVarchar2(64) },
        col.num('CON_ID'),
      ],
      ROWS.map(row => typeof row === 'string' ? [row, settings.get(row), 1] : [row[0], row[1], 1])
    );
  },
});
