/**
 * DUPLICATE [TARGET] DATABASE TO <name> at the session level: an auxiliary that is open is refused with RMAN-05500 (measured on RMAN 19.3).
 * The former cases asserted that an open auxiliary was cloned and that the files were renamed after the database name: neither happens on a real RMAN. The clone itself is covered by
 * network-v2/probe-rman-duplicate-measured-on-rman-19.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  RmanSession, RmanSessionOptionsBuilder, BackupKey, DbId, ok,
  type IRmanOracleContext, type RmanEvent,
} from '@/terminal/subshells/rman';

function makeCtx(): IRmanOracleContext {
  return {
    dbId: DbId.DEFAULT, dbName: 'ORCL',
    vfs: {
      writeFile: () => ok(undefined),
      readFile:  () => ok(new Uint8Array(0)),
      fileExists: () => true,
      deleteFile: () => ok(undefined),
      availableBytes: () => 1e10,
    },
    getDatafiles: () => [
      { fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf',  sizeBytes: 1_000, tablespace: 'SYSTEM' },
      { fileNo: 4, path: '/u01/oradata/ORCL/users01.dbf',   sizeBytes: 1_000, tablespace: 'USERS'  },
    ],
    getSpfileParam: () => undefined,
    getInstanceState: () => 'OPEN',
    connectLocalPeer: () => makeCtx(),
  } as unknown as IRmanOracleContext;
}

describe('DUPLICATE DATABASE — DEF-RMAN-17', () => {
  beforeEach(() => BackupKey._reset());

  it.each(['DUPLICATE TARGET DATABASE TO DUP1', 'DUPLICATE DATABASE TO DUP1'])('%s refuses an open auxiliary', (command) => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), makeCtx());
    session.connect();
    const events: RmanEvent[] = [];
    session.events$.subscribe((event) => events.push(event));
    session.processLine('CONNECT AUXILIARY /');
    session.processLine(command);
    const failed = events.find((event): event is Extract<RmanEvent, { type: 'JOB_FAILED' }> => event.type === 'JOB_FAILED');
    expect(failed?.operation).toBe('DUPLICATE_DATABASE');
    expect(JSON.stringify(failed?.error)).toContain('RMAN-05500');
  });
});
