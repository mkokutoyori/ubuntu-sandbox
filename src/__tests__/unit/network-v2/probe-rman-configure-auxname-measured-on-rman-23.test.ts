/**
 * CONFIGURE AUXNAME measured on RMAN 23.26.4 (container ora, 14 forms, all cleared in the same batch): `configure auxname for datafile 7 to '/tmp/aux7.dbf'` prints
 * `auxiliary name for datafile 7 set to: /tmp/aux7.dbf` and `new RMAN configuration parameters are successfully stored` (no old/new block); SHOW AUXNAME and SHOW ALL list
 * `CONFIGURE AUXNAME FOR DATAFILE '<datafile path>' TO '<name>';` per datafile in file order; `clear` and `to null` (repeatable) print `old RMAN configuration parameters are successfully deleted`;
 * `to ''` prints `set to: ` and stores nothing; an unknown datafile is RMAN-03002 + RMAN-20201 + RMAN-06010. DUPLICATE names the clone datafile after its auxiliary name. The simulator
 * answered `unrecognized CONFIGURE clause`.
 * Not built: `configure auxname for datafile 'file name' to ...` and `configure auxname ... all clear`.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (SHOW AUXNAME lists nothing by default) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { RmanSession, RmanSessionOptionsBuilder, BackupKey, DbId, ok, DeviceCatalogRegistry, DeviceConfigRegistry, type IRmanOracleContext } from '@/terminal/subshells/rman';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('CONFIGURE AUXNAME', () => {
  it('stores a name, lists it and clears it', () => {
    expect(run("CONFIGURE AUXNAME FOR DATAFILE 4 TO '/tmp/aux4.dbf';")).toMatch(/auxiliary name for datafile 4 set to: \/tmp\/aux4\.dbf\nnew RMAN configuration parameters are successfully stored/);
    expect(run('SHOW AUXNAME;')).toMatch(/CONFIGURE AUXNAME FOR DATAFILE '\S+users01\.dbf' TO '\/tmp\/aux4\.dbf';/);
    expect(run('SHOW ALL;')).toContain("TO '/tmp/aux4.dbf';");
    expect(run('CONFIGURE AUXNAME FOR DATAFILE 4 CLEAR;')).toMatch(/^old RMAN configuration parameters are successfully deleted/);
    expect(run('SHOW AUXNAME;')).toContain('RMAN configuration has no stored or default parameters');
  });

  it('TO NULL and an empty name delete what was there', () => {
    run("CONFIGURE AUXNAME FOR DATAFILE 4 TO '/tmp/aux4.dbf';");
    expect(run('CONFIGURE AUXNAME FOR DATAFILE 4 TO NULL;')).toMatch(/^old RMAN configuration parameters are successfully deleted/);
    expect(run("CONFIGURE AUXNAME FOR DATAFILE 4 TO '';")).toMatch(/^auxiliary name for datafile 4 set to: \nnew RMAN configuration parameters are successfully stored/);
    expect(run('SHOW AUXNAME;')).toContain('RMAN configuration has no stored or default parameters');
  });

  it('an unknown datafile is RMAN-20201', () => {
    expect(run("CONFIGURE AUXNAME FOR DATAFILE 999 TO 'x';")).toMatch(/RMAN-03002: failure of configure command at [^\n]*\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/);
  });

  it('DUPLICATE names the clone datafile after the auxiliary name', () => {
    BackupKey._reset(); DeviceCatalogRegistry._reset(); DeviceConfigRegistry._reset();
    const written: string[] = [];
    const ctx = {
      dbId: DbId.DEFAULT, dbName: 'ORCL',
      vfs: { writeFile: (path: string) => { written.push(path); return ok(undefined); }, readFile: () => ok(new Uint8Array(0)), fileExists: () => true, deleteFile: () => ok(undefined), availableBytes: () => 1e10, ensureDirectory: () => ok(undefined) },
      getDatafiles: () => [{ fileNo: 1, path: '/u01/oradata/ORCL/system01.dbf', sizeBytes: 1_000, tablespace: 'SYSTEM' }, { fileNo: 4, path: '/u01/oradata/ORCL/users01.dbf', sizeBytes: 1_000, tablespace: 'USERS' }],
      getSpfileParam: () => undefined, getInstanceState: () => 'OPEN',
    } as unknown as IRmanOracleContext;
    const session = new RmanSession(new RmanSessionOptionsBuilder().build(), ctx);
    session.connect();
    session.processLine('BACKUP TABLESPACE USERS');
    session.processLine("CONFIGURE AUXNAME FOR DATAFILE 4 TO '/clone/users_aux.dbf'");
    session.processLine('CONNECT AUXILIARY /');
    session.processLine('DUPLICATE TARGET DATABASE TO CLN');
    expect(written).toContain('/clone/users_aux.dbf');
    expect(written.some(path => path.includes('/CLN/') || path.includes('CLN'))).toBe(true);
  });

  it('WITNESS: nothing is listed by default', () => {
    expect(run('SHOW AUXNAME;')).toContain('RMAN configuration has no stored or default parameters');
  });
});
