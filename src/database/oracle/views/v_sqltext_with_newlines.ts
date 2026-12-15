import { registerView } from './registry';
import { sqlTextPieces } from './v_sqltext';

registerView({
  name: 'V$SQLTEXT_WITH_NEWLINES',
  comment: 'Text of SQL statements in the shared pool, newlines and tabs kept',
  query: ({ runtime }) => sqlTextPieces(runtime, text => text),
});
