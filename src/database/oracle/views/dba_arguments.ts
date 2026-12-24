/**
 * DBA_ARGUMENTS — argument metadata of stored procedures, functions and package members.
 * A function lists its return value first (POSITION 0, no name, IN_OUT OUT).
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { col } from './_columns';

const IN_OUT: Record<string, string> = { IN: 'IN', OUT: 'OUT', 'IN OUT': 'IN/OUT' };

registerView({
  name: 'DBA_ARGUMENTS',
  comment: 'PL/SQL argument metadata',
  query({ catalog }) {
    const objectIds = new Map(catalog.enumerateObjects().map(o => [`${o.owner}.${o.name}.${o.type}`, o.objectId]));
    const rows: (string | number | null)[][] = [];
    const emit = (owner: string, objectName: string, packageName: string | null, objectId: number | null, overload: number | null, subprogramId: number,
      returnType: string | undefined, params: Array<{ name: string; mode: string; dataType: string; defaulted: boolean }>): void => {
      const build = (argument: string | null, position: number, sequence: number, dataType: string, inOut: string, defaulted: boolean): (string | number | null)[] => [
        owner, objectName, packageName, objectId, overload, subprogramId, argument, position, sequence, 0, dataType.replace(/\(.*$/, ''), defaulted ? 'Y' : 'N', null, null, inOut,
        null, null, null, null, null, null, null, null, null, null, null, null, null, '1',
      ];
      let sequence = 1;
      if (returnType !== undefined) rows.push(build(null, 0, sequence++, returnType, 'OUT', false));
      params.forEach((p, index) => rows.push(build(p.name, index + 1, sequence++, p.dataType, IN_OUT[p.mode] ?? p.mode, p.defaulted)));
    };
    for (const u of catalog.getStoredUnits()) {
      if (u.type !== 'PROCEDURE' && u.type !== 'FUNCTION') continue;
      emit(u.schema, u.name, null, objectIds.get(`${u.schema}.${u.name}.${u.type}`) ?? null, null, 1, u.type === 'FUNCTION' ? (u.returnType ?? 'VARCHAR2') : undefined,
        u.parameters.map(p => ({ name: p.name, mode: p.mode, dataType: p.dataType, defaulted: p.defaultValue !== undefined })));
    }
    for (const m of catalog.getPackageMembers()) {
      emit(m.schema, m.member, m.pkg, objectIds.get(`${m.schema}.${m.pkg}.PACKAGE`) ?? null, m.overload, m.subprogramId, m.kind === 'FUNCTION' ? (m.returnType ?? 'VARCHAR2') : undefined, m.params);
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_NAME', dataType: oracleVarchar2(128) },
        { name: 'PACKAGE_NAME', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_ID', dataType: oracleNumber() },
        { name: 'OVERLOAD', dataType: oracleVarchar2(40) },
        { name: 'SUBPROGRAM_ID', dataType: oracleNumber() },
        { name: 'ARGUMENT_NAME', dataType: oracleVarchar2(128) },
        { name: 'POSITION', dataType: oracleNumber() },
        { name: 'SEQUENCE', dataType: oracleNumber() },
        { name: 'DATA_LEVEL', dataType: oracleNumber() },
        { name: 'DATA_TYPE', dataType: oracleVarchar2(30) },
        { name: 'DEFAULTED', dataType: oracleVarchar2(1) },
        col.long('DEFAULT_VALUE'),
        { name: 'DEFAULT_LENGTH', dataType: oracleNumber() },
        { name: 'IN_OUT', dataType: oracleVarchar2(9) },
        { name: 'DATA_LENGTH', dataType: oracleNumber() },
        { name: 'DATA_PRECISION', dataType: oracleNumber() },
        { name: 'DATA_SCALE', dataType: oracleNumber() },
        { name: 'RADIX', dataType: oracleNumber() },
        { name: 'CHARACTER_SET_NAME', dataType: oracleVarchar2(44) },
        { name: 'TYPE_OWNER', dataType: oracleVarchar2(128) },
        { name: 'TYPE_NAME', dataType: oracleVarchar2(128) },
        { name: 'TYPE_SUBNAME', dataType: oracleVarchar2(128) },
        { name: 'TYPE_LINK', dataType: oracleVarchar2(128) },
        { name: 'TYPE_OBJECT_TYPE', dataType: oracleVarchar2(7) },
        { name: 'PLS_TYPE', dataType: oracleVarchar2(30) },
        { name: 'CHAR_LENGTH', dataType: oracleNumber() },
        { name: 'CHAR_USED', dataType: oracleVarchar2(1) },
        { name: 'ORIGIN_CON_ID', dataType: oracleNumber() },
      ],
      rows,
    );
  },
});
