/**
 * Sonde : un lab Oracle enregistre puis rouvert retrouve tout ce que le
 * fichier de controle portait — la configuration de RMAN, le referentiel des
 * sauvegardes, les journaux archives, la numerotation des redo logs — et la
 * base dans l'etat ou elle etait, fichiers perdus et blocs ecrases compris.
 *
 * Mesure avant le correctif, sur le lab du livre RMAN rejoue en entier puis
 * exporte et rouvert : `SHOW ALL` ne montrait que des valeurs `# default`,
 * `LIST BACKUP SUMMARY` repondait `specification does not match any backup in
 * the repository`, `V$ARCHIVED_LOG` et `V$LOG_HISTORY` etaient vides, la
 * sequence courante repartait a 1, un COMMIT encore dans le redo en ligne
 * n'etait plus rejouable, l'horloge avancee par `date -s` revenait a l'heure
 * de l'hote, et le script d'amorcage recreait un `control02.ctl` que la base
 * n'utilise plus.
 *
 * Les redo logs en ligne recrees par OPEN RESETLOGS apres leur perte, et les
 * fichiers de la base en `rw-r-----`, viennent de la capture 19.3 `p33`
 * (`Clearing online redo logfile 1 complete`).
 *
 * Discrimination (`git stash`) : 11 des 12 premiers cas
 * tombent avant le correctif ; le journal d'alerte (avant-dernier cas) et les vues posees sur
 * un tablespace cree (dernier cas : rejouees avant que les fichiers de donnees existent, elles tombaient en ORA-01116 sans un mot, et le compte
 * suivant reprenait un USER_ID deja pris) tombent chacun avec les sources d'avant leur propre correctif. Passe des deux cotes : la base intacte, qui n'exporte
 * aucun enregistrement (non-regression : les fichiers de lab existants ne
 * grossissent pas).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { DeviceCatalogRegistry } from '@/terminal/subshells/rman/catalog/DeviceCatalogRegistry';
import { BackupKey } from '@/terminal/subshells/rman/values/BackupKey';

const ORADATA = '/u01/app/oracle/oradata/ORCL';
let server: LinuxServer;

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  EquipmentRegistry.getInstance().clear();
  resetAllOracleInstances();
  BackupKey._reset();
  server = new LinuxServer('linux-server', 'SRV-ORA');
  getOracleDatabase(server.getId());
});

const as = (user: string, command: string): Promise<string> => server.executeCommandInSession(command, server.openShellSession({ user }));
const sql = (text: string) => as('oracle', `sqlplus -s / as sysdba <<'EOF'\nSET HEADING OFF FEEDBACK OFF PAGESIZE 0\n${text}\nEOF`);
const rman = (text: string) => as('oracle', `rman target / <<'EOF'\n${text}\nEOF`);
const words = (text: string) => text.trim().split(/\s+/);

async function reopen(): Promise<TopologyExport['devices'][number]> {
  const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), []))) as TopologyExport;
  resetAllOracleInstances();
  BackupKey._reset();
  EquipmentRegistry.getInstance().clear();
  const result = await importTopology(json);
  server = [...result.deviceInstances.values()][0] as LinuxServer;
  return json.devices[0];
}

async function archiveLogMode(): Promise<void> {
  await sql('SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;');
}

const LISTING = /^(List of|=====|\d|\s+BP Key|\s+Piece|\s+\d+ |RMAN>|BS|Key)/;
const listed = (text: string) => text.split('\n').filter((line) => LISTING.test(line)).join('\n');

describe('un lab Oracle rouvert retrouve ce que RMAN savait', () => {
  it('la configuration posee par CONFIGURE est la meme', async () => {
    await rman("CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 14 DAYS;\nCONFIGURE DEVICE TYPE DISK PARALLELISM 2;\nCONFIGURE CHANNEL DEVICE TYPE DISK FORMAT '/home/oracle/%U.bkp';\nCONFIGURE EXCLUDE FOR TABLESPACE users;");
    const before = (await rman('SHOW ALL;')).split('\n').filter((line) => line.startsWith('CONFIGURE'));
    const stored = await sql('SELECT conf#, name, value FROM v$rman_configuration;');
    await reopen();
    expect((await rman('SHOW ALL;')).split('\n').filter((line) => line.startsWith('CONFIGURE'))).toEqual(before);
    expect(await sql('SELECT conf#, name, value FROM v$rman_configuration;')).toBe(stored);
    expect(before).toContain('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 14 DAYS;');
  });

  it('LIST BACKUP est identique et la cle suivante ne reprend pas une cle prise', async () => {
    await rman('BACKUP DATAFILE 4;');
    const before = listed(await rman('LIST BACKUP;'));
    const pieces = words(await sql('SELECT COUNT(*) FROM v$backup_piece;'));
    await reopen();
    expect(listed(await rman('LIST BACKUP;'))).toBe(before);
    expect(before).toMatch(/BP Key: 1 /);
    expect(words(await sql('SELECT COUNT(*) FROM v$backup_piece;'))).toEqual(pieces);
    await rman('BACKUP DATAFILE 4;');
    const keys = words(await sql('SELECT recid FROM v$backup_piece ORDER BY recid;'));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('les pieces de la zone de recuperation rapide sont encore sur le disque', async () => {
    await rman('BACKUP DATAFILE 4;');
    await reopen();
    const output = await rman('CROSSCHECK BACKUP;');
    expect(output).toMatch(/found to be 'AVAILABLE'\nbackup piece handle=\/u01\/app\/oracle\/fast_recovery_area\//);
    expect(output).not.toContain('EXPIRED');
  });

  it('les journaux archives et la sequence courante continuent', async () => {
    await archiveLogMode();
    await sql('ALTER SYSTEM SWITCH LOGFILE;\nALTER SYSTEM SWITCH LOGFILE;');
    const query = 'SELECT group#, sequence#, status FROM v$log ORDER BY group#;\nSELECT recid, sequence#, name FROM v$archived_log ORDER BY recid;\nSELECT MAX(sequence#) FROM v$log_history;';
    const before = await sql(query);
    await reopen();
    expect(await sql(query)).toBe(before);
    expect(before).toMatch(/3 CURRENT/);
    await sql('ALTER SYSTEM SWITCH LOGFILE;');
    expect(words(await sql('SELECT MAX(sequence#) FROM v$archived_log;'))).toEqual(['3']);
  });

  it('un COMMIT encore dans le redo en ligne est rejoue par RECOVER apres la reouverture', async () => {
    await archiveLogMode();
    await sql('CREATE TABLE t1 (n NUMBER) TABLESPACE users;\nINSERT INTO t1 VALUES (1);\nCOMMIT;');
    await rman('BACKUP DATABASE;');
    await sql('INSERT INTO t1 VALUES (2);\nCOMMIT;');
    await reopen();
    await as('oracle', `rm ${ORADATA}/users01.dbf`);
    await rman('ALTER DATABASE DATAFILE 4 OFFLINE;\nRESTORE DATAFILE 4;\nRECOVER DATAFILE 4;\nALTER DATABASE DATAFILE 4 ONLINE;');
    expect(words(await sql('SELECT COUNT(*), SUM(n) FROM t1;'))).toEqual(['2', '3']);
  });

  it('un fichier perdu est encore perdu, un bloc ecrase est encore ecrase', async () => {
    await as('oracle', `dd if=/dev/urandom of=${ORADATA}/sysaux01.dbf bs=8192 seek=20 count=1 conv=notrunc`);
    await as('oracle', `rm ${ORADATA}/users01.dbf`);
    await reopen();
    expect(await as('oracle', `ls ${ORADATA}`)).not.toContain('users01.dbf');
    expect(await rman('VALIDATE DATAFILE 2;')).toMatch(/^2 +FAILED/m);
  });

  it('les pannes diagnostiquees gardent leur numero', async () => {
    await as('oracle', `dd if=/dev/urandom of=${ORADATA}/users01.dbf bs=8192 seek=20 count=1 conv=notrunc`);
    await rman('VALIDATE DATAFILE 4;\nLIST FAILURE;');
    const query = 'SELECT failure_id, status FROM v$ir_failure ORDER BY failure_id;';
    const before = await sql(query);
    await reopen();
    expect(before).toMatch(/OPEN/);
    expect(await sql(query)).toBe(before);
  });

  it('une base intacte n\'exporte aucun enregistrement', async () => {
    const device = await reopen();
    expect(device.oracleControlFile).toBeUndefined();
  });

  it('une horloge avancee par date -s reste avancee', async () => {
    await as('root', "date -s '+15 days'");
    const before = server.getSystemClockMs();
    await reopen();
    expect(Math.abs(server.getSystemClockMs() - before)).toBeLessThan(1000);
  });

  it('un fichier de controle abandonne ne reapparait pas', async () => {
    await sql(`ALTER SYSTEM SET control_files='${ORADATA}/control01.ctl' SCOPE=SPFILE;\nSHUTDOWN IMMEDIATE`);
    await as('oracle', `rm ${ORADATA}/control02.ctl`);
    await sql('STARTUP');
    await reopen();
    const files = await as('oracle', `ls ${ORADATA}`);
    expect(files).toContain('control01.ctl');
    expect(files).not.toContain('control02.ctl');
  });
});

describe('OPEN RESETLOGS et les fichiers de la base', () => {
  it('les redo logs perdus sont recrees a l\'ouverture', async () => {
    await archiveLogMode();
    await rman('BACKUP DATABASE PLUS ARCHIVELOG;');
    await sql('SHUTDOWN IMMEDIATE');
    await as('oracle', `rm ${ORADATA}/redo0*.log`);
    await sql('STARTUP MOUNT');
    await rman('RESTORE DATABASE;\nRECOVER DATABASE UNTIL CANCEL;\nRECOVER DATABASE UNTIL SEQUENCE 2 THREAD 1;');
    await sql('ALTER DATABASE OPEN RESETLOGS;');
    expect(words(await as('oracle', `ls ${ORADATA} | grep --color=never redo`))).toEqual(['redo01.log', 'redo02.log', 'redo03.log']);
  });

  it('les fichiers de donnees, de controle et de redo sont en rw-r-----', async () => {
    const modes = new Set((await as('oracle', `ls -l ${ORADATA}`)).split('\n').slice(1).filter(Boolean).map((line) => line.slice(0, 10)));
    expect([...modes]).toEqual(['-rw-r-----']);
  });

  it('reopens with its alert log: the same entries at the same instants, and the next one is appended', async () => {
    await sql("ALTER SYSTEM SET open_cursors = 451 SCOPE = MEMORY;\nCREATE TABLESPACE garage DATAFILE '/u01/app/oracle/oradata/ORCL/garage01.dbf' SIZE 5M;");
    const file = 'cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';
    const before = await as('oracle', file);
    expect(before).toContain('ALTER SYSTEM SET open_cursors=451 SCOPE=MEMORY;');
    await reopen();
    expect(await as('oracle', file)).toBe(before);
    expect(await sql("SELECT COUNT(*) FROM v$diag_alert_ext WHERE message_text LIKE '%open_cursors=451%';")).toMatch(/^\s*1\s*$/);
    await sql('ALTER SYSTEM SET open_cursors = 452 SCOPE = MEMORY;');
    const after = await as('oracle', file);
    expect(after.startsWith(before)).toBe(true);
    expect(after).toContain('open_cursors=452');
  });

  it('reopens with the views over tables of its own tablespaces, numbers the next account after the last one, and rewrites no index of a constraint', async () => {
    await sql("CREATE TABLESPACE garage DATAFILE '/u01/app/oracle/oradata/ORCL/garage01.dbf' SIZE 5M;\nCREATE USER gardien IDENTIFIED BY gardien QUOTA UNLIMITED ON garage;\nCREATE TABLE gardien.places (id NUMBER PRIMARY KEY, plaque VARCHAR2(10)) TABLESPACE garage;\nINSERT INTO gardien.places VALUES (1, 'AB-123-CD');\nCOMMIT;\nCREATE VIEW gardien.plaques AS SELECT plaque FROM gardien.places WITH READ ONLY;");
    const saved = await reopen();
    expect((saved.oracle?.objects ?? []).filter(({ kind }) => kind === 'INDEX')).toEqual([]);
    expect(await sql('SELECT * FROM gardien.plaques;')).toMatch(/^AB-123-CD$/m);
    await sql('CREATE USER remplacant IDENTIFIED BY remplacant;');
    expect(await sql("SELECT COUNT(DISTINCT user_id) FROM dba_users WHERE username IN ('GARDIEN', 'REMPLACANT');")).toMatch(/^\s*2\s*$/);
  });
});
