/**
 * V$SESSION — active sessions + Oracle background processes.
 *
 * Real sessions come from the SecurityEngine session tracker; every
 * background process of the instance has its own. Falls back to a synthetic user session only
 * when no session has been registered yet.
 *
 * Column shape follows Oracle 19c V$SESSION: every commonly-queried
 * column is present even when we can't yet supply a non-trivial value,
 * so monitoring scripts that SELECT explicit columns find them.
 */



import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { sqlTraceColumns } from '../session/SqlTrace';
import { registerView } from './registry';
import { processAddr } from './_processAddr';
import type { BackgroundProcess } from '../OracleInstance';
import { ROW_LOCK_WAIT } from '../wait/WaitEvent';
import { hostNowDate, hostNowMs } from '../time/OracleHostClock';
import { BACKGROUND_SERVICE, USERS_SERVICE } from '../services/DatabaseServiceRegistry';

const BACKGROUND_CONSUMER_GROUP = '_ORACLE_BACKGROUND_GROUP_';
const RDBMS_IPC_MESSAGE = 'rdbms ipc message';
const BACKGROUND_IDLE_EVENTS: Readonly<Record<string, string>> = {
  PMON: 'pmon timer', SMON: 'smon timer', SVCB: 'wait for unread message on broadcast channel',
};

