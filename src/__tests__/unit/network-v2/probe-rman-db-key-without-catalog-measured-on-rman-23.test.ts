/**
 * DB Key without a recovery catalog measured on RMAN 23.26.4 (container ora: three incarnations, a throwaway container: two): the DB Key column of LIST INCARNATION is the incarnation key
 * (rows `1 1 PARENT`, `2 2 CURRENT`), and `list db_unique_name of database` / `list db_unique_name all` work without a catalog and print the table (no `=====` rule, rows padded to
 * the column widths) with the DB Key of the CURRENT incarnation (3 on `ora`, 2 on the throwaway container). The simulator printed `1` on every incarnation row and answered
 * RMAN-06171 to both LIST DB_UNIQUE_NAME forms.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (one incarnation, DB Key 1, so the column agrees with the old constant) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
  lab.sh(lab.prod, 'mkdir -p /vol/backup');
  lab.sh(lab.prod, 'chown oracle:oinstall /vol/backup');
  lab.sql(lab.prod, 'SHUTDOWN IMMEDIATE;');
  lab.sql(lab.prod, 'STARTUP MOUNT;');
  lab.sql(lab.prod, 'ALTER DATABASE ARCHIVELOG;');
  lab.sql(lab.prod, 'ALTER DATABASE OPEN;');
});

const rman = (...lines: string[]) => lab.sh(lab.prod, `rman target / <<'EOF'\n${lines.join('\n')}\nEOF`);
const sql = (statement: string) => lab.sql(lab.prod, statement);
const currentScn = () => Number(/\d{5,}/.exec(sql('SELECT current_scn FROM v$database;'))![0]);

function secondIncarnation(): void {
  sql('CREATE TABLE system.orders (id NUMBER);');
  sql('COMMIT;');
  rman("BACKUP DATABASE FORMAT '/vol/backup/db_%U' PLUS ARCHIVELOG;");
  sql('INSERT INTO system.orders VALUES (2);');
  sql('COMMIT;');
  sql('ALTER SYSTEM SWITCH LOGFILE;');
  const target = currentScn();
  sql('INSERT INTO system.orders VALUES (3);');
  sql('COMMIT;');
  sql('ALTER SYSTEM SWITCH LOGFILE;');
  sql('SHUTDOWN IMMEDIATE;');
  sql('STARTUP MOUNT;');
  rman(`RUN { SET UNTIL SCN ${target}; RESTORE DATABASE; RECOVER DATABASE; }`);
  sql('ALTER DATABASE OPEN RESETLOGS;');
}

describe('DB Key without a recovery catalog', () => {
  it('is the incarnation key on every row of LIST INCARNATION', () => {
    secondIncarnation();
    const out = rman('LIST INCARNATION;');
    expect(out).toMatch(/^1\s+1\s+ORCL\s+\d+\s+PARENT/m);
    expect(out).toMatch(/^2\s+2\s+ORCL\s+\d+\s+CURRENT/m);
  });

  it('LIST DB_UNIQUE_NAME OF DATABASE prints the table with the key of the current incarnation', () => {
    secondIncarnation();
    const out = rman('LIST DB_UNIQUE_NAME OF DATABASE;');
    expect(out).toContain('List of Databases\nDB Key  DB Name  DB ID            Database Role    Db_unique_name\n------- ------- ----------------- ---------------  ------------------\n2       ORCL     ');
    expect(out).toMatch(/^2       ORCL     \d+\s+PRIMARY          ORCL\s*$/m);
    expect(out).not.toContain('RMAN-06171');
  });

  it('LIST DB_UNIQUE_NAME ALL is the same statement', () => {
    secondIncarnation();
    const all = rman('LIST DB_UNIQUE_NAME ALL;');
    expect(all).toMatch(/^2       ORCL     \d+\s+PRIMARY          ORCL\s*$/m);
  });

  it('prints the row with the padding of the real tool', () => {
    const out = rman('LIST DB_UNIQUE_NAME OF DATABASE;');
    expect(out).toMatch(/^1       ORCL     \d{10}       PRIMARY          ORCL                $/m);
  });

  it('witness: with one incarnation both lists say DB Key 1', () => {
    expect(rman('LIST INCARNATION;')).toMatch(/^1\s+1\s+ORCL\s+\d+\s+CURRENT/m);
  });
});
