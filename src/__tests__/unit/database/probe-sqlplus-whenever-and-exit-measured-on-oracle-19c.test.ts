/*
 * Probe: WHENEVER SQLERROR / WHENEVER OSERROR, EXIT and QUIT, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (third-party docker image). Every case
 * is the capture loop itself: the script is written to /tmp/<group>/<name>.sql and run as
 * `sqlplus -s system/oracle@//localhost:1521/ORCL @/tmp/<group>/<name>.sql < /dev/null; echo "[exit $?]"`, and the output and the exit status are compared line
 * for line with the 19c transcript (captures wh, wh2, wh3, wh4, wh5, wh6). A tab of a query row is expanded to its stop (19c runs with SET TAB ON, the simulator
 * with OFF, recorded in TODO.md); the usage texts keep their literal tabs. ORA-00942 and ORA-04043 lines are compared by code: the simulator words them as
 * Oracle 23ai does, by another change. Cases of wh and wh4 that read a table an earlier case created replay the earlier scripts of their group first.
 * Not taken: wh/h (a &&variable prompts at the end of input), wh5/e13 (the 19c run could not write into a directory owned by root, an environment detail).
 *
 * Measured: WHENEVER SQLERROR EXIT gives SUCCESS 0, FAILURE 1, WARNING 2, n modulo 256 (truncated, -1 is 255, 300 is 44), SQL.SQLCODE modulo 256, SQL.OSCODE,
 * a DEFINE variable, a :bind evaluated when the error happens; COMMIT is the default, ROLLBACK undoes the pending work; CONTINUE COMMIT|ROLLBACK prints the
 * statement's message after the error block. A SQL or PL/SQL error, a DESC of a missing object and a failed CONNECT trigger it; an SP2 error and a compilation
 * warning do not. WHENEVER OSERROR EXIT fires on an @script that cannot be opened (only the O/S message is printed) and on a SPOOL that cannot be created.
 * EXIT prints nothing under -s; a non-numeric status answers SP2-0584 (or SP2-0670 for a bind) with the usage and exits 1; the end of the input exits 0.
 *
 * Discriminated with git stash on src: 76 of the 82 cases fall before the change. The six that pass either way are witnesses of the lab: wh2/y and wh6/l2
 * (a plain PROMPT over each connect string: the capture loop itself is sound), wh2/w3, wh2/w13 and wh2/w14 (a misspelt WHENEVER is refused with the SP2
 * texts the simulator already had, and wh2/w14 shows the refused clause sets nothing, so the following error does not exit), wh3/o5 (a missing @script
 * without WHENEVER OSERROR prints SP2-0310 and goes on).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); });

interface ExitCase { readonly name: string; readonly script: string; readonly output: readonly string[]; readonly exit: number; readonly connect?: string }

const CONNECT = 'system/oracle@//localhost:1521/ORCL';

const SETUP: Readonly<Record<string, readonly string[]>> = {
  wh4: ['CREATE TABLE zwd (a NUMBER);'],
};

const CHAINS: Readonly<Record<string, readonly string[]>> = {
  wh: ['n', 'o', 'p', 'q'],
};

const CAPTURES: Readonly<Record<string, readonly ExitCase[]>> = {
  "wh": [
    { name: "a", script: "WHENEVER SQLERROR EXIT\nSELECT * FROM nosuch;\nPROMPT after", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 0 },
    { name: "b", script: "WHENEVER SQLERROR EXIT FAILURE\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 1 },
    { name: "c", script: "WHENEVER SQLERROR EXIT WARNING\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 2 },
    { name: "d", script: "WHENEVER SQLERROR EXIT 3\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 3 },
    { name: "e", script: "WHENEVER SQLERROR EXIT SQL.SQLCODE\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 174 },
    { name: "f", script: "WHENEVER SQLERROR EXIT SUCCESS\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 0 },
    { name: "g", script: "WHENEVER SQLERROR CONTINUE\nSELECT * FROM nosuch;\nPROMPT after\nEXIT 7", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "after"], exit: 7 },
    { name: "i", script: "EXIT FAILURE", output: [], exit: 1 },
    { name: "j", script: "EXIT WARNING", output: [], exit: 2 },
    { name: "k", script: "EXIT SUCCESS COMMIT", output: [], exit: 0 },
    { name: "l", script: "VARIABLE v NUMBER\nEXEC :v := 42\nEXIT :v", output: ["", "PL/SQL procedure successfully completed.", ""], exit: 42 },
    { name: "m", script: "EXIT x", output: ["SP2-0584: EXIT variable \"x\" was non-numeric", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "n", script: "WHENEVER OSERROR EXIT 9\nWHENEVER SQLERROR EXIT 4 ROLLBACK\nCREATE TABLE zwh (a NUMBER);\nINSERT INTO zwh VALUES (1);\nSELECT * FROM nosuch;", output: ["", "Table created.", "", "", "1 row created.", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 4 },
    { name: "o", script: "SELECT COUNT(*) FROM zwh;\nDROP TABLE zwh;\nQUIT 5", output: ["", "  COUNT(*)", "----------", "         0", "", "", "Table dropped.", ""], exit: 5 },
    { name: "p", script: "WHENEVER SQLERROR EXIT 4 COMMIT\nINSERT INTO zwh VALUES (2);\nSELECT * FROM nosuch;", output: ["INSERT INTO zwh VALUES (2)", "            *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 4 },
    { name: "q", script: "SELECT COUNT(*) FROM zwh;\nDROP TABLE zwh;\nWHENEVER SQLERROR EXIT -1\nSELECT * FROM nosuch;", output: ["SELECT COUNT(*) FROM zwh", "                     *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "DROP TABLE zwh", "           *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 255 },
    { name: "r", script: "WHENEVER SQLERROR EXIT 256\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 0 },
    { name: "s", script: "BEGIN RAISE_APPLICATION_ERROR(-20001, 'boom'); END;\n/\nWHENEVER SQLERROR EXIT SQL.SQLCODE\nBEGIN RAISE_APPLICATION_ERROR(-20001, 'boom'); END;\n/", output: ["BEGIN RAISE_APPLICATION_ERROR(-20001, 'boom'); END;", "*", "ERROR at line 1:", "ORA-20001: boom", "ORA-06512: at line 1", "", "", "BEGIN RAISE_APPLICATION_ERROR(-20001, 'boom'); END;", "*", "ERROR at line 1:", "ORA-20001: boom", "ORA-06512: at line 1", "", ""], exit: 33 },
    { name: "t", script: "EXIT 1.5", output: [], exit: 1 },
    { name: "u", script: "EXIT -1", output: [], exit: 255 },
    { name: "v", script: "WHENEVER SQLERROR CONTINUE NONE\nWHENEVER SQLERROR CONTINUE COMMIT\nWHENEVER SQLERROR CONTINUE ROLLBACK\nWHENEVER SQLERROR CONTINUE FOO\nWHENEVER SQLERROR EXIT 2 FOO\nEXIT", output: ["Usage: WHENEVER SQLERROR", "     { CONTINUE  [ COMMIT | ROLLBACK | NONE ]", "     | EXIT  [ SUCCESS | FAILURE | WARNING | n | <variable> | :<bindvariable> ] ", "\t     [ COMMIT | ROLLBACK ] }"], exit: 0 },
  ],
  "wh2": [
    { name: "y", script: "PROMPT x", output: ["x"], exit: 0 },
    { name: "z", script: "EXIT x\nPROMPT after", output: ["SP2-0584: EXIT variable \"x\" was non-numeric", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "z2", script: "SELECT * FROM nosuch;\nEXIT", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 0 },
    { name: "z3", script: "WHENEVER SQLERROR EXIT SQL.SQLCODE\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 174 },
    { name: "w1", script: "WHENEVER OSERROR EXIT 9\nPROMPT ok", output: ["ok"], exit: 0 },
    { name: "w2", script: "WHENEVER OSERROR\nPROMPT ok", output: ["Usage: WHENEVER OSERROR", "     { CONTINUE  [ COMMIT | ROLLBACK | NONE ]  |  EXIT [ SUCCESS | FAILURE |", "\t WARNING | n | <variable> | :<bindvariable> | OSCODE ]", "\t     [ COMMIT | ROLLBACK ] }", "ok"], exit: 0 },
    { name: "w3", script: "WHENEVER FOO\nPROMPT ok", output: ["SP2-0734: unknown command beginning \"WHENEVER F...\" - rest of line ignored.", "ok"], exit: 0 },
    { name: "w4", script: "WHENEVER\nPROMPT ok", output: ["SP2-0042: unknown command \"WHENEVER\" - rest of line ignored.", "ok"], exit: 0 },
    { name: "w5", script: "WHENEVER SQLERROR EXIT x\nSELECT * FROM nosuch;\nPROMPT after", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "SP2-0584: EXIT variable \"x\" was non-numeric", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "w7", script: "EXIT 2 FOO", output: ["Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "w8", script: "whenever sqlerror exit failure\nselect * from nosuch;", output: ["select * from nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 1 },
    { name: "w9", script: "WHENEVER SQLERROR EXIT FAILURE\nSET FOO\nselec 1 from dual;\nPROMPT after", output: ["SP2-0158: unknown SET option \"FOO\"", "SP2-0734: unknown command beginning \"selec 1 fr...\" - rest of line ignored.", "after"], exit: 0 },
    { name: "w10", script: "WHENEVER SQLERROR EXIT 3\nCREATE OR REPLACE PROCEDURE zzw IS BEGIN nosuch; END;\n/\nPROMPT after\nDROP PROCEDURE zzw;", output: ["", "Warning: Procedure created with compilation errors.", "", "after", "", "Procedure dropped.", ""], exit: 0 },
    { name: "w13", script: "WHENEVE SQLERROR EXIT 3\nPROMPT after", output: ["SP2-0734: unknown command beginning \"WHENEVE SQ...\" - rest of line ignored.", "after"], exit: 0 },
    { name: "w14", script: "WHENEVER SQLERR EXIT 3\nSELECT * FROM nosuch;\nPROMPT after", output: ["SP2-0734: unknown command beginning \"WHENEVER S...\" - rest of line ignored.", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "after"], exit: 0 },
    { name: "w15", script: "WHENEVER SQLERROR EXIT 3\nDESC nosuch\nPROMPT after", output: ["ERROR:", "ORA-04043: object nosuch does not exist", "", ""], exit: 3 },
    { name: "w16", script: "WHENEVER SQLERROR EXIT 3\nWHENEVER SQLERROR CONTINUE\nSELECT * FROM nosuch;\nPROMPT after", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "after"], exit: 0 },
    { name: "w17", script: "WHENEVER SQLERROR EXIT 3\nCONNECT nobody/bad\nPROMPT after", output: ["ERROR:", "ORA-01017: invalid username/password; logon denied", "", ""], exit: 3 },
    { name: "w18", script: "VARIABLE v NUMBER\nWHENEVER SQLERROR EXIT :v\nEXEC :v := 12\nSELECT * FROM nosuch;", output: ["", "PL/SQL procedure successfully completed.", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 12 },
    { name: "w19", script: "QUIT", output: [], exit: 0 },
    { name: "w20", script: "EXIT ROLLBACK", output: [], exit: 0 },
    { name: "w21", script: "WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK\nSELECT 1/0 FROM dual;", output: ["SELECT 1/0 FROM dual", "        *", "ERROR at line 1:", "ORA-01476: divisor is equal to zero", "", ""], exit: 196 },
  ],
  "wh3": [
    { name: "o1", script: "WHENEVER OSERROR EXIT 9\n@/tmp/nonexistent_zz.sql\nPROMPT after", output: ["O/S Message: No such file or directory"], exit: 9 },
    { name: "o2", script: "WHENEVER OSERROR EXIT 9\nSPOOL /nonexistent_dir/x.lst\nPROMPT after", output: ["SP2-0606: Cannot create SPOOL file \"/nonexistent_dir/x.lst\"", "O/S Message: No such file or directory"], exit: 9 },
    { name: "o3", script: "WHENEVER OSERROR EXIT OSCODE\nSPOOL /nonexistent_dir/x.lst\nPROMPT after", output: ["SP2-0606: Cannot create SPOOL file \"/nonexistent_dir/x.lst\"", "SP2-0584: EXIT variable \"OSCODE\" was non-numeric", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]", "O/S Message: No such file or directory"], exit: 1 },
    { name: "o4", script: "WHENEVER OSERROR FOO\nPROMPT after", output: ["Usage: WHENEVER OSERROR", "     { CONTINUE  [ COMMIT | ROLLBACK | NONE ]  |  EXIT [ SUCCESS | FAILURE |", "\t WARNING | n | <variable> | :<bindvariable> | OSCODE ]", "\t     [ COMMIT | ROLLBACK ] }", "after"], exit: 0 },
    { name: "o5", script: "@/tmp/nonexistent_zz.sql\nPROMPT after", output: ["SP2-0310: unable to open file \"/tmp/nonexistent_zz.sql\"", "after"], exit: 0 },
    { name: "o6", script: "WHENEVER SQLERROR EXIT 4\n@/tmp/nonexistent_zz.sql\nPROMPT after", output: ["SP2-0310: unable to open file \"/tmp/nonexistent_zz.sql\"", "after"], exit: 0 },
  ],
  "wh4": [
    { name: "d1", script: "WHENEVER SQLERROR EXIT 4\nINSERT INTO zwd VALUES (1);\nSELECT * FROM nosuch;", output: ["", "1 row created.", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 4 },
    { name: "d2", script: "SELECT COUNT(*) FROM zwd;\nINSERT INTO zwd VALUES (2);\nEXIT 6", output: ["", "  COUNT(*)", "----------", "         1", "", "", "1 row created.", ""], exit: 6 },
    { name: "d3", script: "SELECT COUNT(*) FROM zwd;\nDELETE FROM zwd;\nCOMMIT;\nWHENEVER SQLERROR CONTINUE ROLLBACK\nINSERT INTO zwd VALUES (3);\nSELECT * FROM nosuch;\nSELECT COUNT(*) FROM zwd;\nWHENEVER SQLERROR CONTINUE COMMIT\nINSERT INTO zwd VALUES (4);\nSELECT * FROM nosuch;\nROLLBACK;\nSELECT COUNT(*) FROM zwd;\nWHENEVER SQLERROR CONTINUE NONE\nINSERT INTO zwd VALUES (5);\nSELECT * FROM nosuch;\nROLLBACK;\nSELECT COUNT(*) FROM zwd;\nEXIT", output: ["", "  COUNT(*)", "----------", "         2", "", "", "2 rows deleted.", "", "", "Commit complete.", "", "", "1 row created.", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "", "Rollback complete.", "", "", "  COUNT(*)", "----------", "         0", "", "", "1 row created.", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "", "Commit complete.", "", "", "Rollback complete.", "", "", "  COUNT(*)", "----------", "         1", "", "", "1 row created.", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "", "Rollback complete.", "", "", "  COUNT(*)", "----------", "         1", ""], exit: 0 },
    { name: "d4", script: "DEFINE x = 23\nEXIT x", output: [], exit: 23 },
    { name: "d5", script: "DEFINE x = 23\nWHENEVER SQLERROR EXIT x\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 23 },
    { name: "d6", script: "INSERT INTO zwd VALUES (7);\nEXIT 3 ROLLBACK", output: ["", "1 row created.", ""], exit: 3 },
    { name: "d7", script: "SELECT COUNT(*) FROM zwd;\nINSERT INTO zwd VALUES (8);", output: ["", "  COUNT(*)", "----------", "         1", "", "", "1 row created.", ""], exit: 0 },
    { name: "d8", script: "SELECT COUNT(*) FROM zwd;\nWHENEVER SQLERROR EXIT SQL.OSCODE\nSELECT * FROM nosuch;", output: ["", "  COUNT(*)", "----------", "         2", "", "SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 0 },
    { name: "d9", script: "SELECT COUNT(*) FROM zwd;\nDROP TABLE zwd;\nEXIT SQL.SQLCODE", output: ["", "  COUNT(*)", "----------", "         2", "", "", "Table dropped.", ""], exit: 0 },
    { name: "d10", script: "SELECT * FROM nosuch;\nEXIT SQL.SQLCODE", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 174 },
    { name: "d11", script: "VARIABLE v VARCHAR2(10)\nEXEC :v := 'abc'\nEXIT :v", output: ["", "PL/SQL procedure successfully completed.", "", "SP2-0670: Internal number conversion failed", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "d12", script: "VARIABLE w NUMBER\nEXIT :w", output: ["SP2-0670: Internal number conversion failed", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "d13", script: "EXIT :nosuchbind", output: ["Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "d14", script: "WHENEVER SQLERROR EXIT FAILURE\nSET TERMOUT OFF\nSELECT * FROM nosuch;", output: [], exit: 1 },
    { name: "d15", script: "exit failure rollback", output: [], exit: 1 },
    { name: "d16", script: "EXIT;", output: [], exit: 0 },
    { name: "d17", script: "EXIT 5;", output: [], exit: 5 },
    { name: "d18", script: "WHENEVER SQLERROR EXIT 3;\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 3 },
  ],
  "wh5": [
    { name: "e1", script: "WHENEVER OSERROR EXIT SQL.OSCODE\n@/tmp/nonexistent_zz.sql", output: ["O/S Message: No such file or directory"], exit: 2 },
    { name: "e2", script: "DEFINE y = abc\nEXIT y", output: ["SP2-0584: EXIT variable \"Y\" was non-numeric", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "e3", script: "WHENEVER SQLERROR EXIT 2 FOO\nSELECT * FROM nosuch;\nPROMPT after", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", "", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "e4", script: "select * from nosuch;\nexit sql.sqlcode", output: ["select * from nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 174 },
    { name: "e5", script: "WHENEVER OSERROR CONTINUE\n@/tmp/nonexistent_zz.sql\nPROMPT after", output: ["SP2-0310: unable to open file \"/tmp/nonexistent_zz.sql\"", "after"], exit: 0 },
    { name: "e6", script: "WHENEVER SQLERROR EXIT 3\nSET FOO\nPROMPT after", output: ["SP2-0158: unknown SET option \"FOO\"", "after"], exit: 0 },
    { name: "e7", script: "DISCONNECT\nPROMPT after\nEXIT 4", output: ["after"], exit: 4 },
    { name: "e8", script: "WHENEVER SQLERROR EXIT 3\nCONNECT system/oracle@//localhost:1521/ORCL\nSELECT * FROM nosuch;", output: ["SELECT * FROM nosuch", "              *", "ERROR at line 1:", "ORA-00942: table or view does not exist", "", ""], exit: 3 },
    { name: "e9", script: "EXIT 0x10", output: ["SP2-0584: EXIT variable \"0x10\" was non-numeric", "Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "e10", script: "EXIT 3 COMMIT ROLLBACK", output: ["Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |", "       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]"], exit: 1 },
    { name: "e11", script: "WHENEVER SQLERROR EXIT 3\nVARIABLE n NUMBER\nEXEC :n := 1/0\nPROMPT after", output: ["BEGIN :n := 1/0; END;", "", "*", "ERROR at line 1:", "ORA-01476: divisor is equal to zero", "ORA-06512: at line 1", "", ""], exit: 3 },
    { name: "e12", script: "WHENEVER SQLERROR EXIT SQL.SQLCODE\nEXEC RAISE_APPLICATION_ERROR(-20256, 'x')", output: ["BEGIN RAISE_APPLICATION_ERROR(-20256, 'x'); END;", "", "*", "ERROR at line 1:", "ORA-20256: x", "ORA-06512: at line 1", "", ""], exit: 32 },
  ],
  wh6: [
    { name: 'l1', script: 'PROMPT x', connect: 'system/wrong@//localhost:1521/ORCL', output: ['ERROR:', 'ORA-01017: invalid username/password; logon denied', '', ''], exit: 0 },
    { name: 'l2', script: 'PROMPT x', connect: '/ as sysdba', output: ['x'], exit: 0 },
    { name: 'l3', script: 'PROMPT x', connect: 'system/oracle@//localhost:1521/NOSUCH', output: ['ERROR:', 'ORA-12514: TNS:listener does not currently know of service requested in connect', 'descriptor', '', ''], exit: 0 },
  ],
};

const write = (server: LinuxServer, path: string, body: string) => server.executeCommand(`cat > ${path} <<'LAB_EOF'\n${body}\nLAB_EOF`);

const byCode = (line: string): string => line.replace(/^(ORA-(?:00942|04043)):.*$/, '$1');

async function runScript(server: LinuxServer, group: string, name: string, script: string, connect = CONNECT): Promise<string[]> {
  await write(server, `/tmp/${group}/${name}.sql`, script);
  const output = await server.executeCommand(`sqlplus -s ${connect} @/tmp/${group}/${name}.sql < /dev/null; echo "[exit $?]"`);
  return output.split('\n').map(byCode);
}

function earlierScripts(group: string, name: string): readonly ExitCase[] {
  const cases = CAPTURES[group];
  const chain = CHAINS[group];
  const position = cases.findIndex(entry => entry.name === name);
  return cases.slice(0, position).filter(entry => chain === undefined || (chain.includes(entry.name) && chain.includes(name)));
}

describe('WHENEVER and EXIT measured on Oracle 19c', () => {
  for (const [group, cases] of Object.entries(CAPTURES)) {
    for (const entry of cases) {
      it(`${group}/${entry.name}`, async () => {
        const server = new LinuxServer('linux-server', 'DB');
        await server.executeCommand(`mkdir -p /tmp/${group}`);
        for (const [index, statement] of (SETUP[group] ?? []).entries()) await runScript(server, group, `setup${index}`, statement);
        for (const earlier of earlierScripts(group, entry.name)) await runScript(server, group, earlier.name, earlier.script, earlier.connect);
        const lines = await runScript(server, group, entry.name, entry.script, entry.connect);
        expect(lines).toEqual([...entry.output.map(byCode), `[exit ${entry.exit}]`]);
      });
    }
  }
});
