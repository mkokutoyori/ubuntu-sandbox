import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { ViewContext } from './types';
import type { UnusedRow, UsedRow } from '../security/PrivilegeCaptureManager';

type Cell = string | number | null;

const grantPath = (path: readonly string[]): string => `GRANT_PATH(${path.map(p => `'${p}'`).join(', ')})`;

const used = ({ catalog }: ViewContext): Array<{ capture: string; runName: string | null; row: UsedRow }> =>
  catalog.privilegeCapture.getResults().flatMap(r => r.used.map(row => ({ capture: r.capture, runName: r.runName, row })));

const unused = ({ catalog }: ViewContext): Array<{ capture: string; runName: string | null; row: UnusedRow }> =>
  catalog.privilegeCapture.getResults().flatMap(r => r.unused.map(row => ({ capture: r.capture, runName: r.runName, row })));

const USED_HEAD: ColumnMeta[] = [col.str('CAPTURE', 128), col.num('SEQUENCE'), col.str('OS_USER', 128), col.str('USERHOST', 128), col.str('MODULE', 64), col.str('USERNAME', 128)];

const usedHead = (c: { capture: string; row: UsedRow }): Cell[] => [c.capture, c.row.sequence, c.row.osUser, c.row.userHost, c.row.module, c.row.user];

function usedView(name: string, comment: string, columns: ColumnMeta[], pick: (row: UsedRow) => boolean, cells: (c: { capture: string; runName: string | null; row: UsedRow }) => Cell[]): void {
  registerView({
    name, comment,
    query: context => queryResult([...USED_HEAD, ...columns], used(context).filter(c => pick(c.row)).map(c => [...usedHead(c), ...cells(c)])),
  });
}

const isSys = (r: UsedRow): boolean => r.sysPriv !== null;
const isObj = (r: UsedRow): boolean => r.objPriv !== null;

usedView('DBA_USED_SYSPRIVS', 'System privileges used during privilege capture',
  [col.str('USED_ROLE', 128), col.str('SYS_PRIV', 40), col.num('ADMIN_OPTION'), col.str('RUN_NAME', 128)], isSys,
  c => [c.row.usedRole, c.row.sysPriv, c.row.adminOption ? 1 : 0, c.runName]);

usedView('DBA_USED_SYSPRIVS_PATH', 'System privileges used during privilege capture, with the grant path',
  [col.str('USED_ROLE', 128), col.str('SYS_PRIV', 40), col.num('ADMIN_OPTION'), col.str('PATH', 64), col.str('RUN_NAME', 128)], isSys,
  c => [c.row.usedRole, c.row.sysPriv, c.row.adminOption ? 1 : 0, grantPath(c.row.path), c.runName]);

const OBJ_COLUMNS = [col.str('USED_ROLE', 128), col.str('OBJ_PRIV', 40), col.str('OBJECT_OWNER', 128), col.str('OBJECT_NAME', 128), col.str('OBJECT_TYPE', 23), col.str('COLUMN_NAME', 128), col.num('GRANT_OPTION')];

usedView('DBA_USED_OBJPRIVS', 'Object privileges used during privilege capture',
  [...OBJ_COLUMNS, col.str('RUN_NAME', 128)], isObj,
  c => [c.row.usedRole, c.row.objPriv, c.row.objectOwner, c.row.objectName, c.row.objectType, null, c.row.adminOption ? 1 : 0, c.runName]);

usedView('DBA_USED_OBJPRIVS_PATH', 'Object privileges used during privilege capture, with the grant path',
  [...OBJ_COLUMNS, col.str('PATH', 64), col.str('RUN_NAME', 128)], isObj,
  c => [c.row.usedRole, c.row.objPriv, c.row.objectOwner, c.row.objectName, c.row.objectType, null, c.row.adminOption ? 1 : 0, grantPath(c.row.path), c.runName]);

usedView('DBA_USED_USERPRIVS', 'User privileges used during privilege capture',
  [col.str('USED_ROLE', 128), col.str('USER_PRIV', 25), col.str('ONUSER', 128), col.num('GRANT_OPTION'), col.str('RUN_NAME', 128)], () => false,
  () => []);

usedView('DBA_USED_USERPRIVS_PATH', 'User privileges used during privilege capture, with the grant path',
  [col.str('USED_ROLE', 128), col.str('USER_PRIV', 25), col.str('ONUSER', 128), col.num('GRANT_OPTION'), col.str('PATH', 64), col.str('RUN_NAME', 128)], () => false,
  () => []);

usedView('DBA_USED_PUBPRIVS', 'Privileges used through PUBLIC during privilege capture',
  [col.str('SYS_PRIV', 40), col.str('SCH_PRIV', 40), col.str('OBJ_PRIV', 40), col.str('OBJECT_OWNER', 128), col.str('OBJECT_NAME', 128), col.str('OBJECT_TYPE', 23), col.num('OPTION$'), col.str('RUN_NAME', 128)],
  r => r.usedRole === 'PUBLIC',
  c => [c.row.sysPriv, null, c.row.objPriv, c.row.objectOwner, c.row.objectName, c.row.objectType, c.row.adminOption ? 1 : 0, c.runName]);

