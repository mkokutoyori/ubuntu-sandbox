/**
 * Journal d'alerte, mesure sur une Oracle 19.3 reelle (docker) : ALTER SYSTEM SET et RESET s'y inscrivent, valeur entre apostrophes pour un texte, nue pour un nombre, COMMENT avant SCOPE ;
 * un tablespace plein y laisse « ORA-1653: unable to extend table … ».
 * Discrimination : 2 des 3 cas tombent avec les sources d'avant ; le TEMOIN (un CREATE TABLESPACE est journalise) passe des deux cotes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;
const sql = async (...lines: string[]): Promise<string> => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const alertLog = async (): Promise<string[]> => (await server.executeCommand('cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log')).split('\n');

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await sql("CREATE TABLESPACE minibar DATAFILE '/u01/app/oracle/oradata/ORCL/minibar01.dbf' SIZE 2M;", 'CREATE TABLE system.journal (texte VARCHAR2(200)) TABLESPACE minibar;');
});

describe('the alert log', () => {
  it('records every parameter change as it was asked', async () => {
    await sql(
      "ALTER SYSTEM SET open_cursors = 400 COMMENT = 'hotel' SCOPE = BOTH;", 'ALTER SYSTEM SET processes = 250 SCOPE = SPFILE;', 'ALTER SYSTEM SET resource_limit = true SCOPE = MEMORY;',
      "ALTER SYSTEM SET cursor_sharing = 'force' SCOPE = MEMORY;", 'ALTER SYSTEM SET undo_retention = 1800;', 'ALTER SYSTEM RESET undo_retention SCOPE = SPFILE;',
    );
    expect(await alertLog()).toEqual(expect.arrayContaining([
      "ALTER SYSTEM SET open_cursors=400 COMMENT='hotel' SCOPE=BOTH;", 'ALTER SYSTEM SET processes=250 SCOPE=SPFILE;', 'ALTER SYSTEM SET resource_limit=TRUE SCOPE=MEMORY;',
      "ALTER SYSTEM SET cursor_sharing='force' SCOPE=MEMORY;", 'ALTER SYSTEM SET undo_retention=1800 SCOPE=BOTH;', 'ALTER SYSTEM RESET undo_retention SCOPE=SPFILE;',
    ]));
  });

  it('records a full tablespace', async () => {
    await sql("INSERT INTO system.journal SELECT RPAD('x', 200, '.') FROM dual CONNECT BY LEVEL <= 20000;");
    expect(await alertLog()).toContain('ORA-1653: unable to extend table SYSTEM.JOURNAL by 128 in tablespace MINIBAR ');
  });

  it('WITNESS: a CREATE TABLESPACE is journaled', async () => {
    expect((await alertLog()).join('\n')).toContain('Completed: CREATE TABLESPACE minibar');
  });
});
