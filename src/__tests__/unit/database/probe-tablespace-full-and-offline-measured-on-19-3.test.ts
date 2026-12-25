/**
 * Tablespace plein, extension automatique et tablespace hors ligne, mesures sur une Oracle 19.3 reelle (docker) : ORA-01653 nomme la taille de la prochaine extension (128 blocs apres
 * seize extensions de 8) et met le curseur sous le nom de la table ; un fichier s'agrandit par multiples de NEXT ; ORA-00376 met le curseur sous le nom de la table.
 * Discrimination : 3 des 4 cas tombent avec les sources d'avant ; le TEMOIN (le tablespace revient en ligne) passe des deux cotes.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;
const FILE = '/u01/app/oracle/oradata/ORCL/placard01.dbf';
const FILL = "INSERT INTO agd.objets\nSELECT LEVEL, RPAD('x', 200, '.') FROM dual CONNECT BY LEVEL <= 20000";

const sql = async (...lines: string[]): Promise<string> => (await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 150\n${lines.join('\n')}\nEXIT\nEOF`)).replace(/[ \t]+\n/g, '\n');
const flat = (text: string): string => text.replace(/\s+/g, ' ');

beforeAll(async () => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await sql(`CREATE TABLESPACE placard DATAFILE '${FILE}' SIZE 2M;`, 'CREATE USER agd IDENTIFIED BY agd QUOTA UNLIMITED ON placard;', 'CREATE TABLE agd.objets (id NUMBER, texte VARCHAR2(200)) TABLESPACE placard;');
});

describe('a small tablespace', () => {
  it('ORA-01653 announces the next extent, caret under the table name', async () => {
    const out = await sql(`${FILL};`);
    expect(flat(out)).toContain('ORA-01653: unable to extend table AGD.OBJETS by 128 in tablespace PLACARD');
    expect(out).toContain(`INSERT INTO agd.objets\n${' '.repeat(16)}*\nERROR at line 1:`);
  });

  it('the file grows by whole NEXT increments', async () => {
    const out = await sql(`ALTER DATABASE DATAFILE '${FILE}' AUTOEXTEND ON NEXT 1M MAXSIZE 20M;`, `${FILL};`, 'COMMIT;', "SELECT 'mo=' || bytes/1024/1024 || '.' FROM dba_data_files WHERE tablespace_name = 'PLACARD';");
    expect(out).toContain('20000 rows created.');
    expect(out).toMatch(/mo=\d+\.$/m);
  });

  it('ORA-00376 puts the caret under the table name', async () => {
    const statement = 'SELECT COUNT(*) FROM agd.objets';
    const out = await sql('ALTER TABLESPACE placard OFFLINE;', `${statement};`);
    expect(out).toMatch(new RegExp(`\\n {25}\\*\\nERROR at line 1:\\nORA-00376: file \\d+ cannot be read at this time`));
  });

  it('WITNESS: back online, the rows are there', async () => {
    expect(await sql('ALTER TABLESPACE placard ONLINE;', 'SELECT COUNT(*) FROM agd.objets;')).toMatch(/^\s+20000$/m);
  });
});
