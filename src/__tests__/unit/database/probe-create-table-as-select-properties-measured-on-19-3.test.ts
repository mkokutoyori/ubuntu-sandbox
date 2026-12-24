/**
 * CREATE TABLE ... AS SELECT mesure sur une Oracle 19.3 reelle (docker) : la clause TABLESPACE (et les autres proprietes) avant AS, le quota refuse a l'ecriture de la premiere
 * extension (ORA-01950) ou au depassement (ORA-01536), la liste de colonnes avec contraintes, et ALTER TABLE MODIFY qui pose une contrainte en ligne.
 * Discrimination : 11 des 13 cas tombent avec les sources d'avant. Passent des deux cotes : le TEMOIN (CTAS sans propriete) et ORA-01730 (non-regression, deja rendu).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

const sql = async (...lines: string[]): Promise<string> => (await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 150\n${lines.join('\n')}\nEXIT\nEOF`)).replace(/\s+\n/g, '\n');
const refusal = (statement: string, column: number, message: string): string => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${message}`;

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await sql("CREATE TABLESPACE agd_t DATAFILE '/tmp/agd_t01.dbf' SIZE 10M;", 'CREATE USER agd IDENTIFIED BY agd DEFAULT TABLESPACE agd_t;', 'GRANT CREATE SESSION, CREATE TABLE TO agd;');
});

describe('CREATE TABLE AS SELECT', () => {
  it('WITNESS: a plain one is created', async () => {
    expect(await sql('CREATE TABLE system.a AS SELECT 1 n FROM dual;')).toContain('Table created.');
  });

  it('refuses the first extent without a quota, caret on the source table', async () => {
    const statement = 'CREATE TABLE agd.b TABLESPACE agd_t AS SELECT 1 n FROM dual';
    expect(await sql(`${statement};`)).toContain(refusal(statement, statement.indexOf('dual'), "ORA-01950: no privileges on tablespace 'AGD_T'"));
  });

  it('writes no extent for an empty result, so needs no quota', async () => {
    expect(await sql('CREATE TABLE agd.c TABLESPACE agd_t AS SELECT 1 n FROM dual WHERE 1=0;')).toContain('Table created.');
  });

  it('an unknown tablespace', async () => {
    expect(await sql('CREATE TABLE agd.d TABLESPACE nulle AS SELECT 1 n FROM dual;')).toContain("ORA-00959: tablespace 'NULLE' does not exist");
  });

  it('refuses beyond the quota, caret at the first column', async () => {
    const statement = "CREATE TABLE agd.h TABLESPACE agd_t AS SELECT level n, RPAD('x',500,'x') r FROM dual CONNECT BY level<=5000";
    expect(await sql('ALTER USER agd QUOTA 1M ON agd_t;', `${statement};`)).toContain(refusal(statement, 0, "ORA-01536: space quota exceeded for tablespace 'AGD_T'"));
  });

  it.each([
    'CREATE TABLE system.t PCTFREE 5 TABLESPACE agd_t NOLOGGING AS SELECT 1 a FROM dual',
    'CREATE TABLE system.t (x, y) TABLESPACE agd_t AS SELECT 1, 2 FROM dual',
    'CREATE TABLE system.t STORAGE (INITIAL 128K) TABLESPACE agd_t AS SELECT 1 a FROM dual',
    'CREATE TABLE system.t TABLESPACE agd_t AS (SELECT 1 a FROM dual)',
  ])('%s', async (statement) => {
    expect(await sql(`${statement};`, "SELECT 'tbs=' || tablespace_name FROM dba_tables WHERE owner='SYSTEM' AND table_name='T';")).toMatch(/Table created\.[\s\S]*tbs=AGD_T/);
  });

  it('keeps the constraints written in the column list', async () => {
    const out = await sql('CREATE TABLE system.t (x PRIMARY KEY, y NOT NULL) AS SELECT 1, 2 FROM dual;', "SELECT 'types=' || LISTAGG(constraint_type) WITHIN GROUP (ORDER BY constraint_type) v FROM dba_constraints WHERE owner='SYSTEM' AND table_name='T';");
    expect(out).toContain('types=CP');
  });

  it.each([
    ['CREATE TABLE system.t (x NUMBER) AS SELECT 1 FROM dual', 'ORA-01773: may not specify column datatypes in this CREATE TABLE'],
    ['CREATE TABLE system.t (x, y) AS SELECT 1 FROM dual', 'ORA-01730: invalid number of column names specified'],
  ])('%s', async (statement, message) => {
    expect(await sql(`${statement};`)).toContain(message);
  });
});

describe('ALTER TABLE MODIFY', () => {
  it('adds the constraint written with the column', async () => {
    const out = await sql('CREATE TABLE system.t (x NUMBER, y NUMBER);', 'INSERT INTO system.t VALUES (1,1);', 'ALTER TABLE system.t MODIFY (x PRIMARY KEY);', 'INSERT INTO system.t VALUES (1,2);');
    expect(out).toContain('ORA-00001');
  });
});
