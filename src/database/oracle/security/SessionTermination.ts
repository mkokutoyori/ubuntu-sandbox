import { ORACLE_ERRORS, ORACLE_OS_UID, oracleErrorCode } from '../OracleConfig';

export type TerminationReason = 'alter system kill session' | 'alter system disconnect session' | 'dbms_service.stop_service' | 'resource manager max_idle_time';

export interface SessionTermination {
  readonly reason: TerminationReason;
  readonly hard: 'SAFE' | 'FORCE' | null;
  readonly disconnect: boolean;
  readonly postTransaction: boolean;
  readonly noReplay: boolean;
}

export interface TerminationError {
  readonly code: number;
  readonly message: string;
}

export type ServiceDisconnection = 'POST_TRANSACTION' | 'IMMEDIATE' | 'NOREPLAY';

export type KillOutcome = 'terminated' | 'unknown-session' | 'current-session';

export interface TerminationRequester {
  readonly name: 'USER' | 'SVCB' | 'DBRM';
  readonly orapid: number;
  readonly ospid: number;
}

export interface TerminationVictim {
  readonly sid: number;
  readonly serial: number;
  readonly pid: number;
  readonly overNetwork: boolean;
}

export interface TerminationOptions {
  readonly immediate: boolean;
  readonly noReplay: boolean;
  readonly force: boolean;
}

function strengthOf(options: TerminationOptions): SessionTermination['hard'] {
  if (options.force) return 'FORCE';
  return options.immediate ? 'SAFE' : null;
}

export function killSessionTermination(options: TerminationOptions): SessionTermination {
  return {
    reason: 'alter system kill session', hard: strengthOf(options),
    disconnect: false, postTransaction: false, noReplay: options.noReplay,
  };
}

export function disconnectSessionTermination(options: TerminationOptions & { readonly postTransaction: boolean }): SessionTermination {
  return {
    reason: 'alter system disconnect session', hard: strengthOf(options),
    disconnect: true, postTransaction: options.postTransaction, noReplay: options.noReplay,
  };
}

export function serviceDisconnectionTermination(option: ServiceDisconnection): SessionTermination {
  return disconnectSessionTermination({
    immediate: option === 'IMMEDIATE', postTransaction: option === 'POST_TRANSACTION', noReplay: option === 'NOREPLAY', force: false,
  });
}

export function serviceStopTermination(replay: boolean): SessionTermination {
  return {
    reason: 'dbms_service.stop_service', hard: replay ? 'FORCE' : null,
    disconnect: false, postTransaction: false, noReplay: !replay,
  };
}

export const PLAN_IDLE_LIMIT_TERMINATION: SessionTermination = {
  reason: 'resource manager max_idle_time', hard: 'SAFE', disconnect: false, postTransaction: false, noReplay: true,
};

function withoutCode(message: string): TerminationError {
  return { code: oracleErrorCode(message), message: message.replace(/^ORA-\d+: /, '') };
}

export function oracleErrorText({ code, message }: TerminationError): string {
  return `ORA-${String(code).padStart(5, '0')}: ${message}`;
}

export const SESSION_KILLED: TerminationError = withoutCode(ORACLE_ERRORS.ORA_00028);

export const sessionLines = ({ pid, sid, serial }: Pick<TerminationVictim, 'pid' | 'sid' | 'serial'>): string[] => [`Process ID: ${pid}`, `Session ID: ${sid} Serial number: ${serial}`];

export function lostContactError(victim: TerminationVictim): TerminationError {
  const lost = withoutCode(victim.overNetwork ? ORACLE_ERRORS.ORA_03113 : ORACLE_ERRORS.ORA_03135);
  return {
    code: lost.code,
    message: [lost.message, ...sessionLines(victim)].join('\n'),
  };
}

export function terminationError(termination: SessionTermination, victim: TerminationVictim): TerminationError {
  if (termination.hard !== null) return lostContactError(victim);
  return termination.noReplay ? withoutCode(ORACLE_ERRORS.ORA_00045) : SESSION_KILLED;
}

export function terminationMode(termination: SessionTermination): string {
  const strength = termination.hard === null ? 'SOFT' : `HARD ${termination.hard}`;
  return `KILL ${strength} ${termination.disconnect ? 'DISCONNECT' : '-'}`
    + `/${termination.postTransaction ? 'POST_TXN' : '-'}/${termination.noReplay ? 'NO_REPLAY' : '-'}`;
}

function alertBlock(termination: SessionTermination, requester: TerminationRequester, sid: number, serial: number, owner: string, result: number): string {
  return [
    `KILL SESSION for sid=(${sid}, ${serial}):`,
    `  Reason = ${termination.reason}`,
    `  Mode = ${terminationMode(termination)}`,
    `  Requestor = ${requester.name} (orapid = ${requester.orapid}, ospid = ${requester.ospid}, inst = 1)`,
    `  Owner = ${owner}`,
    `  Result = ORA-${result}`,
  ].join('\n');
}

export function terminationAlertEntries(
  termination: SessionTermination,
  requester: TerminationRequester,
  victim: { readonly sid: number; readonly serial: number; readonly orapid: number; readonly ospid: number },
): string[] {
  const block = alertBlock(termination, requester, victim.sid, victim.serial, `Process: USER (orapid = ${victim.orapid}, ospid = ${victim.ospid})`, 0);
  if (termination.hard === null) return [block];
  return [
    `Process termination requested for pid ${victim.ospid} [source = rdbms], [info = 2] `
      + `[request issued by pid: ${requester.ospid}, uid: ${ORACLE_OS_UID}]`,
    block,
  ];
}

export function refusedTerminationAlertEntry(
  termination: SessionTermination,
  requester: TerminationRequester,
  session: { readonly sid: number; readonly serial: number },
  refusal: string,
): string {
  return alertBlock(termination, requester, session.sid, session.serial, 'N/A', oracleErrorCode(refusal));
}
