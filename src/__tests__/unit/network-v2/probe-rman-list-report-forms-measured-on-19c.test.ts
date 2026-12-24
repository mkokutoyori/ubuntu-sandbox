/**
 * LIST and REPORT forms measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, `rman target /` fed through stdin). `LIST ARCHIVELOG FROM TIME 't'` keeps the logs whose NEXT_TIME is at or after t, `UNTIL TIME 't'` the logs whose
 * FIRST_TIME is at or before t (measured with a time between the first and next time of one log: FROM lists it and the one before is gone, UNTIL lists it and every older log), `LIKE 'p'` matches the file name with
 * the SQL wildcards % and _ ; `LIST RESTORE POINT ALL` prints the empty table `SCN RSP Time Type Time Name`; `LIST EXPIRED COPY` names the three missing kinds; `LIST BACKUP OF PLUGGABLE DATABASE x` is
 * RMAN-03002 + RMAN-07537; `LIST BACKUP OF SPFILE` lists the SPFILE sets, autobackups included; `LIST BACKUP OF DATABASE COMPLETED AFTER 't'` combines both filters; `REPORT UNRECOVERABLE DATABASE` answers like
 * REPORT UNRECOVERABLE; `REPORT SCHEMA AT TIME|SCN ...` is RMAN-03002 + RMAN-06137 without a recovery catalog.
 * Discriminated with git stash on src/terminal: 7 of the 8 cases fall (unknown commands); the case that passes either way is the witness that LIST ARCHIVELOG ALL still lists every log.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return (line: string): string => created.subShell.processLine(line).output.join('\n');
}

const sequences = (output: string): number[] => [...output.matchAll(/^\d+ +1 +(\d+) +[AUX] /gm)].map(match => Number(match[1]));

describe('LIST ARCHIVELOG FROM/UNTIL TIME and LIKE', () => {
  it('WITNESS: LIST ARCHIVELOG ALL lists every log', () => {
    expect(sequences(session()('LIST ARCHIVELOG ALL;')).length).toBeGreaterThanOrEqual(3);
  });

  it('FROM TIME in the future matches nothing and UNTIL TIME in the past matches nothing', () => {
    const text = session();
    expect(text("LIST ARCHIVELOG FROM TIME 'sysdate+1';")).toContain('specification does not match any archived log in the repository');
    expect(text("LIST ARCHIVELOG UNTIL TIME 'sysdate-10';")).toContain('specification does not match any archived log in the repository');
  });

  it('UNTIL TIME in the future and FROM TIME in the past keep every log', () => {
    const text = session();
    const all = sequences(text('LIST ARCHIVELOG ALL;'));
    expect(sequences(text("LIST ARCHIVELOG UNTIL TIME 'sysdate+1';"))).toEqual(all);
    expect(sequences(text("LIST ARCHIVELOG FROM TIME 'sysdate-10';"))).toEqual(all);
  });

  it('LIKE uses the SQL wildcards on the file name', () => {
    const text = session();
    const all = sequences(text('LIST ARCHIVELOG ALL;'));
    expect(sequences(text("LIST ARCHIVELOG LIKE '%/1_2_1%';"))).toEqual([2]);
    expect(sequences(text("LIST ARCHIVELOG LIKE '%.dbf';"))).toEqual(all);
  });
});

describe('other LIST and REPORT forms', () => {
  it('LIST RESTORE POINT ALL and LIST EXPIRED COPY', () => {
    const text = session();
    expect(text('LIST RESTORE POINT ALL;')).toMatch(/SCN {14}RSP Time  Type       Time      Name\n-{16} -{9} -{10} -{9} -{4}/);
    expect(text('LIST EXPIRED COPY;')).toMatch(/specification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository\nspecification does not match any archived log in the repository/);
  });

  it('LIST BACKUP OF PLUGGABLE DATABASE x is RMAN-07537 and OF SPFILE lists the SPFILE sets', () => {
    const text = session();
    expect(text('LIST BACKUP OF PLUGGABLE DATABASE x;')).toMatch(/RMAN-03002: failure of list command at \S+ \S+\nRMAN-07537: command only allowed in a container database$/);
    text("BACKUP SPFILE TAG 'S1';");
    text("BACKUP DATAFILE 4 TAG 'D1';");
    const out = text('LIST BACKUP OF SPFILE;');
    expect(out).toContain('SPFILE Included');
    expect(out).not.toContain('Tag: D1');
  });

  it('LIST BACKUP OF DATABASE COMPLETED AFTER combines the two filters', () => {
    const text = session();
    text("BACKUP DATAFILE 4 TAG 'D1';");
    expect(text("LIST BACKUP OF DATABASE COMPLETED AFTER 'sysdate-1';")).toContain('Tag: D1');
    expect(text("LIST BACKUP OF DATABASE COMPLETED AFTER 'sysdate+1';")).toContain('specification does not match any backup in the repository');
  });

  it('REPORT UNRECOVERABLE DATABASE and REPORT SCHEMA AT TIME', () => {
    const text = session();
    expect(text('REPORT UNRECOVERABLE DATABASE;')).toContain('Report of files that need backup due to unrecoverable operations');
    expect(text("REPORT SCHEMA AT TIME 'sysdate-1';")).toMatch(/RMAN-03002: failure of report command at \S+ \S+\nRMAN-06137: must have recovery catalog for REPORT SCHEMA AT TIME$/);
    expect(text('REPORT SCHEMA AT SCN 100;')).toContain('RMAN-06137');
  });
});
