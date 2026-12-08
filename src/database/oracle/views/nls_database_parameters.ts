/**
 * NLS_DATABASE_PARAMETERS — database-level NLS parameters.
 *
 * Reads from the instance parameter store. ALTER DATABASE … character
 * set would publish oracle.instance.parameter-changed → this view
 * updates on the next read.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { NLS_SESSION_PARAMETER_ORDER, NlsSettings } from '../nls/NlsSettings';

registerView({
  name: 'NLS_DATABASE_PARAMETERS',
  comment: 'Database-level NLS parameters',
  query({ instance }) {
    const settings = new NlsSettings();
    settings.apply('NLS_LANGUAGE', instance.getParameter('nls_language') ?? 'AMERICAN');
    settings.apply('NLS_TERRITORY', instance.getParameter('nls_territory') ?? 'AMERICA');
    const configuredDateFormat = instance.getParameter('nls_date_format');
    if (configuredDateFormat) settings.apply('NLS_DATE_FORMAT', configuredDateFormat);
    const rows: (string | null)[][] = [
      ...NLS_SESSION_PARAMETER_ORDER.slice(0, 5).map((name): (string | null)[] => [name, settings.get(name)]),
      ['NLS_CHARACTERSET', instance.getParameter('nls_characterset') ?? 'AL32UTF8'],
      ...NLS_SESSION_PARAMETER_ORDER.slice(5).map((name): (string | null)[] => [name, settings.get(name)]),
      ['NLS_NCHAR_CHARACTERSET', instance.getParameter('nls_nchar_characterset') ?? 'AL16UTF16'],
      ['NLS_RDBMS_VERSION', '19.0.0.0.0'],
    ];
    return queryResult(
      [col.str('PARAMETER', 30), col.str('VALUE', 64)],
      rows
    );
  },
});
