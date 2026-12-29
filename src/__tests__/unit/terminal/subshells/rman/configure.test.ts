/**
 * CONFIGURE — mutable RMAN config + ConfigureCommand.
 *
 * Validates:
 *   - CONFIGURE RETENTION POLICY TO REDUNDANCY N
 *   - CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF N DAYS
 *   - CONFIGURE RETENTION POLICY TO NONE
 *   - CONFIGURE CONTROLFILE AUTOBACKUP ON|OFF
 *   - CONFIGURE DEVICE TYPE DISK PARALLELISM N
 *   - CONFIGURE DEFAULT DEVICE TYPE TO DISK|SBT
 *   - CONFIGURE BACKUP OPTIMIZATION ON|OFF
 *   - CONFIGURE MAXSETSIZE TO UNLIMITED|<n>
 *   - CONFIGURE COMPRESSION ALGORITHM '<name>'
 *   - CONFIGURE ENCRYPTION FOR DATABASE ON|OFF
 *
 * Each command:
 *   1. mutates the session-scoped config,
 *   2. emits oracle.rman.config-changed-like event (we use a dedicated
 *      RmanEvent so the captured value is visible to subscribers),
 *   3. reshapes SHOW ALL output.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  RmanSession, RmanSessionOptionsBuilder, RedundancyPolicy,
  RecoveryWindowPolicy, NonePolicy, DbId, BackupKey, ok,
  type IRmanOracleContext,
} from '@/terminal/subshells/rman';

function ctx(): IRmanOracleContext {
  return {
    dbId: DbId.DEFAULT, dbName: 'ORCL',
    vfs: {
      writeFile: () => ok(undefined), readFile: () => ok(new Uint8Array(0)),
      fileExists: () => true, deleteFile: () => ok(undefined),
      availableBytes: () => 1e10,
    },
    getDatafiles: () => [],
    getSpfileParam: () => undefined,
  };
}

/** A real datafile is needed to actually observe BACKUP piece/skip
 *  behavior — `ctx()` above returns none, which is fine for the
 *  display-only CONFIGURE tests but not for functional BACKUP ones. */
function ctxWithDatafile(): IRmanOracleContext {
  return {
    ...ctx(),
    getDatafiles: () => [
      { fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf', sizeBytes: 1_000, tablespace: 'SYSTEM' },
    ],
  } as IRmanOracleContext;
}

function ctxWithReadOnlyDatafile(): IRmanOracleContext {
  return {
    ...ctx(),
    getDatafiles: () => [
      { fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf', sizeBytes: 1_000, tablespace: 'SYSTEM', readOnly: true, frozenCheckpointScn: 0 },
    ],
  } as IRmanOracleContext;
}

function showAllLines(session: RmanSession): string[] {
  const r = session.processLine('SHOW ALL');
  return r.ok ? r.value : [];
}

describe('CONFIGURE — retention policy', () => {
  beforeEach(() => BackupKey._reset());

  it('CONFIGURE RETENTION POLICY TO REDUNDANCY 3 updates SHOW ALL', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    expect(showAllLines(session).find(l => /CONFIGURE RETENTION POLICY TO REDUNDANCY 1/.test(l))).toBeDefined();
    session.processLine('CONFIGURE RETENTION POLICY TO REDUNDANCY 3');
    const lines = showAllLines(session);
    expect(lines.find(l => /CONFIGURE RETENTION POLICY TO REDUNDANCY 3/.test(l))).toBeDefined();
  });

  it('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 14 DAYS', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 14 DAYS');
    const lines = showAllLines(session);
    expect(lines.find(l => /RECOVERY WINDOW OF 14 DAYS/.test(l))).toBeDefined();
  });

  it('CONFIGURE RETENTION POLICY TO NONE', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine('CONFIGURE RETENTION POLICY TO NONE');
    const lines = showAllLines(session);
    expect(lines.find(l => /CONFIGURE RETENTION POLICY TO NONE/.test(l))).toBeDefined();
  });
});

describe('CONFIGURE — controlfile autobackup', () => {
  it('CONFIGURE CONTROLFILE AUTOBACKUP ON', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().withAutobackupControlfile(false).build(), ctx());
    session.connect();
    expect(showAllLines(session).find(l => /CONTROLFILE AUTOBACKUP OFF/.test(l))).toBeDefined();
    session.processLine('CONFIGURE CONTROLFILE AUTOBACKUP ON');
    expect(showAllLines(session).find(l => /CONTROLFILE AUTOBACKUP ON/.test(l))).toBeDefined();
  });

  it('CONFIGURE CONTROLFILE AUTOBACKUP OFF', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine('CONFIGURE CONTROLFILE AUTOBACKUP OFF');
    expect(showAllLines(session).find(l => /CONTROLFILE AUTOBACKUP OFF/.test(l))).toBeDefined();
  });
});

