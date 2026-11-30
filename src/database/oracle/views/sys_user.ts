import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { findView, registerView } from './registry';

const ACCOUNT_STATUS_CODE: Readonly<Record<string, number>> = {
  OPEN: 0, EXPIRED: 1, 'EXPIRED(GRACE)': 2, 'LOCKED(TIMED)': 4, LOCKED: 8, 'EXPIRED & LOCKED': 9,
};

const COLUMNS: ReadonlyArray<readonly [string, 'n' | 's' | 'd', number]> = [
  ['USER#', 'n', 0], ['NAME', 's', 128], ['TYPE#', 'n', 0], ['PASSWORD', 's', 4000], ['DATATS#', 'n', 0], ['TEMPTS#', 'n', 0],
  ['CTIME', 'd', 0], ['PTIME', 'd', 0], ['EXPTIME', 'd', 0], ['LTIME', 'd', 0], ['RESOURCE$', 'n', 0], ['AUDIT$', 's', 38],
  ['DEFROLE', 'n', 0], ['DEFGRP#', 'n', 0], ['DEFGRP_SEQ#', 'n', 0], ['ASTATUS', 'n', 0], ['LCOUNT', 'n', 0],
  ['DEFSCHCLASS', 's', 128], ['EXT_USERNAME', 's', 4000], ['SPARE1', 'n', 0], ['SPARE2', 'n', 0], ['SPARE3', 'n', 0],
  ['SPARE4', 's', 1000], ['SPARE5', 's', 1000], ['SPARE6', 'd', 0], ['SPARE7', 's', 4000], ['SPARE8', 's', 4000],
  ['SPARE9', 'n', 0], ['SPARE10', 'n', 0], ['SPARE11', 'd', 0], ['SPARE12', 'n', 0], ['SPARE13', 'n', 0], ['SPARE14', 'n', 0],
  ['SPARE15', 'd', 0], ['SPARE16', 's', 4000],
];

registerView({
  name: 'SYS.USER$',
  comment: 'Raw user table',
  query(context) {
    const accounts = findView('DBA_USERS')!.query(context);
    const at = (name: string): number => accounts.columns.findIndex(c => c.name === name);
    const engine = context.catalog.getSecurityEngine();
    const tracker = (engine as unknown as { loginTracker?: { getFailedCount?: (user: string) => number } } | null)?.loginTracker;
    const columns = COLUMNS.map(([name, kind, size]) => ({
      name, dataType: kind === 'n' ? oracleNumber(22) : kind === 'd' ? oracleDate() : oracleVarchar2(size),
    }));
    const rows = accounts.rows.map(account => {
      const row: (string | number | null)[] = new Array(COLUMNS.length).fill(null);
      const set = (name: string, value: string | number | null): void => { row[COLUMNS.findIndex(c => c[0] === name)] = value; };
      const username = String(account[at('USERNAME')]);
      set('USER#', Number(account[at('USER_ID')]));
      set('NAME', username);
      set('TYPE#', 1);
      set('CTIME', account[at('CREATED')] as string | null);
      set('PTIME', account[at('PASSWORD_CHANGE_DATE')] as string | null);
      set('EXPTIME', account[at('EXPIRY_DATE')] as string | null);
      set('LTIME', account[at('LOCK_DATE')] as string | null);
      set('ASTATUS', ACCOUNT_STATUS_CODE[String(account[at('ACCOUNT_STATUS')])] ?? 0);
      set('LCOUNT', tracker?.getFailedCount?.(username) ?? 0);
      const verifiers = context.catalog.getStoredVerifiers(username);
      set('PASSWORD', verifiers?.password ?? '');
      set('SPARE4', verifiers?.spare4 ?? '');
      set('EXT_USERNAME', account[at('EXTERNAL_NAME')] as string | null);
      return row;
    });
    return queryResult(columns, rows);
  },
});
