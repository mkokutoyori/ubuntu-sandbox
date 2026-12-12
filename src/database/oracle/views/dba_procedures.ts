/**
 * DBA_PROCEDURES — stored procedures/functions, from the stored-units
 * provider.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';

const yesNo = (value: boolean | undefined): string => (value ? 'YES' : 'NO');

registerView({
  name: 'DBA_PROCEDURES',
  comment: 'Stored procedures and functions',
  query({ catalog, storage }) {
    const objectIds = new Map(catalog.enumerateObjects().map(o => [`${o.owner}.${o.name}.${o.type}`, o.objectId]));
    const row = (owner: string, objectName: string, procedureName: string | null, objectId: number | null, subprogramId: number, overload: number | null, objectType: string,
      attributes: { pipelined?: boolean; parallel?: boolean; deterministic?: boolean; authid?: string; resultCache?: boolean }, isFunction: boolean): (string | number | null)[] => [
      owner, objectName, procedureName, objectId, subprogramId, overload, objectType, 'NO', yesNo(attributes.pipelined), null, null, yesNo(attributes.parallel), 'NO',
      yesNo(attributes.deterministic), attributes.authid ?? 'DEFINER', yesNo(attributes.resultCache), '1', 'NO', 'NO', 'NO', null, 'NO', 'NO', 'NO',
      isFunction ? 'YES' : 'NO', isFunction ? 'NO' : 'YES',
    ];
    const standalone = catalog.getStoredUnits()
      .filter(u => (u.type === 'PROCEDURE' || u.type === 'FUNCTION') && (catalog.getCompilationErrors(u.schema, u.name, u.type)?.errors.length ?? 0) === 0)
      .map(u => row(u.schema, u.name, null, objectIds.get(`${u.schema}.${u.name}.${u.type}`) ?? null, 1, null, u.type,
        { pipelined: u.pipelined, parallel: u.parallelEnable, deterministic: u.deterministic, authid: u.authid, resultCache: u.resultCache }, u.type === 'FUNCTION'));
    const triggers = (storage.getAllTriggers?.() ?? []).map(t => row(t.schema, t.name, null, objectIds.get(`${t.schema}.${t.name}.TRIGGER`) ?? null, 1, null, 'TRIGGER', {}, false));
    const packages = new Map<string, { schema: string; pkg: string }>();
    for (const m of catalog.getPackageMembers()) packages.set(`${m.schema}.${m.pkg}`, { schema: m.schema, pkg: m.pkg });
    const packaged = [...packages.values()].flatMap(({ schema, pkg }) => {
      const id = objectIds.get(`${schema}.${pkg}.PACKAGE`) ?? null;
      return [
        row(schema, pkg, null, id, 0, null, 'PACKAGE', {}, false),
        ...catalog.getPackageMembers().filter(m => m.schema === schema && m.pkg === pkg)
          .map(m => row(schema, pkg, m.member, id, m.subprogramId, m.overload, 'PACKAGE', {}, m.kind === 'FUNCTION')),
      ];
    });
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_NAME', dataType: oracleVarchar2(128) },
        { name: 'PROCEDURE_NAME', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_ID', dataType: oracleNumber() },
        { name: 'SUBPROGRAM_ID', dataType: oracleNumber() },
        { name: 'OVERLOAD', dataType: oracleVarchar2(40) },
        { name: 'OBJECT_TYPE', dataType: oracleVarchar2(13) },
        { name: 'AGGREGATE', dataType: oracleVarchar2(3) },
        { name: 'PIPELINED', dataType: oracleVarchar2(3) },
        { name: 'IMPLTYPEOWNER', dataType: oracleVarchar2(128) },
        { name: 'IMPLTYPENAME', dataType: oracleVarchar2(128) },
        { name: 'PARALLEL', dataType: oracleVarchar2(3) },
        { name: 'INTERFACE', dataType: oracleVarchar2(3) },
        { name: 'DETERMINISTIC', dataType: oracleVarchar2(3) },
        { name: 'AUTHID', dataType: oracleVarchar2(12) },
        { name: 'RESULT_CACHE', dataType: oracleVarchar2(3) },
        { name: 'ORIGIN_CON_ID', dataType: oracleNumber() },
        { name: 'POLYMORPHIC', dataType: oracleVarchar2(5) },
        { name: 'SQL_MACRO', dataType: oracleVarchar2(6) },
        { name: 'BLOCKCHAIN', dataType: oracleVarchar2(3) },
        { name: 'BLOCKCHAIN_MANDATORY_VOTES', dataType: oracleNumber() },
        { name: 'DYNAMIC_SAMPLING_ON', dataType: oracleVarchar2(3) },
        { name: 'DYNAMIC_SAMPLING_OFF', dataType: oracleVarchar2(3) },
        { name: 'DYNAMIC_SAMPLING_CHOOSE', dataType: oracleVarchar2(3) },
        { name: 'IS_FUNCTION', dataType: oracleVarchar2(3) },
        { name: 'IS_PROCEDURE', dataType: oracleVarchar2(3) },
      ],
      [...standalone, ...triggers, ...packaged],
    );
  },
});
