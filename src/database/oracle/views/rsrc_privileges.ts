import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { ViewContext } from './types';
import { RESOURCE_MANAGER_PRIVILEGE } from '../resource/ConsumerGroupPrivileges';

const GROUP_COLUMNS: readonly ColumnSpec[] = [
  ['GRANTEE', 'str'], ['GRANTED_GROUP', 'str'], ['GRANT_OPTION', 'str', 3], ['INITIAL_GROUP', 'str', 3],
];
const SYSTEM_COLUMNS: readonly ColumnSpec[] = [['GRANTEE', 'str'], ['PRIVILEGE', 'str', 40], ['ADMIN_OPTION', 'str', 3]];

const yesNo = (value: boolean): string => (value ? 'YES' : 'NO');

function groupPrivileges({ instance }: ViewContext) {
  const rm = instance.resourceManager;
  return rm.switchGrantsHeld().map(({ grantee, group, grantOption }) => ({
    GRANTEE: grantee, GRANTED_GROUP: group, GRANT_OPTION: yesNo(grantOption), INITIAL_GROUP: yesNo(rm.initialConsumerGroup(grantee) === group),
  }));
}

function systemPrivileges({ catalog }: ViewContext) {
  return catalog.getSysPrivilegeGrants().filter(({ privilege }) => privilege === RESOURCE_MANAGER_PRIVILEGE)
    .map(({ grantee, privilege, grantable }) => ({ GRANTEE: grantee, PRIVILEGE: privilege, ADMIN_OPTION: yesNo(grantable) }));
}

registerView({
  name: 'DBA_RSRC_CONSUMER_GROUP_PRIVS',
  comment: 'Switch privileges for consumer groups',
  query: context => queryResult(columnsOf(GROUP_COLUMNS), rowsOf(GROUP_COLUMNS, groupPrivileges(context))),
});

registerView({
  name: 'USER_RSRC_CONSUMER_GROUP_PRIVS',
  comment: 'Switch privileges for consumer groups for the user',
  query: context => queryResult(columnsOf(GROUP_COLUMNS.slice(1)), rowsOf(GROUP_COLUMNS.slice(1), groupPrivileges(context).filter(({ GRANTEE }) => GRANTEE === context.currentUser))),
});

registerView({
  name: 'DBA_RSRC_MANAGER_SYSTEM_PRIVS',
  comment: 'system privileges for the resource manager',
  query: context => queryResult(columnsOf(SYSTEM_COLUMNS), rowsOf(SYSTEM_COLUMNS, systemPrivileges(context))),
});

registerView({
  name: 'USER_RSRC_MANAGER_SYSTEM_PRIVS',
  comment: 'system privileges for the resource manager for the user',
  query: context => queryResult(columnsOf(SYSTEM_COLUMNS.slice(1)), rowsOf(SYSTEM_COLUMNS.slice(1), systemPrivileges(context).filter(({ GRANTEE }) => GRANTEE === context.currentUser))),
});
