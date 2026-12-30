/**
 * A topology file must carry an encrypted database: its keystore, its encrypted tables, and nothing in clear.
 * Before the fix the export left out $ORACLE_BASE/admin (keystore, dpdump) and the import replayed the tables through impdp, which
 * refuses an encrypted tablespace without its key: the tables vanished, and their rows were written in clear in the JSON.
 * Rows are inserted by their owner: the SYS audit files of adump keep the text of every SYSDBA statement, as on a real server.
 * The clear table CLAIR of the same lab is the witness: it comes back before and after the fix.
 * All 3 cases fall before the fix.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const WALLET = '/u01/app/oracle/admin/ORCL/wallet';

let host: LinuxServer;

beforeEach(() => {
  resetAllOracleInstances();
  host = new LinuxServer('linux-server', 'srv-coffre', 0, 0);
  sql(host, 'SELECT 1 FROM dual;');
  host.executeShellCommandSync(`mkdir -p ${WALLET}`);
  host.executeShellCommandSync(`chown oracle:oinstall ${WALLET}`);
  sql(host, `ADMINISTER KEY MANAGEMENT CREATE KEYSTORE '${WALLET}' IDENTIFIED BY "Coffre-26";`,
    'ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";',
    'ADMINISTER KEY MANAGEMENT SET KEY IDENTIFIED BY "Coffre-26" WITH BACKUP;',
    'CREATE USER zu IDENTIFIED BY "Zu-2026-zu" QUOTA UNLIMITED ON users;',
    "CREATE TABLESPACE coffre DATAFILE '/u01/app/oracle/oradata/ORCL/coffre01.dbf' SIZE 5M ENCRYPTION USING 'AES256' ENCRYPT;",
    'ALTER USER zu QUOTA UNLIMITED ON coffre;',
    'CREATE TABLE zu.scelle (id NUMBER PRIMARY KEY, a VARCHAR2(40), jour DATE) TABLESPACE coffre;',
    'GRANT CREATE SESSION TO zu;', 'CREATE TABLE zu.colonne (id NUMBER, a VARCHAR2(40) ENCRYPT);', 'CREATE TABLE zu.clair (a VARCHAR2(40));',
    'CONNECT zu/"Zu-2026-zu"',
    "INSERT INTO zu.scelle VALUES (1, 'CARTE-4970-1012', DATE '2026-12-24');",
    "INSERT INTO zu.colonne VALUES (1, 'IBAN-7630-0040');",
    "INSERT INTO zu.clair VALUES ('VISIBLE-26');", 'COMMIT;');
});

function sql(on: LinuxServer, ...lines: string[]): string {
  const shell = SqlPlusSubShell.create(on, ['/', 'as', 'sysdba']).subShell;
  const output = lines.map((line) => shell.processLine(line).output.join('\n')).join('\n');
  shell.dispose();
  return output;
}

const autoLogin = (): string => sql(host, `ADMINISTER KEY MANAGEMENT CREATE AUTO_LOGIN KEYSTORE FROM KEYSTORE '${WALLET}' IDENTIFIED BY "Coffre-26";`);

async function reopened(): Promise<{ readonly text: string; readonly twin: LinuxServer }> {
  const text = JSON.stringify(exportTopology('coffre', new Map<string, Equipment>([[host.getId(), host]]), []));
  resetAllOracleInstances();
  const { deviceInstances, warnings } = await importTopology(JSON.parse(text) as TopologyExport);
  expect(warnings).toEqual([]);
  return { text, twin: [...deviceInstances.values()][0] as LinuxServer };
}

describe('an encrypted database in a topology file', () => {
  it('comes back with an auto-login keystore, rows, dates and keys included', async () => {
    autoLogin();
    const { twin } = await reopened();
    expect(sql(twin, 'SELECT a FROM zu.clair;')).toContain('VISIBLE-26');
    expect(sql(twin, 'SELECT status, wallet_type FROM v$encryption_wallet;')).toMatch(/OPEN\s+AUTOLOGIN/);
    expect(sql(twin, "SELECT a, TO_CHAR(jour + 1, 'YYYY-MM-DD') d FROM zu.scelle;")).toMatch(/CARTE-4970-1012\s+2026-12-25/);
    expect(sql(twin, 'SELECT a FROM zu.colonne;')).toContain('IBAN-7630-0040');
    expect(sql(twin, "INSERT INTO zu.scelle VALUES (1, 'x', SYSDATE);")).toContain('ORA-00001');
    expect(sql(twin, "INSERT INTO zu.scelle VALUES (2, 'x', SYSDATE);", 'SELECT COUNT(*) FROM zu.scelle;')).toMatch(/^\s+2$/m);
  });

  it('comes back closed with a password keystore, and serves its rows once opened', async () => {
    const { twin } = await reopened();
    expect(sql(twin, 'SELECT a FROM zu.clair;')).toContain('VISIBLE-26');
    expect(sql(twin, 'SELECT status FROM v$encryption_wallet;')).toMatch(/^CLOSED/m);
    expect(sql(twin, 'SELECT a FROM zu.scelle;')).toContain('ORA-28365');
    sql(twin, 'ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";');
    expect(sql(twin, "SELECT a, TO_CHAR(jour + 1, 'YYYY-MM-DD') d FROM zu.scelle;")).toMatch(/CARTE-4970-1012\s+2026-12-25/);
    expect(sql(twin, 'SELECT a FROM zu.colonne;')).toContain('IBAN-7630-0040');
  });

  it('writes no encrypted row in clear in the file, while the clear one is readable', async () => {
    const { text } = await reopened();
    expect(text).toContain('VISIBLE-26');
    expect(text).not.toContain('CARTE-4970-1012');
    expect(text).not.toContain('IBAN-7630-0040');
  });
});
