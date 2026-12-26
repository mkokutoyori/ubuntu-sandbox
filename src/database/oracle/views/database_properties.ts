import { DEFAULT_EDITION } from '../OracleConfig';
import { queryResult } from '../../engine/executor/ResultSet';
import { col } from './_columns';
import { findView, registerView } from './registry';

const DESCRIPTIONS: Record<string, string> = {
  NLS_LANGUAGE: 'Language', NLS_TERRITORY: 'Territory', NLS_CURRENCY: 'Local currency', NLS_ISO_CURRENCY: 'ISO currency', NLS_NUMERIC_CHARACTERS: 'Numeric characters',
  NLS_CHARACTERSET: 'Character set', NLS_CALENDAR: 'Calendar system', NLS_DATE_FORMAT: 'Date format', NLS_DATE_LANGUAGE: 'Date language', NLS_SORT: 'Linguistic definition',
  NLS_TIME_FORMAT: 'Time format', NLS_TIMESTAMP_FORMAT: 'Time stamp format', NLS_TIME_TZ_FORMAT: 'Time with timezone format', NLS_TIMESTAMP_TZ_FORMAT: 'Timestamp with timezone format',
  NLS_DUAL_CURRENCY: 'Dual currency symbol', NLS_COMP: 'NLS comparison', NLS_LENGTH_SEMANTICS: 'NLS length semantics', NLS_NCHAR_CONV_EXCP: 'NLS conversion exception',
  NLS_NCHAR_CHARACTERSET: 'NCHAR Character set', NLS_RDBMS_VERSION: 'RDBMS version for NLS parameters',
};

registerView({
  name: 'DATABASE_PROPERTIES',
  comment: 'Permanent database properties',
  query(ctx) {
    const nls = findView('NLS_DATABASE_PARAMETERS')?.query(ctx).rows ?? [];
    const rows: (string | null)[][] = [
      ['DICT.BASE', '2', 'dictionary base tables version #'],
      ['DEFAULT_TEMP_TABLESPACE', ctx.instance.getDefaultTablespace('TEMPORARY'), 'Name of default temporary tablespace'],
      ['DEFAULT_PERMANENT_TABLESPACE', ctx.instance.getDefaultTablespace('PERMANENT'), 'Name of default permanent tablespace'],
      ['DEFAULT_TBS_TYPE', 'SMALLFILE', 'Default tablespace type'],
      ['DEFAULT_EDITION', DEFAULT_EDITION, 'Name of the database default edition'],
      ['DBTIMEZONE', '+00:00', 'DB time zone'],
      ['GLOBAL_DB_NAME', `${ctx.instance.config.sid}${ctx.instance.getParameter('db_domain') ? `.${ctx.instance.getParameter('db_domain')}` : ''}`.toUpperCase(), 'Global database name'],
      ['MAX_STRING_SIZE', 'STANDARD', 'MAX_STRING_SIZE parameter used for dictionary metadata'],
      ['EXPORT_VIEWS_VERSION', '8', 'Export views revision #'],
      ...nls.map((row): (string | null)[] => [String(row[0]), row[1] === null ? null : String(row[1]), DESCRIPTIONS[String(row[0])] ?? null]),
    ];
    return queryResult([col.str('PROPERTY_NAME', 128), col.str('PROPERTY_VALUE', 4000), col.str('DESCRIPTION', 4000)], rows.sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  },
});
