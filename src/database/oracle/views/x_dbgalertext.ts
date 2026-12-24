import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { ALERT_ORGANIZATION, databaseAlertXmlPath, NORMAL_MESSAGE_LEVEL, UNKNOWN_MESSAGE_TYPE } from '../alert/AlertLog';
import { hostTimestampTzText } from '../time/OracleHostClock';

function registerAlertView(name: string): void {
  registerView({
    name,
    comment: 'Alert log entries',
    query({ instance }) {
      return queryResult(
        [
          col.num('INDX'), col.num('INST_ID'), col.tstz('ORIGINATING_TIMESTAMP'), col.str('ORGANIZATION_ID', 67), col.str('COMPONENT_ID', 67), col.str('HOST_ID', 67), col.str('HOST_ADDRESS', 49),
          col.num('MESSAGE_TYPE'), col.num('MESSAGE_LEVEL'), col.num('EXECUTION_CONTEXT_SEQUENCE'), col.num('ERROR_INSTANCE_ID'), col.num('ERROR_INSTANCE_SEQUENCE'),
          col.str('MESSAGE_TEXT', 2051), col.num('PARTITION'), col.num('RECORD_ID'), col.str('FILENAME', 515), col.num('VERSION'), col.num('CON_UID'), col.num('CONTAINER_ID'),
        ],
        instance.alertLog().entries().map(entry => [
          entry.recordId - 1, 1, hostTimestampTzText(instance.hostClock(), entry.atMs), ALERT_ORGANIZATION, 'rdbms', instance.hostName(), instance.hostAddress(),
          UNKNOWN_MESSAGE_TYPE, NORMAL_MESSAGE_LEVEL, 0, 0, 0,
          `${entry.text}\n`, 1, entry.recordId, databaseAlertXmlPath(), 0, 0, 0,
        ]),
      );
    },
  });
}

registerAlertView('X$DBGALERTEXT');
registerAlertView('V$DIAG_ALERT_EXT');
