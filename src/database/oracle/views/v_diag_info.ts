import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { ORACLE_CONFIG, sessionTraceFileName } from '../OracleConfig';

registerView({
  name: 'V$DIAG_INFO',
  comment: 'Diagnostic repository info',
  query({ instance, sessionSid }) {
    const home = ORACLE_CONFIG.DIAG_HOME;
    const processId = sessionSid === undefined ? 0 : instance.getServerProcess(sessionSid)?.pid ?? 0;
    const locations: [string, string][] = [
      ['Diag Enabled', 'TRUE'],
      ['ADR Base', ORACLE_CONFIG.BASE],
      ['ADR Home', home],
      ['Diag Trace', ORACLE_CONFIG.DIAG_TRACE],
      ['Diag Alert', ORACLE_CONFIG.DIAG_ALERT],
      ['Diag Incident', `${home}/incident`],
      ['Diag Cdump', `${home}/cdump`],
      ['Health Monitor', `${home}/hm`],
      ['Default Trace File', `${ORACLE_CONFIG.DIAG_TRACE}/${sessionTraceFileName(instance.config.sid, processId)}`],
      ['Active Problem Count', '0'],
      ['Active Incident Count', '0'],
      ['ORACLE_HOME', ORACLE_CONFIG.HOME],
    ];
    return queryResult([col.num('INST_ID'), col.str('NAME', 64), col.str('VALUE', 512)], locations.map(([name, value]) => [1, name, value]));
  },
});
