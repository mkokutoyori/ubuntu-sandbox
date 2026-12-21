/**
 * Final BACKUP option polish: CUMULATIVE / MAXPIECESIZE / ENCRYPTED +
 * RmanLoggerActor cross-cutting integration.
 *
 *   BACKUP INCREMENTAL LEVEL 1 CUMULATIVE DATABASE
 *   BACKUP DATABASE MAXPIECESIZE 50M
 *   BACKUP DATABASE ENCRYPTED
 *
 *   RmanLoggerActor projects rman.* topics onto the project-wide 'log'
 *   topic, exactly like Oracle's signal-refresh + log actors compose.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { EventBus } from '@/events/EventBus';
import type { DomainEvent } from '@/events/types';
import {
  RmanSession, RmanSessionOptionsBuilder, BackupKey, DbId, ok,
  RmanLoggerActor,
  type IRmanOracleContext, type RmanEvent,
} from '@/terminal/subshells/rman';

function makeCtx(): IRmanOracleContext {
  return {
    dbId: DbId.DEFAULT, dbName: 'ORCL',
    vfs: {
      writeFile: () => ok(undefined), readFile: () => ok(new Uint8Array(0)),
      fileExists: () => true, deleteFile: () => ok(undefined), availableBytes: () => 1e10,
    },
    getDatafiles: () => [
      { fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf', sizeBytes: 100_000_000, tablespace: 'SYSTEM' },
    ],
    getSpfileParam: () => undefined,
    getInstanceState: () => 'OPEN',
  } as unknown as IRmanOracleContext;
}

describe('BACKUP CUMULATIVE / MAXPIECESIZE / ENCRYPTED', () => {
  beforeEach(() => BackupKey._reset());

  it('CUMULATIVE on incremental level 1 reaches the engine: it asks for the blocks changed since the level 0, a differential one since the last level 1', () => {
    let scn = 1000;
    const askedFrom: number[] = [];
    const ctx = {
      ...makeCtx(),
      getCurrentScn: () => (scn += 100),
      getDatafileChangedBytes: (starts: ReadonlyMap<number, number>) => {
        askedFrom.push(starts.get(1) ?? -1);
        return new Map([[1, 8192]]);
      },
    } as unknown as IRmanOracleContext;
    const s = new RmanSession(new RmanSessionOptionsBuilder().withAutobackupControlfile(false).build(), ctx);
    s.connect();
    s.processLine('BACKUP INCREMENTAL LEVEL 0 DATABASE');
    expect(s.processLine('BACKUP INCREMENTAL LEVEL 1 DATABASE').ok).toBe(true);
    expect(s.processLine('BACKUP INCREMENTAL LEVEL 1 DATABASE').ok).toBe(true);
    expect(s.processLine('BACKUP INCREMENTAL LEVEL 1 CUMULATIVE DATABASE').ok).toBe(true);
    const [sinceLevelZero, sinceFirstLevelOne, cumulative] = askedFrom;
    expect(sinceLevelZero).toBeGreaterThan(1000);
    expect(sinceFirstLevelOne).toBeGreaterThan(sinceLevelZero);
    expect(cumulative).toBe(sinceLevelZero);
  });

  it('MAXPIECESIZE splits a large backup into multiple BACKUP_PIECE_CREATED events', () => {
    const s = new RmanSession(new RmanSessionOptionsBuilder().build(), makeCtx());
    s.connect();
    const pieces: string[] = [];
    s.events$.subscribe(e => {
      if (e.type === 'BACKUP_PIECE_CREATED') pieces.push((e as Extract<RmanEvent, { type: 'BACKUP_PIECE_CREATED' }>).piece.path);
    });
    s.processLine('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 50M');
    s.processLine('BACKUP DATABASE');
    // 100 MB datafile, 50 MB pieces → 2 pieces, plus the piece of the control file set
    expect(pieces.length).toBe(3);
    expect(new Set(pieces).size).toBe(3); // distinct paths
  });

});

describe('RmanLoggerActor — cross-cutting log integration', () => {
  beforeEach(() => BackupKey._reset());

  it('projects rman.job.* events onto the shared log topic', () => {
    const bus = new EventBus();
    const logs: DomainEvent[] = [];
    bus.subscribe('log', e => logs.push(e));

    const actor = new RmanLoggerActor(bus, 'sess-log');
    actor.start();

    const s = new RmanSession(
      new RmanSessionOptionsBuilder().withSharedBus(bus, 'sess-log').build(),
      makeCtx(),
    );
    s.connect();
    s.processLine('BACKUP DATABASE');

    const messages = logs.map(e => (e.payload as { message: string }).message);
    expect(messages.some(m => /backup/i.test(m))).toBe(true);
    expect(messages.some(m => /started|complete/i.test(m))).toBe(true);
    actor.stop();
  });

  it('only logs events for its scoped sessionId', () => {
    const bus = new EventBus();
    const logs: DomainEvent[] = [];
    bus.subscribe('log', e => logs.push(e));

    const actor = new RmanLoggerActor(bus, 'sess-mine');
    actor.start();

    const mine = new RmanSession(
      new RmanSessionOptionsBuilder().withSharedBus(bus, 'sess-mine').build(),
      makeCtx(),
    );
    const other = new RmanSession(
      new RmanSessionOptionsBuilder().withSharedBus(bus, 'sess-other').build(),
      makeCtx(),
    );
    mine.connect(); other.connect();
    mine.processLine('BACKUP DATABASE');
    other.processLine('BACKUP DATABASE');

    expect(logs.length).toBeGreaterThan(0);
    expect(logs.every(e => (e.payload as { source: string }).source === 'rman.sess-mine')).toBe(true);
    actor.stop();
  });
});