registerView({
  name: 'V$SESSION',
  comment: 'Active sessions',
  query({ catalog, instance, currentUser, runtime }) {
    const cols = [
      { name: 'SADDR', dataType: oracleVarchar2(16) },
      { name: 'SID', dataType: oracleNumber(10) },
      { name: 'SERIAL#', dataType: oracleNumber(10) },
      { name: 'AUDSID', dataType: oracleNumber(10) },
      { name: 'PADDR', dataType: oracleVarchar2(16) },
      { name: 'USER#', dataType: oracleNumber(10) },
      { name: 'USERNAME', dataType: oracleVarchar2(128) },
      { name: 'COMMAND', dataType: oracleNumber(10) },
      { name: 'OWNERID', dataType: oracleNumber(10) },
      { name: 'TADDR', dataType: oracleVarchar2(16) },
      { name: 'LOCKWAIT', dataType: oracleVarchar2(16) },
      { name: 'STATUS', dataType: oracleVarchar2(8) },
      { name: 'SERVER', dataType: oracleVarchar2(9) },
      { name: 'SCHEMA#', dataType: oracleNumber(10) },
      { name: 'SCHEMANAME', dataType: oracleVarchar2(128) },
      { name: 'OSUSER', dataType: oracleVarchar2(128) },
      { name: 'PROCESS', dataType: oracleVarchar2(24) },
      { name: 'MACHINE', dataType: oracleVarchar2(64) },
      { name: 'PORT', dataType: oracleNumber(10) },
      { name: 'TERMINAL', dataType: oracleVarchar2(30) },
      { name: 'PROGRAM', dataType: oracleVarchar2(64) },
      { name: 'TYPE', dataType: oracleVarchar2(10) },
      { name: 'SQL_ADDRESS', dataType: oracleVarchar2(16) },
      { name: 'SQL_HASH_VALUE', dataType: oracleNumber(20) },
      { name: 'SQL_ID', dataType: oracleVarchar2(13) },
      { name: 'SQL_CHILD_NUMBER', dataType: oracleNumber(10) },
      { name: 'SQL_EXEC_START', dataType: oracleDate() },
      { name: 'SQL_EXEC_ID', dataType: oracleNumber(20) },
      { name: 'PREV_SQL_ID', dataType: oracleVarchar2(13) },
      { name: 'PREV_HASH_VALUE', dataType: oracleNumber(20) },
      { name: 'PREV_CHILD_NUMBER', dataType: oracleNumber(10) },
      { name: 'PREV_EXEC_START', dataType: oracleDate() },
      { name: 'PREV_EXEC_ID', dataType: oracleNumber(20) },
      { name: 'MODULE', dataType: oracleVarchar2(64) },
      { name: 'ACTION', dataType: oracleVarchar2(64) },
      { name: 'CLIENT_INFO', dataType: oracleVarchar2(64) },
      { name: 'CLIENT_IDENTIFIER', dataType: oracleVarchar2(64) },
      { name: 'FIXED_TABLE_SEQUENCE', dataType: oracleNumber(10) },
      { name: 'ROW_WAIT_OBJ#', dataType: oracleNumber(10) },
      { name: 'ROW_WAIT_FILE#', dataType: oracleNumber(10) },
      { name: 'ROW_WAIT_BLOCK#', dataType: oracleNumber(10) },
      { name: 'ROW_WAIT_ROW#', dataType: oracleNumber(10) },
      { name: 'LOGON_TIME', dataType: oracleDate() },
      { name: 'LAST_CALL_ET', dataType: oracleNumber(10) },
      { name: 'PDML_ENABLED', dataType: oracleVarchar2(3) },
      { name: 'FAILOVER_TYPE', dataType: oracleVarchar2(13) },
      { name: 'FAILOVER_METHOD', dataType: oracleVarchar2(10) },
      { name: 'FAILED_OVER', dataType: oracleVarchar2(3) },
      { name: 'RESOURCE_CONSUMER_GROUP', dataType: oracleVarchar2(32) },
      { name: 'PDML_STATUS', dataType: oracleVarchar2(8) },
      { name: 'PDDL_STATUS', dataType: oracleVarchar2(8) },
      { name: 'PQ_STATUS', dataType: oracleVarchar2(8) },
      { name: 'EVENT#', dataType: oracleNumber(10) },
      { name: 'EVENT', dataType: oracleVarchar2(64) },
      { name: 'WAIT_CLASS#', dataType: oracleNumber(10) },
      { name: 'WAIT_CLASS', dataType: oracleVarchar2(64) },
      { name: 'WAIT_TIME', dataType: oracleNumber(10) },
      { name: 'SECONDS_IN_WAIT', dataType: oracleNumber(10) },
      { name: 'STATE', dataType: oracleVarchar2(32) },
      { name: 'BLOCKING_SESSION_STATUS', dataType: oracleVarchar2(11) },
      { name: 'BLOCKING_SESSION', dataType: oracleNumber(10) },
      { name: 'SQL_TRACE', dataType: oracleVarchar2(8) },
      { name: 'SQL_TRACE_WAITS', dataType: oracleVarchar2(5) },
      { name: 'SQL_TRACE_BINDS', dataType: oracleVarchar2(5) },
      { name: 'SQL_TRACE_PLAN_STATS', dataType: oracleVarchar2(10) },
      { name: 'SERVICE_NAME', dataType: oracleVarchar2(64) },
      { name: 'CON_ID', dataType: oracleNumber(10) },
    ];

    const engine = catalog.getSecurityEngine();
    const activeSessions = engine?.sessions.getAllSessions() ?? [];
    const liveSessions = instance.getLiveSessions();
    const liveBySid = new Map<number, typeof liveSessions[number]>();
    for (const ls of liveSessions) liveBySid.set(ls.sid, ls);
    const now = hostNowDate().toISOString();
    const saddr = (sid: number) => `00000000${sid.toString(16).padStart(8, '0').toUpperCase()}`;
    const fallbackPaddr = (sid: number) => `0000FFFF${(sid * 17).toString(16).padStart(8, '0').toUpperCase()}`;
    const paddr = (sid: number) => {
      const pid = instance.getServerProcess(sid)?.pid;
      return pid !== undefined ? processAddr(pid) : fallbackPaddr(sid);
    };

    const userNumber = (name: string): number | null => catalog.getUser(name)?.userId ?? null;
    const startedAt = instance.startupTime?.toISOString() ?? now;
    const bgRow = ({ sid, name, pid }: BackgroundProcess): (string | number | null)[] => [
      saddr(sid), sid, 1, 0, processAddr(pid),
      0, null, 0, 2147483644, null, null, 'ACTIVE',
      'DEDICATED', 0, 'SYS', 'oracle', String(pid),
      instance.hostName(), 0, 'UNKNOWN', `oracle@${instance.hostName()} (${name})`, 'BACKGROUND',
      null, 0, null, null, null, null, null, 0, null, null, null,
      null, null, null, null, 0, 0, 0, 0, 0,
      startedAt, 0, 'NO', 'NONE', 'NONE', 'NO',
      BACKGROUND_CONSUMER_GROUP, 'DISABLED', 'ENABLED', 'ENABLED',
      0, BACKGROUND_IDLE_EVENTS[name] ?? RDBMS_IPC_MESSAGE, 6, 'Idle', 0, 0, 'WAITING',
      'NO HOLDER', null, ...sqlTraceColumns(null), BACKGROUND_SERVICE, 1,
    ];

    const bgRows: (string | number | null)[][] =
      instance.getBackgroundProcesses().map(bgRow);

    if (activeSessions.length > 0) {
      const userRows = activeSessions.map(s => {
        const live = liveBySid.get(s.sid);
        const module = live?.module ?? null;
        const action = live?.action ?? null;
        const clientInfo = live?.clientInfo ?? null;
        const clientIdentifier = live?.clientIdentifier ?? null;
        const blocker = instance.lockManager.blockingSessionFor(String(s.sid)) ?? s.blockingSession;
        const current = s.currentCursor;
        const previous = s.previousCursor;
        const rowWait = instance.lockManager.rowWait(String(s.sid));
        const transaction = [...runtime.transactions.values()].find(t => t.status === 'ACTIVE' && !t.readOnly && t.sessionId === String(s.sid));
        return [
        saddr(s.sid), s.sid, s.serial, live?.auditSessionId ?? 0, paddr(s.sid),
        userNumber(s.username), s.username, 3, 2147483644, transaction === undefined ? null : `0x${transaction.txId.toString(16).padStart(12, '0').toUpperCase()}`, null, s.status,
        'DEDICATED', userNumber(s.schema), s.schema, s.osUser, String(s.clientPid ?? s.sid),
        s.machine, s.clientPort, s.terminal, s.program, s.type,
        null, current?.hashValue ?? 0, current?.sqlId ?? null, current?.childNumber ?? null,
        current?.execStart?.toISOString() ?? null, current?.execId ?? null,
        previous?.sqlId ?? null, previous?.hashValue ?? 0, previous?.childNumber ?? null,
        previous?.execStart?.toISOString() ?? null, previous?.execId ?? null,
        module, action, clientInfo, clientIdentifier,
        0, 0, 0, 0, 0,
        s.logonTime.toISOString(), engine?.sessions.idleSeconds(s) ?? s.lastCallEt,
        'NO', 'NONE', 'NONE', 'NO',
        s.resourceConsumerGroup, 'DISABLED', 'ENABLED', 'ENABLED',
        0, rowWait === undefined ? s.event : ROW_LOCK_WAIT.name, 6, rowWait === undefined ? s.waitClass : ROW_LOCK_WAIT.waitClass, 0,
        rowWait === undefined ? s.secondsInWait : Math.floor((hostNowMs() - rowWait.acquiredAt) / 1000), rowWait === undefined ? s.state : 'WAITING',
        blocker === null ? 'NO HOLDER' : 'VALID',
        blocker, ...sqlTraceColumns(live?.sqlTrace), live?.service ?? s.service, live?.containerId ?? 1,
      ];
      });
      return queryResult(cols, [...bgRows, ...userRows]);
    }

    const upper = currentUser.toUpperCase();
    return queryResult(cols, [
      ...bgRows,
      [
        saddr(10), 10, 100, 10, paddr(10),
        10, upper, 3, 2147483644, null, null, 'ACTIVE',
        'DEDICATED', 10, upper, 'oracle', '10',
        'localhost', 0, 'pts/0', 'sqlplus@localhost', 'USER',
        null, 0, null, null, null, null, null, 0, null, null, null,
        null, null, null, null, 0, 0, 0, 0, 0,
        now, 0, 'NO', 'NONE', 'NONE', 'NO',
        'DEFAULT_CONSUMER_GROUP', 'DISABLED', 'ENABLED', 'ENABLED',
        0, 'SQL*Net message from client', 6, 'Idle', 0, 0, 'WAITING',
        'NO HOLDER', null, ...sqlTraceColumns(null), USERS_SERVICE, 1,
      ],
    ]);
  },
});
