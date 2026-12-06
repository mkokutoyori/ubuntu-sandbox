/**
 * V$TEMPFILE — temp files of TEMPORARY tablespaces, from real storage.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'V$TEMPFILE',
  comment: 'Temporary files',
  query({ storage }) {
    const sizes = new Map(storage.getAllTablespaces().flatMap(ts => ts.datafiles.map(df => [df.path, df.size] as const)));
    const rows: (string | number)[][] = storage.listTempfiles().map(file => [file.fileNo, file.path, file.tablespace, sizes.get(file.path) ?? '', file.autoextend ? 'YES' : 'NO']);
    return queryResult(
      [
        { name: 'FILE#', dataType: oracleNumber(10) },
        { name: 'NAME', dataType: oracleVarchar2(513) },
        { name: 'TS#_NAME', dataType: oracleVarchar2(30) },
        { name: 'BYTES', dataType: oracleVarchar2(20) },
        { name: 'AUTOEXTENSIBLE', dataType: oracleVarchar2(3) },
      ],
      rows
    );
  },
});