usedView('DBA_USED_PRIVS', 'Privileges used during privilege capture',
  [col.str('USED_ROLE', 128), col.str('SYS_PRIV', 40), col.str('SCH_PRIV', 40), col.str('OBJ_PRIV', 40), col.str('USER_PRIV', 25), col.str('OBJECT_OWNER', 128), col.str('OBJECT_NAME', 128), col.str('OBJECT_TYPE', 23), col.str('COLUMN_NAME', 128), col.num('OPTION$'), col.str('PATH', 64), col.str('RUN_NAME', 128)],
  () => true,
  c => [c.row.usedRole, c.row.sysPriv, null, c.row.objPriv, null, c.row.objectOwner, c.row.objectName, c.row.objectType, null, c.row.adminOption ? 1 : 0, grantPath(c.row.path), c.runName]);

const distinctRows = (rows: readonly Cell[][]): Cell[][] => [...new Map(rows.map(row => [JSON.stringify(row), row])).values()];

const UNUSED_HEAD: ColumnMeta[] = [col.str('CAPTURE', 128), col.str('USERNAME', 128), col.str('ROLENAME', 128)];

function unusedView(name: string, comment: string, columns: ColumnMeta[], pick: (row: UnusedRow) => boolean, cells: (c: { runName: string | null; row: UnusedRow }) => Cell[]): void {
  registerView({
    name, comment,
    query: context => queryResult([...UNUSED_HEAD, ...columns], distinctRows(unused(context).filter(c => pick(c.row)).map(c => [c.capture, c.row.username, c.row.roleName, ...cells(c)]))),
  });
}

const isUnusedSys = (r: UnusedRow): boolean => r.sysPriv !== null;
const isUnusedObj = (r: UnusedRow): boolean => r.objPriv !== null;

unusedView('DBA_UNUSED_SYSPRIVS', 'System privileges granted but not used during privilege capture',
  [col.str('SYS_PRIV', 40), col.num('ADMIN_OPTION'), col.str('RUN_NAME', 128)], isUnusedSys,
  c => [c.row.sysPriv, c.row.adminOption ? 1 : 0, c.runName]);

unusedView('DBA_UNUSED_SYSPRIVS_PATH', 'System privileges granted but not used, with the grant path',
  [col.str('SYS_PRIV', 40), col.num('ADMIN_OPTION'), col.str('PATH', 64), col.str('RUN_NAME', 128)], isUnusedSys,
  c => [c.row.sysPriv, c.row.adminOption ? 1 : 0, grantPath(c.row.path), c.runName]);

const UNUSED_OBJ_COLUMNS = [col.str('OBJ_PRIV', 40), col.str('OBJECT_OWNER', 128), col.str('OBJECT_NAME', 128), col.str('OBJECT_TYPE', 23), col.str('COLUMN_NAME', 128), col.num('GRANT_OPTION')];

unusedView('DBA_UNUSED_OBJPRIVS', 'Object privileges granted but not used during privilege capture',
  [...UNUSED_OBJ_COLUMNS, col.str('RUN_NAME', 128)], isUnusedObj,
  c => [c.row.objPriv, c.row.objectOwner, c.row.objectName, c.row.objectType, null, c.row.adminOption ? 1 : 0, c.runName]);

unusedView('DBA_UNUSED_OBJPRIVS_PATH', 'Object privileges granted but not used, with the grant path',
  [...UNUSED_OBJ_COLUMNS, col.str('PATH', 64), col.str('RUN_NAME', 128)], isUnusedObj,
  c => [c.row.objPriv, c.row.objectOwner, c.row.objectName, c.row.objectType, null, c.row.adminOption ? 1 : 0, grantPath(c.row.path), c.runName]);

unusedView('DBA_UNUSED_USERPRIVS', 'User privileges granted but not used during privilege capture',
  [col.str('USER_PRIV', 25), col.str('ONUSER', 128), col.num('GRANT_OPTION'), col.str('RUN_NAME', 128)], () => false, () => []);

unusedView('DBA_UNUSED_PRIVS', 'Privileges granted but not used during privilege capture',
  [col.str('SYS_PRIV', 40), col.str('SCH_PRIV', 40), col.str('OBJ_PRIV', 40), col.str('USER_PRIV', 25), col.str('OBJECT_OWNER', 128), col.str('OBJECT_NAME', 128), col.str('OBJECT_TYPE', 23), col.str('COLUMN_NAME', 128), col.num('OPTION$'), col.str('PATH', 64), col.str('RUN_NAME', 128)],
  () => true,
  c => [c.row.sysPriv, null, c.row.objPriv, null, c.row.objectOwner, c.row.objectName, c.row.objectType, null, c.row.adminOption ? 1 : 0, grantPath(c.row.path), c.runName]);

registerView({
  name: 'DBA_PRIV_CAPTURES',
  comment: 'Privilege capture jobs',
  query({ catalog }) {
    const roleId = (name: string): number => catalog.getAllRoles().findIndex(r => r.name === name) + 1;
    return queryResult(
      [col.str('NAME', 128), col.str('DESCRIPTION', 1024), col.str('TYPE', 16), col.str('ENABLED', 1), col.str('ROLES', 4000), col.str('CONTEXT', 4000), col.str('RUN_NAME', 128)],
      catalog.privilegeCapture.getCaptures().map(c => [
        c.name, c.description === '' ? null : c.description, c.type, c.enabled ? 'Y' : 'N',
        c.roles.length === 0 ? null : `ROLE_ID_LIST(${c.roles.map(roleId).join(', ')})`, c.condition, c.runName,
      ]),
    );
  },
});
