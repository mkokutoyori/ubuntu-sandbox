/**
 * Droits par colonne sur une VUE, et VPD de colonne avec DBMS_RLS.ALL_ROWS, mesures sur une Oracle 19.3 reelle (docker).
 * - GRANT ... INSERT (col), UPDATE (col) ON vue : accepte, note dans DBA_COL_PRIVS, applique ; une colonne inconnue refuse l'ordre ENTIER (aucun droit laisse derriere).
 * - la colonne calculee d'une vue : ORA-01031 sans droit sur elle, ORA-01733 avec.
 * - sec_relevant_cols_opt => ALL_ROWS : toutes les lignes reviennent, la colonne sensible vaut NULL hors du predicat ; reserve aux politiques SELECT qui nomment des colonnes (ORA-28104).
 * Discrimination : avec les sources d'avant, 5 des 7 cas tombent ; passent des deux cotes la colonne calculee (non-regression) et le TEMOIN (sans l'option, les lignes elles-memes disparaissent).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;
const sql = async (...lines: string[]): Promise<string> => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 120\n${lines.join('\n')}\nEXIT\nEOF`);
const KARIM = 'CONNECT karim/karim';

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await sql(
    'CREATE USER hotel IDENTIFIED BY hotel QUOTA UNLIMITED ON users;', 'CREATE USER karim IDENTIFIED BY karim;', 'CREATE ROLE reception;', 'GRANT CREATE SESSION, reception TO karim;',
    'CREATE TABLE hotel.clients (id NUMBER PRIMARY KEY, nom VARCHAR2(20), courriel VARCHAR2(30), carte VARCHAR2(30));',
    "INSERT INTO hotel.clients VALUES (1, 'Dupin', 'd@x', '4970-1012-3456-7890');", 'COMMIT;',
    "CREATE VIEW hotel.guichet AS SELECT id, nom, courriel, 'XXXX-' || SUBSTR(carte, -4) AS carte FROM hotel.clients;",
    'CREATE TABLE hotel.employes (nom VARCHAR2(20), service VARCHAR2(12), salaire NUMBER, compte VARCHAR2(20));',
    "INSERT INTO hotel.employes VALUES ('Karim', 'RECEPTION', 2100, 'KARIM');", "INSERT INTO hotel.employes VALUES ('Odile', 'DIRECTION', 4200, 'ODILE');", 'COMMIT;', 'GRANT SELECT ON hotel.employes TO karim;',
    "CREATE FUNCTION hotel.ma_fiche (s VARCHAR2, o VARCHAR2) RETURN VARCHAR2 IS\nBEGIN\n  RETURN 'compte = SYS_CONTEXT(''USERENV'', ''SESSION_USER'')';\nEND;\n/",
  );
});

const policy = (...options: string[]): string => `EXEC DBMS_RLS.ADD_POLICY('HOTEL', 'EMPLOYES', 'P', 'HOTEL', 'MA_FICHE'${options.map(option => `, ${option}`).join('')})`;
const ALL_ROWS = 'sec_relevant_cols_opt => DBMS_RLS.ALL_ROWS';

describe('column grants on a view', () => {
  it('are accepted, recorded and enforced', async () => {
    const granted = await sql('GRANT SELECT, INSERT (id, nom, courriel), UPDATE (nom, courriel) ON hotel.guichet TO reception;',
      "SELECT column_name || '/' || privilege AS c FROM dba_col_privs WHERE table_name = 'GUICHET' ORDER BY 1;");
    for (const line of ['Grant succeeded.', 'COURRIEL/INSERT', 'COURRIEL/UPDATE', 'ID/INSERT', 'NOM/INSERT', 'NOM/UPDATE']) expect(granted.split('\n').map(text => text.trimEnd())).toContain(line);
    const used = await sql(KARIM, "UPDATE hotel.guichet SET courriel = 'z@x' WHERE id = 1;", "INSERT INTO hotel.guichet (id, nom, courriel) VALUES (2, 'Noel', 'n@x');");
    expect(used).toMatch(/1 row updated\.[\s\S]*1 row created\./);
    expect(await sql(KARIM, 'UPDATE hotel.guichet SET id = 9 WHERE id = 1;')).toContain('ORA-01031');
    expect(await sql(KARIM, "INSERT INTO hotel.guichet VALUES (4, 'a', 'b', 'c');")).toContain('ORA-01031');
  });

  it('refuse the whole statement when one column does not exist', async () => {
    const refused = await sql('GRANT SELECT, INSERT (id), UPDATE (nom, zorglub) ON hotel.guichet TO reception;');
    expect(refused).toContain('ORA-00904: "ZORGLUB": invalid identifier');
    const left = await sql('SET HEADING OFF', "SELECT 'reste ' || ((SELECT COUNT(*) FROM dba_tab_privs WHERE table_name = 'GUICHET') + (SELECT COUNT(*) FROM dba_col_privs WHERE table_name = 'GUICHET')) FROM dual;");
    expect(left).toMatch(/^reste 0$/m);
  });

  it('a computed column answers ORA-01031 without the privilege, ORA-01733 under the column with it', async () => {
    await sql('GRANT SELECT, UPDATE (nom) ON hotel.guichet TO reception;');
    expect(await sql(KARIM, "UPDATE hotel.guichet SET carte = 'x' WHERE id = 1;")).toMatch(/ORA-01031/);
    await sql('GRANT UPDATE ON hotel.guichet TO reception;');
    expect(await sql(KARIM, "UPDATE hotel.guichet SET carte = 'x' WHERE id = 1;")).toMatch(/^ {25}\*\nERROR at line 1:\nORA-01733: virtual column not allowed here/m);
  });
});

describe('column-level VPD', () => {
  it('ALL_ROWS keeps every row and hides the column outside the predicate', async () => {
    expect(await sql(policy("statement_types => 'SELECT'", "sec_relevant_cols => 'SALAIRE'", ALL_ROWS))).toContain('PL/SQL procedure successfully completed.');
    const seen = await sql(KARIM, 'SELECT nom, salaire FROM hotel.employes;', 'SELECT COUNT(*), AVG(salaire) FROM hotel.employes;', "SELECT nom, NVL(TO_CHAR(salaire), 'cache') AS s FROM hotel.employes WHERE service = 'DIRECTION';");
    expect(seen).toMatch(/^Karim\s+2100$/m);
    expect(seen).toMatch(/^Odile\s*$/m);
    expect(seen).toMatch(/^\s+2\s+2100$/m);
    expect(seen).toMatch(/^Odile\s+cache$/m);
    expect(await sql(KARIM, 'SELECT nom FROM hotel.employes WHERE salaire > 3000;')).toContain('no rows selected');
  });

  it('DBA_SEC_RELEVANT_COLS names the option', async () => {
    await sql(policy("statement_types => 'SELECT'", "sec_relevant_cols => 'SALAIRE'", ALL_ROWS));
    expect(await sql("SELECT sec_rel_column || '=' || column_option AS c FROM dba_sec_relevant_cols WHERE object_name = 'EMPLOYES';")).toContain('SALAIRE=ALL_ROWS');
  });

  it('ALL_ROWS is refused without columns, or for anything but SELECT', async () => {
    for (const options of [["statement_types => 'SELECT'", ALL_ROWS], ["sec_relevant_cols => 'SALAIRE'", ALL_ROWS]]) {
      expect(await sql(policy(...options))).toContain('ORA-28104: input value for sec_relevant_cols_opt is not valid\nORA-06512: at "SYS.DBMS_RLS_INT", line 23\nORA-06512: at "SYS.DBMS_RLS", line 54\nORA-06512: at line 1');
    }
  });

  it('WITNESS: without the option the rows themselves disappear', async () => {
    await sql(policy("statement_types => 'SELECT'", "sec_relevant_cols => 'SALAIRE'"));
    expect(await sql(KARIM, 'SELECT COUNT(salaire) AS n, COUNT(*) AS m FROM hotel.employes;')).toMatch(/^\s+1\s+1$/m);
    expect(await sql(KARIM, 'SELECT COUNT(nom) AS n FROM hotel.employes;')).toMatch(/^\s+2$/m);
  });
});