describe('CONFIGURE — device + compression + encryption + maxsetsize', () => {
  it('CONFIGURE DEVICE TYPE DISK PARALLELISM 4', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine('CONFIGURE DEVICE TYPE DISK PARALLELISM 4');
    expect(showAllLines(session).find(l => /DEVICE TYPE DISK PARALLELISM 4/.test(l))).toBeDefined();
  });

  it('CONFIGURE BACKUP OPTIMIZATION ON', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine('CONFIGURE BACKUP OPTIMIZATION ON');
    expect(showAllLines(session).find(l => /BACKUP OPTIMIZATION ON/.test(l))).toBeDefined();
  });

  describe('CONFIGURE BACKUP OPTIMIZATION — functional effect (rapport 10, item #58)', () => {
    beforeEach(() => BackupKey._reset());

    it('ON: with REDUNDANCY 1, BACKUP DATABASE skips a read-only file once two identical backups exist', () => {
      const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctxWithReadOnlyDatafile());
      s.connect();
      s.processLine('CONFIGURE BACKUP OPTIMIZATION ON');
      s.processLine('BACKUP DATABASE');
      s.processLine('BACKUP DATABASE');

      const types: string[] = [];
      s.events$.subscribe(e => types.push(e.type));
      s.processLine('BACKUP DATABASE');
      expect(types).toContain('JOB_COMPLETED');
      expect(types).not.toContain('BACKUP_PIECE_CREATED');
    });

    it('OFF (default): a second identical BACKUP DATABASE still writes a new piece', () => {
      const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctxWithDatafile());
      s.connect();
      s.processLine('BACKUP DATABASE');

      const types: string[] = [];
      s.events$.subscribe(e => types.push(e.type));
      s.processLine('BACKUP DATABASE');
      expect(types).toContain('BACKUP_PIECE_CREATED');
    });

    it('ON: does not apply to BACKUP TABLESPACE nor BACKUP DATAFILE, only to BACKUP DATABASE', () => {
      const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctxWithReadOnlyDatafile());
      s.connect();
      s.processLine('CONFIGURE BACKUP OPTIMIZATION ON');
      s.processLine('BACKUP DATABASE');
      s.processLine('BACKUP DATABASE');

      const tsTypes: string[] = [];
      s.events$.subscribe(e => tsTypes.push(e.type));
      s.processLine('BACKUP TABLESPACE SYSTEM');
      expect(tsTypes).toContain('BACKUP_PIECE_CREATED');

      const dfTypes: string[] = [];
      s.events$.subscribe(e => dfTypes.push(e.type));
      s.processLine('BACKUP DATAFILE 1');
      expect(dfTypes).toContain('BACKUP_PIECE_CREATED');
    });

    it('an explicit NOT BACKED UP n TIMES clause overrides the optimization default', () => {
      const s = new RmanSession(new RmanSessionOptionsBuilder().build(), ctxWithDatafile());
      s.connect();
      s.processLine('CONFIGURE BACKUP OPTIMIZATION ON');
      s.processLine('BACKUP DATABASE'); // one covering backup exists now

      const types: string[] = [];
      s.events$.subscribe(e => types.push(e.type));
      // Explicit threshold of 5 needs 5 covering backups — only 1 exists,
      // so this must still run, not be silently skipped by the ON default.
      s.processLine('BACKUP NOT BACKED UP 5 TIMES DATABASE');
      expect(types).toContain('BACKUP_PIECE_CREATED');
    });
  });

  it('CONFIGURE MAXSETSIZE TO 5G', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine('CONFIGURE MAXSETSIZE TO 5G');
    expect(showAllLines(session).find(l => /MAXSETSIZE TO 5 G/.test(l))).toBeDefined();
  });

  it("CONFIGURE COMPRESSION ALGORITHM 'HIGH'", () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine("CONFIGURE COMPRESSION ALGORITHM 'HIGH'");
    expect(showAllLines(session).find(l => /COMPRESSION ALGORITHM 'HIGH'/.test(l))).toBeDefined();
  });

  it('CONFIGURE ENCRYPTION FOR DATABASE ON', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    session.processLine('CONFIGURE ENCRYPTION FOR DATABASE ON');
    expect(showAllLines(session).find(l => /ENCRYPTION FOR DATABASE ON/.test(l))).toBeDefined();
  });
});

describe('CONFIGURE — observable changes', () => {
  it('emits a config-changed event on the bus', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx());
    session.connect();
    const keys: string[] = [];
    session.events$.subscribe(e => {
      if (e.type === 'CONFIG_CHANGED') keys.push(e.key);
    });
    session.processLine('CONFIGURE RETENTION POLICY TO REDUNDANCY 5');
    session.processLine('CONFIGURE CONTROLFILE AUTOBACKUP OFF');
    expect(keys).toContain('retention');
    expect(keys).toContain('controlfileAutobackup');
  });

  it('subsequent BACKUP uses the live config (DELETE OBSOLETE now respects new redundancy)', () => {
    const session = new RmanSession(new RmanSessionOptionsBuilder().withAutobackupControlfile(false).build(), ctxWithDatafile());
    session.connect();
    session.processLine('CONFIGURE RETENTION POLICY TO REDUNDANCY 1');
    session.processLine('BACKUP DATABASE');
    session.processLine('BACKUP DATABASE');
    const listedSets = (): string[] => {
      const lines = session.processLine('LIST BACKUP SUMMARY');
      if (lines.ok === false) throw new Error(lines.error.message);
      return lines.value.flatMap(l => /^(\d+)\s+B  F  A DISK/.exec(l)?.[1] ?? []);
    };
    const before = listedSets();
    expect(before).toHaveLength(4);
    session.processLine('DELETE OBSOLETE');
    expect(listedSets()).toEqual(before.slice(-2));
  });
});
