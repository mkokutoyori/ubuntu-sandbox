import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { processAddr } from './_processAddr';

registerView({
  name: 'V$PROCESS',
  comment: 'Background and server processes',
  query({ instance }) {
    const rows = instance.processTable().map(p => [
      processAddr(p.spid ?? 0),
      p.orapid, p.spid,
      p.pname,
      p.osUser === null ? null : 'oracle',
      p.program,
      p.spid === null ? null : instance.hostName(),
      p.spid === null ? null : 'UNKNOWN',
      p.osUser,
      p.spid === null ? null : (!p.background || instance.state === 'OPEN' ? 'ACTIVE' : 'INACTIVE'),
      p.background ? '1' : null,
      p.description,
    ]);
    return queryResult(
      [
        { name: 'ADDR', dataType: oracleVarchar2(16) },
        { name: 'PID', dataType: oracleNumber(10) },
        { name: 'SPID', dataType: oracleNumber(10) },
        { name: 'PNAME', dataType: oracleVarchar2(5) },
        { name: 'USERNAME', dataType: oracleVarchar2(30) },
        { name: 'PROGRAM', dataType: oracleVarchar2(64) },
        { name: 'MACHINE', dataType: oracleVarchar2(64) },
        { name: 'TERMINAL', dataType: oracleVarchar2(30) },
        { name: 'OSUSER', dataType: oracleVarchar2(30) },
        { name: 'STATUS', dataType: oracleVarchar2(10) },
        { name: 'BACKGROUND', dataType: oracleVarchar2(1) },
        { name: 'DESCRIPTION', dataType: oracleVarchar2(64) },
      ],
      rows,
    );
  },
});
