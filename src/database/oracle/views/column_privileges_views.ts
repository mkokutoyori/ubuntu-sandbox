import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

interface ColumnGrant {
  grantee: string; grantor: string; objectSchema: string; objectName: string;
  columnName: string; privilege: string; grantable: boolean;
}

type Cell = string;
type Layout = ReadonlyArray<'GRANTOR' | 'GRANTEE' | 'OWNER' | 'TABLE_SCHEMA' | 'TABLE_NAME' | 'COLUMN_NAME' | 'PRIVILEGE' | 'GRANTABLE' | 'COMMON' | 'INHERITED'>;

function cellOf(layoutColumn: Layout[number], g: ColumnGrant): Cell {
  switch (layoutColumn) {
    case 'GRANTOR': return g.grantor;
    case 'GRANTEE': return g.grantee;
    case 'OWNER': case 'TABLE_SCHEMA': return g.objectSchema;
    case 'TABLE_NAME': return g.objectName;
    case 'COLUMN_NAME': return g.columnName;
    case 'PRIVILEGE': return g.privilege;
    case 'GRANTABLE': return g.grantable ? 'YES' : 'NO';
    default: return 'NO';
  }
}

function widthOf(layoutColumn: Layout[number]): number {
  return layoutColumn === 'PRIVILEGE' ? 40 : layoutColumn === 'GRANTABLE' || layoutColumn === 'COMMON' || layoutColumn === 'INHERITED' ? 3 : 128;
}

function register(name: string, comment: string, layout: Layout, visible: (g: ColumnGrant, user: string) => boolean): void {
  registerView({
    name,
    comment,
    query({ catalog, currentUser }) {
      const user = currentUser.toUpperCase();
      const grants = catalog.getColumnPrivileges().filter(g => visible(g, user));
      return queryResult(
        layout.map(c => col.str(c, widthOf(c))),
        grants.map(g => layout.map(c => cellOf(c, g))),
      );
    },
  });
}

const OWNER_LAYOUT: Layout = ['GRANTEE', 'OWNER', 'TABLE_NAME', 'COLUMN_NAME', 'GRANTOR', 'PRIVILEGE', 'GRANTABLE', 'COMMON', 'INHERITED'];
const involvesUser = (g: ColumnGrant, user: string): boolean => g.grantee === user || g.grantor === user || g.objectSchema === user;
const receivedBy = (g: ColumnGrant, user: string): boolean => g.grantee === user || g.grantee === 'PUBLIC';

register('USER_COL_PRIVS', 'Grants on columns for which the user is the owner, grantor or grantee', OWNER_LAYOUT, involvesUser);
register('USER_COL_PRIVS_MADE', 'All grants on columns of objects owned by the user', ['GRANTEE', 'TABLE_NAME', 'COLUMN_NAME', 'GRANTOR', 'PRIVILEGE', 'GRANTABLE', 'COMMON', 'INHERITED'], (g, user) => g.objectSchema === user || g.grantor === user);
register('USER_COL_PRIVS_RECD', 'Grants on columns for which the user is the grantee', ['OWNER', 'TABLE_NAME', 'COLUMN_NAME', 'GRANTOR', 'PRIVILEGE', 'GRANTABLE', 'COMMON', 'INHERITED'], (g, user) => g.grantee === user);
register('ALL_COL_PRIVS', 'Grants on columns for which the user or PUBLIC is the grantee, or the user is the grantor or owner', ['GRANTOR', 'GRANTEE', 'TABLE_SCHEMA', 'TABLE_NAME', 'COLUMN_NAME', 'PRIVILEGE', 'GRANTABLE', 'COMMON', 'INHERITED'], (g, user) => receivedBy(g, user) || g.grantor === user || g.objectSchema === user);
register('ALL_COL_PRIVS_MADE', 'Listing of all column grants made by the user or on the user objects', OWNER_LAYOUT, (g, user) => g.grantor === user || g.objectSchema === user);
register('ALL_COL_PRIVS_RECD', 'Listing of all column grants for which the user or PUBLIC is the grantee', OWNER_LAYOUT, receivedBy);
