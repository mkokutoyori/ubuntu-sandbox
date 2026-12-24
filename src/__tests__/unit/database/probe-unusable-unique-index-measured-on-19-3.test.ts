/**
 * Index UNIQUE inutilisable apres ALTER TABLE MOVE, mesure sur une Oracle 19.3 reelle (docker) : INSERT, INSERT … SELECT et UPDATE de la cle rendent ORA-01502, l'UPDATE d'une autre
 * colonne passe, et un index NON unique inutilisable n'empeche rien (skip_unusable_indexes = TRUE).
 * Discrimination : 2 des 3 cas tombent avec les sources d'avant ; le TEMOIN (index non unique) passe des deux cotes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;
const sql = async (...lines: string[]): Promise<string> => (await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`)).replace(/\s+/g, ' ');
const REFUSED = "ORA-01502: index 'SYSTEM.AGD_PK' or partition of such index is in unusable state";

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE TABLE system.agd_f (id NUMBER CONSTRAINT agd_pk PRIMARY KEY, v NUMBER);', 'CREATE INDEX system.agd_v ON system.agd_f (v);', 'INSERT INTO system.agd_f VALUES (1, 1);', 'COMMIT;', 'ALTER TABLE system.agd_f MOVE;');
});

describe('a primary key whose index is unusable', () => {
  it('refuses new rows until the index is rebuilt', async () => {
    expect(await sql('INSERT INTO system.agd_f VALUES (2, 1);')).toContain(REFUSED);
    expect(await sql('INSERT INTO system.agd_f SELECT 3, 1 FROM dual;')).toContain(REFUSED);
    await sql('ALTER INDEX system.agd_pk REBUILD;');
    expect(await sql('INSERT INTO system.agd_f VALUES (2, 1);')).toContain('1 row created.');
  });

  it('refuses a new key, not another column', async () => {
    expect(await sql('UPDATE system.agd_f SET v = 2;')).toContain('1 row updated.');
    expect(await sql('UPDATE system.agd_f SET id = 9;')).toContain(REFUSED);
  });

  it('WITNESS: a non-unique unusable index does not stop anything', async () => {
    expect(await sql('ALTER INDEX system.agd_pk REBUILD;', 'INSERT INTO system.agd_f VALUES (2, 1);', 'SELECT status FROM dba_indexes WHERE index_name = \'AGD_V\';')).toMatch(/1 row created\..*UNUSABLE/);
  });
});
