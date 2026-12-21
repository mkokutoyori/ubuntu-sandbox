import { queryResult, type ResultSet } from '../../engine/executor/ResultSet';
import { oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { buildVParameter, parameterDisplay } from './_params';
import { parameterItems } from '../ServerParameterFile';
import type { OracleInstance } from '../OracleInstance';

const OMITTED_FROM_LIST_VIEWS: ReadonlySet<string> = new Set(['DEFAULT_VALUE', 'HASH']);

export function buildVParameterList(instance: OracleInstance, sessionValues?: ReadonlyMap<string, string>, systemScope = false): ResultSet {
  const parameters = buildVParameter(instance, sessionValues, systemScope);
  const index = (name: string): number => parameters.columns.findIndex((column) => column.name === name);
  const kept = parameters.columns.map((column, position) => ({ column, position })).filter(({ column }) => !OMITTED_FROM_LIST_VIEWS.has(column.name));
  const beforeOrdinal = kept.filter(({ column }) => column.name !== 'UPDATE_COMMENT' && column.name !== 'CON_ID');
  const afterOrdinal = kept.filter(({ column }) => column.name === 'UPDATE_COMMENT' || column.name === 'CON_ID');
  const [name, value, display] = [index('NAME'), index('VALUE'), index('DISPLAY_VALUE')];
  const rows = parameters.rows.flatMap((row) => {
    const parameter = String(row[name]);
    const items = row[value] === null ? [null] : parameterItems(parameter, String(row[value]));
    return items.map((item, ordinal) => [
      ...beforeOrdinal.map(({ position }) => position === value ? item
        : position === display ? (item === null ? row[display] : parameterDisplay(parameter, item)) : row[position]),
      ordinal + 1,
      ...afterOrdinal.map(({ position }) => row[position]),
    ]);
  });
  return queryResult(
    [...beforeOrdinal.map(({ column }) => column), { name: 'ORDINAL', dataType: oracleNumber() }, ...afterOrdinal.map(({ column }) => column)],
    rows,
  );
}

registerView({
  name: 'V$PARAMETER2',
  comment: 'List-valued parameters split per element',
  query({ instance, sessionNls }) {
    return buildVParameterList(instance, sessionNls === undefined ? undefined : sessionNls.typedOverrides());
  },
});
