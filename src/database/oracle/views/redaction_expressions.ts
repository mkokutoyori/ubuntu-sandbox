import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'REDACTION_EXPRESSIONS',
  comment: 'Named Data Redaction policy expressions and the columns they apply to',
  query({ instance }) {
    const { redaction } = instance;
    const rows = redaction.getExpressions().flatMap(({ name, expression, description }) => {
      const applied = redaction.getColumns().filter(column => column.expressionName === name);
      const targets = applied.length === 0 ? [[null, null, null]] : applied.map(column => [column.objectOwner, column.objectName, column.columnName]);
      return targets.map(target => [name, expression, ...target, description]);
    });
    return queryResult(
      [
        col.str('POLICY_EXPRESSION_NAME', 256),
        col.str('EXPRESSION', 4000),
        col.str('OBJECT_OWNER', 128),
        col.str('OBJECT_NAME', 128),
        col.str('COLUMN_NAME', 128),
        col.str('POLICY_EXPRESSION_DESCRIPTION', 4000),
      ],
      rows,
    );
  },
});
