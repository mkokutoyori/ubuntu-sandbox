import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_MVIEW_COMMENTS',
  comment: 'Comments on materialized views',
  query({ catalog }) {
    const comments = catalog as unknown as { getTableComment(schema: string, table: string): string | null };
    return queryResult(
      [col.str('OWNER', 128), { ...col.str('MVIEW_NAME', 128), dataType: { ...col.str('MVIEW_NAME', 128).dataType, nullable: false } }, col.str('COMMENTS', 4000)],
      catalog.getMaterializedViews().map(mv => [mv.owner, mv.name, comments.getTableComment(mv.owner, mv.name) ?? `snapshot table for snapshot ${mv.owner}.${mv.name}`]),
    );
  },
});
