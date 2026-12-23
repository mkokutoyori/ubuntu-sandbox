/**
 * Probe: the RMAN recovery catalog is a real schema in a real database.
 *
 * Authority: transcripts of Oracle 19.3 (scripts p36 to p41: a target
 * database and a catalog owner reached through Oracle Net), and for the
 * RC_ views the 19c Backup and Recovery Reference.
 *
 * Measured before the change: CREATE CATALOG made a handful of RC_ TABLES
 * that nothing read back; LIST, REPORT and RESTORE CONTROLFILE ignored
 * them; stored scripts lived in the memory of the target machine;
 * REGISTER typed twice succeeded; an unregistered database could back up
 * under a catalog; BACKUP ... KEEP FOREVER was refused in every case and
 * V$BACKUP_SET said KEEP = NO about a set LIST BACKUP shows as kept.
 *
 * Discrimination (git stash): 17 of the 20 cases fall. Passing either way:
 * - "leaves the bare message without a catalog" and "is not without a
 *   catalog" (witnesses: the lab answers the same as before when no
 *   catalog is connected);
 * - "FOREVER needs the catalog" (non-regression: RMAN-06522 stays).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
let login: string;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
  lab = await buildRmanLab();
  lab.sh(lab.dr, 'lsnrctl start');
  lab.sql(lab.dr, 'CREATE USER rco IDENTIFIED BY rco QUOTA UNLIMITED ON users; GRANT RECOVERY_CATALOG_OWNER TO rco; GRANT CREATE SESSION TO rco;');
  login = `catalog rco/rco@//${lab.drIp}:1521/ORCL`;
});

const typed = (options: string, script: string): string => lab.sh(lab.prod, `rman ${options} <<'EOF'\n${script}\nEOF`);
const underCatalog = (script: string): string => typed(`target / ${login}`, script);
const registered = (): string => underCatalog('create catalog;\nregister database;');
const catalogSql = (query: string): string => lab.sql(lab.dr, query);
const dbId = (): string => /\d{6,}/.exec(lab.sql(lab.prod, 'SELECT dbid FROM v$database;'))![0];

describe('the schema', () => {
  it('holds tables, and the RC_ names are views', () => {
    registered();
    expect(catalogSql("SELECT view_name FROM all_views WHERE owner = 'RCO' AND view_name = 'RC_DATABASE';")).toContain('RC_DATABASE');
    expect(catalogSql("SELECT table_name FROM all_tables WHERE owner = 'RCO' AND table_name LIKE 'RC\\_%' ESCAPE '\\';")).toContain('no rows selected');
  });

  it('is asked for by every command when it does not exist', () => {
    const out = underCatalog('register database;');
    expect(out).toMatch(/RMAN-03002: failure of register command at/);
    expect(out).toContain('RMAN-06428');
  });

  it('is dropped only when DROP CATALOG is typed twice', () => {
    registered();
    expect(underCatalog('drop catalog;')).toContain('enter DROP CATALOG command again to confirm catalog removal');
    expect(catalogSql('SELECT name FROM rco.rc_database;')).toContain('ORCL');
    underCatalog('drop catalog;\ndrop catalog;');
    expect(catalogSql('SELECT name FROM rco.rc_database;')).toContain('ORA-00942');
  });
});

describe('registration', () => {
  it('is refused the second time', () => {
    registered();
    expect(underCatalog('register database;')).toContain('RMAN-20002: target database already registered in recovery catalog');
  });

  it('is required before a backup', () => {
    const out = underCatalog('create catalog;\nbackup datafile 4;');
    expect(out).toContain('RMAN-06004: Oracle error from recovery catalog database: RMAN-20001: target database not found in recovery catalog');
    expect(out).not.toContain('Finished backup');
  });

  it('ends with UNREGISTER DATABASE', () => {
    registered();
    expect(underCatalog('unregister database noprompt;')).toContain('database unregistered from the recovery catalog');
    expect(catalogSql('SELECT name FROM rco.rc_database;')).toContain('no rows selected');
  });
});

describe('the catalog follows the control file', () => {
  it('records a backup and gives it a key of its own', () => {
    registered();
    const out = underCatalog("backup datafile 4 tag 'JOUR';\nlist backup of datafile 4 summary;");
    const key = /^(\d+)\s+B\s+F\s+A\s+DISK.*JOUR/m.exec(out)?.[1];
    expect(Number(key)).toBeGreaterThan(1);
    expect(catalogSql('SELECT bs_key FROM rco.rc_backup_set;')).toMatch(new RegExp(`^\\s*${key}\\s*$`, 'm'));
  });

  it('announces a full resync after a structural change', () => {
    registered();
    const out = underCatalog("alter tablespace users add datafile '/u01/app/oracle/oradata/ORCL/users02.dbf' size 10M;");
    expect(out).toMatch(/Statement processed\nstarting full resync of recovery catalog\nfull resync complete/);
    expect(catalogSql('SELECT name FROM rco.rc_datafile;')).toContain('users02.dbf');
  });

  it('answers without the target once the DBID is given', () => {
    registered();
    underCatalog("backup datafile 4 tag 'JOUR';");
    const id = dbId();
    const out = typed(login, `list backup;\nset dbid ${id};\nlist backup summary;\nreport schema;`);
    expect(out).toContain('RMAN-06171: not connected to target database');
    expect(out).toContain(`database name is "ORCL" and DBID is ${id}`);
    expect(out).toMatch(/^\d+\s+B\s+F\s+A\s+DISK.*JOUR/m);
    expect(out).toContain('/u01/app/oracle/oradata/ORCL/system01.dbf');
  });

  it('prefixes a failed lookup with RMAN-06004', () => {
    registered();
    expect(underCatalog('list backupset 999;')).toContain('RMAN-06004: Oracle error from recovery catalog database: RMAN-20215: backup set not found');
  });

  it('leaves the bare message without a catalog', () => {
    const out = typed('target /', 'list backupset 999;');
    expect(out).toMatch(/^RMAN-20215: backup set not found$/m);
  });
});

describe('a lost control file', () => {
  it('is restored from NOMOUNT without a DBID and without AUTOBACKUP', () => {
    registered();
    underCatalog('backup database;\nbackup current controlfile;');
    const out = underCatalog('startup force nomount;\nlist backup summary;\nshow all;\nrestore controlfile;\nalter database mount;');
    expect(out).toMatch(/^\d+\s+B\s+F\s+A\s+DISK/m);
    expect(out).not.toContain('CONFIGURE SNAPSHOT CONTROLFILE');
    expect(out).toContain('output file name=/u01/app/oracle/oradata/ORCL/control01.ctl');
    expect(out).toContain('Finished restore');
    expect(out).toContain('Statement processed');
  });

  it('is not without a catalog', () => {
    typed('target /', 'backup current controlfile;');
    expect(typed('target /', 'startup force nomount;\nrestore controlfile;')).toContain('RMAN-06563');
  });
});

describe('stored scripts', () => {
  it('keep the text as it was typed, on the catalog database', () => {
    registered();
    const out = underCatalog("create script multi {\n  # une remarque\n  backup datafile 4;\n}\ncreate script colle comment 'essai' { backup datafile 4;\n   delete noprompt obsolete; }\nprint script multi;\nprint script colle;");
    expect(out).toContain('printing stored script: multi\n{\n  # une remarque\n  backup datafile 4;\n}');
    expect(out).toContain('printing stored script: colle\n{ backup datafile 4;\n   delete noprompt obsolete; }');
    expect(catalogSql('SELECT text FROM rco.rc_stored_script_line;')).toContain('# une remarque');
  });

  it('go to a file and come from one', () => {
    registered();
    lab.sh(lab.prod, "echo 'backup datafile 4;' > /tmp/f.rman");
    const out = underCatalog("create script fichier from file '/tmp/f.rman';\nprint script fichier to file '/tmp/g.rman';\ncreate script rien from file '/tmp/absent.rman';");
    expect(out).toContain('script commands will be loaded from file /tmp/f.rman\ncreated script fichier');
    expect(out).toContain('RMAN-06703: could not open file: "/tmp/absent.rman" (reason=-2)\nLFI-00108: Open expect the file [absent][rman] to exist.');
    expect(lab.sh(lab.prod, 'cat /tmp/g.rman')).toContain('backup datafile 4;');
  });

  it('run from the command line, without a prompt', () => {
    registered();
    underCatalog('create script nuit { backup datafile 4; }');
    const out = lab.sh(lab.prod, `rman target / ${login} script nuit`);
    expect(out).toContain('executing script: nuit');
    expect(out).toContain('Finished backup');
    expect(out).not.toContain('RMAN>');
    expect(out).toContain('Recovery Manager complete.');
  });
});

describe('KEEP', () => {
  it('FOREVER needs the catalog', () => {
    expect(typed('target /', 'backup datafile 4 keep forever;')).toContain('RMAN-06522');
  });

  it('FOREVER is announced, listed, and seen by both views', () => {
    registered();
    const out = underCatalog("backup datafile 4 tag 'NOTAIRE' keep forever;\nlist backup of datafile 4;");
    expect(out).toContain('backup will never be obsolete');
    expect(out).toMatch(/^ {8}Keep: \w+ +Until: FOREVER {8}$/m);
    expect(lab.sql(lab.prod, 'SELECT DISTINCT keep FROM v$backup_set;')).toContain('YES');
    expect(catalogSql('SELECT DISTINCT keep FROM rco.rc_backup_set;')).toContain('YES');
  });

  it('UNTIL TIME shows in V$BACKUP_SET without a catalog, and NOKEEP removes it', () => {
    typed('target /', "backup datafile 4 tag 'AN' keep until time 'sysdate+365';");
    expect(lab.sql(lab.prod, 'SELECT DISTINCT keep FROM v$backup_set;')).toContain('YES');
    typed('target /', "change backup tag 'AN' nokeep;");
    expect(lab.sql(lab.prod, "SELECT count(*) nb FROM v$backup_set WHERE keep = 'YES';")).toMatch(/^\s*0$/m);
  });
});

describe('an image copy', () => {
  it('is in V$DATAFILE_COPY and not in CROSSCHECK BACKUP', () => {
    typed('target /', 'configure controlfile autobackup off;\nbackup as copy datafile 4;\nbackup datafile 4;');
    expect(lab.sql(lab.prod, 'SELECT file# FROM v$datafile_copy;')).toMatch(/^\s*4$/m);
    const out = typed('target /', 'crosscheck backup;');
    expect(out).toContain('Crosschecked 1 objects');
    expect(out).not.toContain('EXPIRED');
  });
});
