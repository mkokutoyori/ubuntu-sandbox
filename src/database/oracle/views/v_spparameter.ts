import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { BIG_INTEGER_PARAMETER, PARAMETER_TYPE_NAMES, bytesDisplay, parameterBytes, paramType } from './_params';
import { PARAMETER_DEFINITIONS } from '../parameterDefinitions';
import { ALL_INSTANCES, type ParameterFileEntry } from '../ServerParameterFile';

const PARAMETERS_ONLY_IN_THE_SPFILE_VIEW: ReadonlyArray<readonly [string, number]> = [
  ['asm_diskgroups', 2], ['asm_io_processes', 3], ['asm_power_limit', 3],
];

registerView({
  name: 'V$SPPARAMETER',
  comment: 'SPFILE parameters',
  query({ instance }) {
    const spfile = instance.serverParameterFile();
    const entries = spfile.entries().filter((entry) => !entry.name.startsWith('_'));
    const types = new Map<string, number>([
      ...PARAMETER_DEFINITIONS.map((definition) => [definition.name, definition.type] as const),
      ...PARAMETERS_ONLY_IN_THE_SPFILE_VIEW,
    ]);
    for (const entry of entries) if (!types.has(entry.name)) types.set(entry.name, paramType(entry.values[0] ?? '', entry.name));
    const rows: (string | number | null)[][] = [];
    for (const [name, type] of types) {
      const specified: ParameterFileEntry[] = entries.filter((entry) => entry.name === name)
        .sort((a, b) => (a.scope === ALL_INSTANCES ? -1 : 0) - (b.scope === ALL_INSTANCES ? -1 : 0));
      if (specified.length === 0) {
        rows.push([null, ALL_INSTANCES, name, PARAMETER_TYPE_NAMES[type] ?? 'string', null, null, 'FALSE', 0, null, 0]);
        continue;
      }
      for (const entry of specified) {
        entry.values.forEach((item, ordinal) => {
          const value = item === '' ? null : type === BIG_INTEGER_PARAMETER ? parameterBytes(item) : item;
          const display = value === null ? null : type === BIG_INTEGER_PARAMETER ? bytesDisplay(value) : value;
          rows.push([null, entry.scope, name, PARAMETER_TYPE_NAMES[type] ?? 'string', value, display, 'TRUE', ordinal + 1, entry.comment, 0]);
        });
      }
    }
    return queryResult(
      [
        { name: 'FAMILY', dataType: oracleVarchar2(80) },
        { name: 'SID', dataType: oracleVarchar2(80) },
        { name: 'NAME', dataType: oracleVarchar2(80) },
        { name: 'TYPE', dataType: oracleVarchar2(11) },
        { name: 'VALUE', dataType: oracleVarchar2(255) },
        { name: 'DISPLAY_VALUE', dataType: oracleVarchar2(255) },
        { name: 'ISSPECIFIED', dataType: oracleVarchar2(6) },
        { name: 'ORDINAL', dataType: oracleNumber() },
        { name: 'UPDATE_COMMENT', dataType: oracleVarchar2(255) },
        { name: 'CON_ID', dataType: oracleNumber() },
      ],
      rows,
    );
  },
});
