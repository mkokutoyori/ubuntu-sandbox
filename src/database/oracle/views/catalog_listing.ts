import { queryResult, type ResultSet } from '../../engine/executor/ResultSet';
import { col } from './_columns';
import { registerView } from './registry';
import type { ViewContext } from './types';

const CATALOG_TYPES: ReadonlySet<string> = new Set(['TABLE', 'VIEW', 'SYNONYM', 'SEQUENCE']);
const TAB_TYPES: ReadonlySet<string> = new Set(['TABLE', 'VIEW', 'SYNONYM', 'CLUSTER']);

interface ListedObject {
  readonly owner: string;
  readonly name: string;
  readonly type: string;
}

function listedObjects({ catalog }: ViewContext, types: ReadonlySet<string>): ListedObject[] {
  return [
    ...catalog.enumerateObjects().filter(object => object.subobject === null && types.has(object.type)),
    ...catalog.recycledTables().map(({ owner, name }) => ({ owner, name, type: 'TABLE' })),
  ];
}

function tableNumberInCluster({ storage }: ViewContext, owner: string, table: string): number | null {
  const cluster = storage.getTableMeta(owner, table)?.cluster;
  if (cluster === undefined) return null;
  return storage.tablesOfCluster(cluster.schema, cluster.name).findIndex(member => member.schema === owner && member.name === table) + 1;
}

registerView({
  name: 'DBA_CATALOG',
  comment: 'All database Tables, Views, Synonyms, Sequences',
  query: context => queryResult(
    [col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.str('TABLE_TYPE', 11)],
    listedObjects(context, CATALOG_TYPES).map(object => [object.owner, object.name, object.type]),
  ),
});

registerView({
  name: 'TAB',
  query: (context): ResultSet => {
    const owner = context.currentUser.toUpperCase();
    return queryResult(
      [col.str('TNAME', 128), col.str('TABTYPE', 13), col.num('CLUSTERID')],
      listedObjects(context, TAB_TYPES).filter(object => object.owner === owner)
        .map(object => [object.name, object.type, object.type === 'TABLE' ? tableNumberInCluster(context, owner, object.name) : null]),
    );
  },
});
