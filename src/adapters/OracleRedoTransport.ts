/**
 * OracleRedoTransport — le LNS du primaire.
 *
 * Chaque `LOG_ARCHIVE_DEST_n` de la forme `SERVICE=<tns>` dont l'etat
 * est ENABLE recoit, a chaque journal archive, ce journal SUR LE FIL :
 * l'identifiant TNS se resout comme celui d'un sqlplus, une session
 * Oracle Net s'ouvre vraiment, et l'appel ShipRedo la traverse. C'est
 * le RFS de la standby qui ecrit le fichier sur SON disque.
 */

import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { Equipment } from '@/network/equipment/Equipment';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import type { HostCapableDevice } from '@/network';
import { readArchiveDestinations, type ArchiveDestination } from '@/database/oracle/dataguard/ArchiveDestination';
import { OracleNetCallStatus } from '@/network/oracle-net/wire/OracleNetCall';
import { shipRedoOverOracleNet, standbyStatusOverOracleNet } from '@/network/oracle-net/OracleNetSqlClient';
import { renderRedoStream, type RedoRecord } from '@/database/oracle/storage/RedoStream';
import type { SynchronousRedoAnswer } from '@/database/oracle/dataguard/SynchronousRedoPort';
import type { OracleInstance } from '@/database/oracle/OracleInstance';
import type { RuntimeArchivedLogRecord } from '@/database/oracle/views/OracleRuntimeState';
import { ORACLE_CONFIG, ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { getDefaultScheduler } from '@/events/Scheduler';

const ARCHIVE_DIRECTORY = ORACLE_CONFIG.ARCHIVELOG_DIR;

export interface OracleRedoTransportCtx {
  resolveDevice(deviceId: string): Equipment | null;
  resolveDatabase(deviceId: string): OracleDatabase | null;
  /** Ouvre une session Oracle Net vers un identifiant TNS, comme sqlplus. */
  dial(local: HostCapableDevice, identifier: string): {
    ok: boolean; session?: { call(p: Uint8Array): Uint8Array | null; isOpen(): boolean; close(): void };
    error?: string;
  };
}

export class OracleRedoTransport {
  private subs: Unsubscribe[] = [];

  constructor(
    private readonly bus: IEventBus,
    private readonly ctx: OracleRedoTransportCtx,
  ) {}

  start(): void {
    this.subs.push(
      this.bus.subscribe('oracle.transaction.committed', (e) => this.noteUnshipped(e.payload.deviceId)),
      this.bus.subscribe('oracle.archive-log.created', (e) => {
        if ((e.payload.origin ?? 'SWITCH') !== 'SWITCH') return;
        const instance = this.ctx.resolveDatabase(e.payload.deviceId)?.instance;
        for (const destination of this.enabledDestinations(e.payload.deviceId)) {
          if (instance?.mayReopen(destination)) this.bringUpToDate(e.payload.deviceId, destination, e.payload.path);
        }
      }),
      this.bus.subscribe('oracle.dataguard.standby-contact-requested', (e) => {
        const destination = this.enabledDestinations(e.payload.deviceId).find(({ destId }) => destId === e.payload.destId);
        if (destination !== undefined) this.bringUpToDate(e.payload.deviceId, destination, null);
      }),
    );
  }

  stop(): void {
    for (const u of this.subs) u();
    this.subs = [];
  }

  private noteUnshipped(deviceId: string): void {
    const instance = this.ctx.resolveDatabase(deviceId)?.instance;
    if (!instance) return;
    for (const dest of readArchiveDestinations(instance.getAllParameters())) {
      if (dest.kind === 'SERVICE' && dest.state === 'ENABLE' && dest.transport !== 'SYNC') instance.noteUnshippedRedo(dest.destId, getDefaultScheduler().now());
    }
  }

  private enabledDestinations(deviceId: string): ArchiveDestination[] {
    return (this.ctx.resolveDatabase(deviceId)?.instance.standbyDestinations() ?? []).filter(({ state }) => state === 'ENABLE');
  }

  private bringUpToDate(deviceId: string, destination: ArchiveDestination, newest: string | null): void {
    const instance = this.ctx.resolveDatabase(deviceId)?.instance;
    const local = this.ctx.resolveDevice(deviceId);
    if (!instance || !local) return;
    const { destId } = destination;
    const opened = this.ctx.dial(local as unknown as HostCapableDevice, destination.target);
    if (!opened.ok || !opened.session) {
      instance.recordTransportFailure(destId, opened.error ?? ORACLE_ERRORS.ORA_12154);
      return;
    }
    const session = opened.session as never;
    const status = standbyStatusOverOracleNet(session, instance.standbyStatusRequest());
    if (status.status === OracleNetCallStatus.Error || status.result?.standby === undefined) {
      opened.session.close();
      instance.recordTransportFailure(destId, status.status === OracleNetCallStatus.Error ? status.error : ORACLE_ERRORS.ORA_16047);
      return;
    }
    instance.recordStandbyContact(destId, status.result.standby);
    const archived = instance.getRuntimeState().archivedLogs;
    const missing = instance.redoMissingFrom(status.result.standby);
    const owed = newest === null || missing.some((log) => log.name === newest) ? missing : [...missing, ...archived.filter((log) => log.name === newest)];
    for (const log of owed) {
      if (!this.shipLog(instance, local, session, destination, log, log.name === newest ? 'LGWR' : 'ARCH')) break;
    }
    opened.session.close();
  }

  private shipLog(instance: OracleInstance, local: Equipment, session: never, destination: ArchiveDestination, log: RuntimeArchivedLogRecord, creator: string): boolean {
    const body = this.corpsDuJournal(local, log.name);
    if (body === null) return true;
    const answer = shipRedoOverOracleNet(session, {
      thread: log.thread, sequence: log.sequence, name: log.name, scn: log.nextScn, body, fromDbUniqueName: instance.dbUniqueName,
      creator, firstScn: log.firstScn, firstTime: log.firstTime, nextTime: log.nextTime, branch: instance.branchOf(log.resetlogsId),
    });
    if (answer.status === OracleNetCallStatus.Error) {
      instance.recordTransportFailure(destination.destId, answer.error);
      return false;
    }
    instance.recordTransportSuccess(destination, { path: log.name, sequence: log.sequence }, creator, answer.result?.standby ?? null);
    return true;
  }

  shipCommit(deviceId: string, changes: readonly RedoRecord[], scn: number): SynchronousRedoAnswer {
    const db = this.ctx.resolveDatabase(deviceId);
    const local = this.ctx.resolveDevice(deviceId);
    if (!db || !local) return { destinations: 0, acknowledged: 0, error: null };
    const instance = db.instance;
    const destinations = readArchiveDestinations(instance.getAllParameters())
      .filter((d) => d.kind === 'SERVICE' && d.state === 'ENABLE' && d.transport === 'SYNC' && d.validRole !== 'STANDBY_ROLE');
    if (destinations.length === 0) return { destinations: 0, acknowledged: 0, error: null };
    const corps = renderRedoStream(changes);
    let acknowledged = 0;
    let error: string | null = null;
    for (const dest of destinations) {
      const ouverture = this.ctx.dial(local as unknown as HostCapableDevice, dest.target);
      if (!ouverture.ok || !ouverture.session) {
        error = ouverture.error ?? 'ORA-12154: TNS:could not resolve the connect identifier specified';
        instance.recordTransportFailure(dest.destId, error);
        continue;
      }
      const reponse = shipRedoOverOracleNet(ouverture.session as never, {
        thread: 1, sequence: 0, name: `${ARCHIVE_DIRECTORY}/standby_redo_${scn}.srl`, scn, body: corps,
        fromDbUniqueName: instance.dbUniqueName,
      });
      ouverture.session.close();
      if (reponse.status === OracleNetCallStatus.Error) {
        error = reponse.error;
        instance.recordTransportFailure(dest.destId, reponse.error);
        continue;
      }
      instance.recordSynchronousTransportSuccess(dest.destId);
      acknowledged++;
    }
    return { destinations: destinations.length, acknowledged, error };
  }

  private corpsDuJournal(local: Equipment, path: string): string | null {
    const dev = local as unknown as {
      readFileForEditor?(p: string): string | null;
      readFile?(p: string): string | null;
    };
    return dev.readFileForEditor?.(path) ?? dev.readFile?.(path) ?? null;
  }
}
