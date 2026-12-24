/**
 * The pluggable database name after `database` measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora; 14 statements typed in one session, transcript compared line by line after the dates, the failure times and the
 * session ids are masked, `RMAN-00571/00569` headers and the client trace lines left out). `restore|recover|validate [check logical|copy of] database foo`, `list|crosscheck|delete backup|copy of database foo`
 * and `report unrecoverable database foo` are RMAN-03002 `failure of <command> command` + RMAN-07537 `command only allowed in a container database` (the simulated database is none; a container database answers RMAN-06813 `could not translate pluggable database FOO`) after the banner of their verb (Starting restore/recover/validate,
 * the repository notice and the channel lines of the first command, `using channel ORA_DISK_1` after it, `released channel` + `allocated channel` before a crosscheck copy or a delete copy). The simulator tried the restore
 * (ORA-19573), answered `unknown command` for the other verbs, or printed no channel line.
 * Discriminated with git stash on src/terminal: 1 case, the whole transcript, falls.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const STATEMENTS = ["restore database foo;", "recover database foo;", "validate database foo;", "list backup of database foo;", "crosscheck backup of database foo;", "delete backup of database foo;", "report unrecoverable database foo;", "restore database foo;", "validate check logical database foo;", "recover copy of database foo;", "list copy of database foo;", "crosscheck copy of database foo;", "delete copy of database foo;", "validate copy of database foo;"];

const EXPECTED = [
  "RMAN> restore database foo;",
  "Starting restore at D",
  "using target database control file instead of recovery catalog",
  "allocated channel: ORA_DISK_1",
  "channel ORA_DISK_1: SID=N device type=DISK",
  "RMAN-03002: failure of restore command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> recover database foo;",
  "Starting recover at D",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of recover command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> validate database foo;",
  "Starting validate at D",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of validate command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> list backup of database foo;",
  "RMAN-03002: failure of list command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> crosscheck backup of database foo;",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of crosscheck command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> delete backup of database foo;",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of delete command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> report unrecoverable database foo;",
  "RMAN-03002: failure of report command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> restore database foo;",
  "Starting restore at D",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of restore command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> validate check logical database foo;",
  "Starting validate at D",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of validate command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> recover copy of database foo;",
  "Starting recover at D",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of recover command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> list copy of database foo;",
  "RMAN-03002: failure of list command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> crosscheck copy of database foo;",
  "released channel: ORA_DISK_1",
  "allocated channel: ORA_DISK_1",
  "channel ORA_DISK_1: SID=N device type=DISK",
  "RMAN-03002: failure of crosscheck command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> delete copy of database foo;",
  "released channel: ORA_DISK_1",
  "allocated channel: ORA_DISK_1",
  "channel ORA_DISK_1: SID=N device type=DISK",
  "RMAN-03002: failure of delete command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> validate copy of database foo;",
  "Starting validate at D",
  "using channel ORA_DISK_1",
  "RMAN-03002: failure of validate command at T",
  "RMAN-07537: command only allowed in a container database",
  "RMAN> "
];

const masked = (output: string): string[] => output.split('\n')
  .filter(line => line.trim() !== '' && !/^(Version|Copyright|Recovery Manager|connected to|RMAN-00571|RMAN-00569|RMAN Client)/.test(line))
  .map(line => line.replace(/\d{2}\/\d{2}\/\d{4} [\d:]+/, 'T').replace(/\d{2}-[A-Z]{3}-\d{2}/g, 'D').replace(/SID=\d+/, 'SID=N'));

describe('pluggable database name', () => {
  it('answers like the real tool for fourteen statements typed in one session', () => {
    lab.sh(lab.prod, `printf 'set echo on;\\n${STATEMENTS.join('\\n')}\\n' > /tmp/pdb.rman`);
    const output = lab.sh(lab.prod, 'rman target / < /tmp/pdb.rman');
    expect(masked(output).filter(line => !/^RMAN> *$|^echo set on$/.test(line))).toEqual(EXPECTED.filter(line => !/^RMAN> *$/.test(line)));
  });
});
