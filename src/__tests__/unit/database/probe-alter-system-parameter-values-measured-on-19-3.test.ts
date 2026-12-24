/**
 * ALTER SYSTEM SET, V$PARAMETER et V$SPPARAMETER mesures sur une Oracle 19.3 reelle (docker) : un parametre statique repond ORA-02095 seule, curseur sur le nom ; la valeur est
 * controlee (ORA-00096, ORA-02017, ORA-00068, ORA-30012) ; UNDO_RETENTION n'est pas ecrit dans le fichier de parametres au depart ; V$PARAMETER_VALID_VALUES existe.
 * La paire ORA-02097 + ORA-02095 pour PROCESSES, epinglee par oracle-static-parameter, etait mesuree sur la 23.26 : la version annoncee est la 19c, la 19.3 tranche.
 * Discrimination : 8 des 11 cas tombent avec les sources d'avant. Passent des deux cotes : le TEMOIN, SCOPE=SPFILE et undo_retention=abc (non-regression).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

const sql = async (...lines: string[]): Promise<string> => (await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 150\n${lines.join('\n')}\nEXIT\nEOF`)).replace(/[ \t]+\n/g, '\n');
const refusal = (statement: string, column: number, message: string): string => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${message}`;

beforeAll(() => {
  __setSuperuserIsOsdba(true);
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
});

describe('ALTER SYSTEM SET', () => {
  it('WITNESS: a dynamic parameter changes', async () => {
    expect(await sql('ALTER SYSTEM SET open_cursors=350 SCOPE=MEMORY;', 'SHOW PARAMETER open_cursors')).toMatch(/System altered\.[\s\S]*open_cursors\s+integer\s+350/);
  });

  it.each(['', ' SCOPE=MEMORY', ' SCOPE=BOTH'])('a static parameter is ORA-02095 alone%s', async (scope) => {
    const statement = `ALTER SYSTEM SET processes=250${scope}`;
    const out = await sql(`${statement};`);
    expect(out).toContain(refusal(statement, 17, 'ORA-02095: specified initialization parameter cannot be modified'));
    expect(out).not.toContain('ORA-02097');
  });

  it('SCOPE=SPFILE leaves the running value alone', async () => {
    const out = await sql('ALTER SYSTEM SET processes=250 SCOPE=SPFILE;', "SELECT 'v=' || p.value || '/' || s.value FROM v$parameter p JOIN v$spparameter s ON s.name = p.name WHERE p.name = 'processes';");
    expect(out).toMatch(/v=(?!250)\d+\/250/);
  });

  it.each([
    ['ALTER SYSTEM SET optimizer_mode=toto SCOPE=MEMORY', 'ORA-00096: invalid value TOTO for parameter optimizer_mode, must be from among first_rows_1000,'],
    ['ALTER SYSTEM SET undo_retention=abc SCOPE=MEMORY', 'ORA-02017: integer value required'],
    ['ALTER SYSTEM SET open_cursors=99999999 SCOPE=MEMORY', 'ORA-00068: invalid value 99999999 for parameter open_cursors, must be between 0 and 65535'],
    ['ALTER SYSTEM SET undo_tablespace=users', "ORA-30012: undo tablespace 'USERS' does not exist or of wrong type"],
  ])('%s', async (statement, message) => {
    expect((await sql(`${statement};`)).replace(/\s+/g, ' ')).toContain(message);
  });
});

describe('views', () => {
  it('UNDO_RETENTION is a default, absent from the server parameter file', async () => {
    const out = await sql("SELECT 'd=' || p.isdefault || '/' || s.isspecified FROM v$parameter p JOIN v$spparameter s ON s.name = p.name WHERE p.name = 'undo_retention';");
    expect(out).toContain('d=TRUE/FALSE');
  });

  it('V$PARAMETER_VALID_VALUES lists the values of an enumerated parameter', async () => {
    const out = await sql("SELECT 'n=' || ordinal || ' ' || value || ' ' || isdefault FROM v$parameter_valid_values WHERE name = 'cursor_sharing' ORDER BY ordinal;");
    expect(out).toMatch(/n=\d EXACT TRUE/);
  });
});
