/**
 * Transparent Data Encryption, measured on Oracle 19.3 (ORCL, wallet under $ORACLE_BASE/admin/ORCL/wallet).
 * Before the fix the simulator only kept a label: no keystore file, any password opened it, a closed wallet still served the rows,
 * and the encrypted datafile was replaced by a fixed hexadecimal noise that could not be restored.
 * ENCRYPT_NEW_TABLESPACES was stored without effect; its case was added with the rule and falls before it.
 * All 11 other cases fall before the fix (run on the tree without it). The witness inside the lab is the clear tablespace CLAIR, whose rows
 * strings does find in the datafile while those of the encrypted one stay invisible.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const WALLET = '/u01/app/oracle/admin/ORCL/wallet';
const FILE = '/u01/app/oracle/oradata/ORCL/coffre01.dbf';
const CLEAR = '/u01/app/oracle/oradata/ORCL/clair01.dbf';

let host: LinuxServer;
let shell: SqlPlusSubShell;

beforeEach(() => {
  resetAllOracleInstances();
  host = new LinuxServer('linux-server', 'srv-coffre', 0, 0);
  shell = SqlPlusSubShell.create(host, ['/', 'as', 'sysdba']).subShell;
});

const sql = (...lines: string[]): string => lines.map((line) => shell.processLine(line).output.join('\n')).join('\n');
const sh = (command: string): string => host.executeShellCommandSync(command);
const wallet = (): string => sql('SELECT status, wallet_type, fully_backed_up FROM v$encryption_wallet;');

function keyed(): void {
  sh(`mkdir -p ${WALLET}`);
  sh(`chown oracle:oinstall ${WALLET}`);
  sql(`ADMINISTER KEY MANAGEMENT CREATE KEYSTORE '${WALLET}' IDENTIFIED BY "Coffre-26";`,
    'ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";',
    'ADMINISTER KEY MANAGEMENT SET KEY IDENTIFIED BY "Coffre-26" WITH BACKUP;');
}

function furnished(): void {
  keyed();
  sql('CREATE USER zu IDENTIFIED BY "Zu-2026-zu" QUOTA UNLIMITED ON users;',
    `CREATE TABLESPACE coffre DATAFILE '${FILE}' SIZE 5M ENCRYPTION USING 'AES256' ENCRYPT;`,
    'ALTER USER zu QUOTA UNLIMITED ON coffre;',
    'CREATE TABLE zu.zx1 (a VARCHAR2(40)) TABLESPACE coffre;',
    "INSERT INTO zu.zx1 VALUES ('CARTE-4970-1012');", 'COMMIT;', 'ALTER SYSTEM CHECKPOINT;');
}

describe('the keystore is a file, and its password is checked', () => {
  it('goes from NOT_AVAILABLE to OPEN through the measured refusals', () => {
    expect(wallet()).toMatch(/NOT_AVAILABLE\s+UNKNOWN\s+UNDEFINED/);
    expect(sql(`ADMINISTER KEY MANAGEMENT CREATE KEYSTORE '${WALLET}' IDENTIFIED BY "Coffre-26";`)).toContain('ORA-46633: creation of a password-based keystore failed');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";')).toContain('ORA-28367: wallet does not exist');
    expect(sql('ADMINISTER KEY MANAGEMENT CREATE KEYSTORE IDENTIFIED BY "Coffre-26";')).toContain('ORA-46604: invalid or missing keystore file name');
    sh(`mkdir -p ${WALLET}`);
    sh(`chown oracle:oinstall ${WALLET}`);
    expect(sql(`ADMINISTER KEY MANAGEMENT CREATE KEYSTORE '${WALLET}' IDENTIFIED BY "Coffre-26";`)).toContain('keystore altered.');
    expect(sh(`ls -l ${WALLET}`)).toMatch(/-rw------- 1 oracle oinstall 2555 .* ewallet\.p12/);
    expect(sql(`ADMINISTER KEY MANAGEMENT CREATE KEYSTORE '${WALLET}' IDENTIFIED BY "Coffre-26";`)).toContain('ORA-46630');
    expect(wallet()).toMatch(/CLOSED\s+UNKNOWN\s+UNDEFINED/);
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEY IDENTIFIED BY "Coffre-26" WITH BACKUP;')).toContain('ORA-28417: password-based keystore is not open');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Mauvais";')).toContain('ORA-28353: failed to open wallet');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";')).toContain('keystore altered.');
    expect(wallet()).toMatch(/OPEN_NO_MASTER_KEY\s+PASSWORD\s+UNDEFINED/);
    expect(sql(`CREATE TABLESPACE coffre DATAFILE '${FILE}' SIZE 5M ENCRYPTION ENCRYPT;`)).toContain('ORA-28361: master key not yet set');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEY IDENTIFIED BY "Coffre-26";')).toContain('ORA-46631: keystore needs to be backed up');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEY IDENTIFIED BY "Coffre-26" WITH BACKUP USING \'avant\';')).toContain('keystore altered.');
    expect(sh(`ls -l ${WALLET}`)).toMatch(/ 2555 .* ewallet_\d{16}_avant\.p12/);
    expect(sh(`ls -l ${WALLET}`)).toMatch(/ 3995 .* ewallet\.p12/);
    expect(wallet()).toMatch(/OPEN\s+PASSWORD\s+NO/);
  });

  it('keeps the master key out of the file text and shows it in V$ENCRYPTION_KEYS', () => {
    keyed();
    expect(sh(`cat ${WALLET}/ewallet.p12`)).not.toContain('ENCRYPTION');
    expect(sql('SELECT length(key_id) l, key_use, keystore_type, backed_up FROM v$encryption_keys;')).toMatch(/52\s+TDE\s+SOFTWARE KEYSTORE\s+NO/);
  });
});

describe('an encrypted tablespace is unreadable on disk and transparent in SQL', () => {
  it('writes neither the datafile nor the redo in clear', () => {
    furnished();
    sql(`CREATE TABLESPACE clair DATAFILE '${CLEAR}' SIZE 5M;`, 'ALTER USER zu QUOTA UNLIMITED ON clair;', 'CREATE TABLE zu.zx2 (a VARCHAR2(40)) TABLESPACE clair;',
      "INSERT INTO zu.zx2 VALUES ('CARTE-EN-CLAIR');", 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM CHECKPOINT;');
    expect(sh(`strings ${CLEAR} | grep -c CARTE`).trim()).toBe('1');
    expect(sh(`strings ${FILE} | grep -c CARTE`).trim()).toBe('0');
    expect(sh('grep -rl CARTE-EN-CLAIR /u01/app/oracle')).toContain('clair01.dbf');
    expect(sh('grep -rl CARTE-4970 /u01/app/oracle/oradata /u01/app/oracle/fast_recovery_area').trim()).toBe('');
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
    expect(sql('SELECT encryptionalg, encryptedts, key_version, status FROM v$encrypted_tablespaces;')).toMatch(/AES256\s+YES\s+0\s+NORMAL/);
  });

  it('refuses every access while the wallet is closed, with the caret on the table', () => {
    furnished();
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE CLOSE IDENTIFIED BY "Coffre-26";')).toContain('keystore altered.');
    expect(sql('SELECT a FROM zu.zx1;')).toContain('SELECT a FROM zu.zx1\n                 *\nERROR at line 1:\nORA-28365: wallet is not open');
    for (const refused of ["INSERT INTO zu.zx1 VALUES ('x');", 'DELETE FROM zu.zx1;', 'TRUNCATE TABLE zu.zx1;', 'ALTER TABLE zu.zx1 ADD (b NUMBER);', 'DROP TABLE zu.zx1;']) {
      expect(sql(refused), refused).toContain('ORA-28365: wallet is not open');
    }
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE CLOSE IDENTIFIED BY "Coffre-26";')).toContain('ORA-28365');
    sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";');
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
  });

  it('closes the password wallet at shutdown, and the auto-login one opens by itself', () => {
    furnished();
    sql('SHUTDOWN IMMEDIATE', 'STARTUP');
    expect(wallet()).toMatch(/CLOSED\s+UNKNOWN/);
    expect(sql('SELECT a FROM zu.zx1;')).toContain('ORA-28365');
    sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";');
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
    expect(sql(`ADMINISTER KEY MANAGEMENT CREATE AUTO_LOGIN KEYSTORE FROM KEYSTORE '${WALLET}' IDENTIFIED BY "Coffre-26";`)).toContain('keystore altered.');
    expect(sh(`ls -l ${WALLET}`)).toMatch(/-rw------- 1 oracle oinstall 4040 .* cwallet\.sso/);
    sql('SHUTDOWN IMMEDIATE', 'STARTUP');
    expect(wallet()).toMatch(/OPEN\s+AUTOLOGIN/);
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEY IDENTIFIED BY "Coffre-26" WITH BACKUP;')).toContain('ORA-28417');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEY FORCE KEYSTORE IDENTIFIED BY "Coffre-26" WITH BACKUP;')).toContain('keystore altered.');
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
    expect(sql('SELECT backed_up FROM v$encryption_keys ORDER BY creation_time;')).toMatch(/YES\n+NO/);
  });

  it('is lost with its wallet: another wallet does not open it', () => {
    furnished();
    sh(`mv ${WALLET}/ewallet.p12 /tmp/coffre.p12`);
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
    sql('SHUTDOWN IMMEDIATE', 'STARTUP');
    expect(wallet()).toMatch(/NOT_AVAILABLE/);
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";')).toContain('ORA-28367');
    sql(`ADMINISTER KEY MANAGEMENT CREATE KEYSTORE '${WALLET}' IDENTIFIED BY "Autre";`, 'ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Autre";');
    expect(sql('ADMINISTER KEY MANAGEMENT SET KEY IDENTIFIED BY "Autre" WITH BACKUP;')).toContain('ORA-28362: master key not found');
    expect(sql('SELECT a FROM zu.zx1;')).toContain('ORA-28374: typed master key not found in wallet');
    sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE CLOSE IDENTIFIED BY "Autre";');
    sh(`mv /tmp/coffre.p12 ${WALLET}/ewallet.p12`);
    sql('SHUTDOWN IMMEDIATE', 'STARTUP', 'ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "Coffre-26";');
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
  });

  it('encrypts every new tablespace in AES128 when ENCRYPT_NEW_TABLESPACES is ALWAYS', () => {
    keyed();
    const created = (name: string): string => sql(`CREATE TABLESPACE ${name} DATAFILE '/u01/app/oracle/oradata/ORCL/${name}.dbf' SIZE 5M;`);
    created('avant');
    sql('ALTER SYSTEM SET encrypt_new_tablespaces = ALWAYS;');
    created('apres');
    expect(sql("SELECT tablespace_name || '=' || encrypted e FROM dba_tablespaces WHERE tablespace_name IN ('AVANT', 'APRES') ORDER BY 1 DESC;")).toMatch(/AVANT=NO[\s\S]*APRES=YES/);
    expect(sql('SELECT encryptionalg FROM v$encrypted_tablespaces;')).toContain('AES128');
    sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE CLOSE IDENTIFIED BY "Coffre-26";');
    expect(created('ferme')).toContain('ORA-28365: wallet is not open');
  });

  it('converts a tablespace in place, back and forth', () => {
    furnished();
    expect(sql('ALTER TABLESPACE coffre ENCRYPTION ONLINE ENCRYPT;')).toContain('ORA-28370: ENCRYPT, DECRYPT or REKEY option not allowed');
    expect(sql('ALTER TABLESPACE coffre ENCRYPTION ONLINE DECRYPT;')).toContain('Tablespace altered.');
    expect(sh(`strings ${FILE} | grep -c CARTE`).trim()).toBe('1');
    expect(sql("ALTER TABLESPACE coffre ENCRYPTION ONLINE USING 'AES128' ENCRYPT;")).toContain('Tablespace altered.');
    expect(sh(`strings ${FILE} | grep -c CARTE`).trim()).toBe('0');
    expect(sql('SELECT encrypted FROM dba_tablespaces WHERE tablespace_name = \'COFFRE\';')).toContain('YES');
    expect(sql(`CREATE TABLESPACE autre DATAFILE '/u01/app/oracle/oradata/ORCL/autre01.dbf' SIZE 5M ENCRYPTION USING 'AES999' ENCRYPT;`)).toContain('ORA-28339: missing or invalid encryption algorithm');
  });
});

describe('an encrypted column', () => {
  it('hides only itself while the wallet is closed', () => {
    furnished();
    expect(sql('CREATE TABLE sysenc (a VARCHAR2(10) ENCRYPT);')).toContain('ORA-28336: cannot encrypt SYS owned objects');
    expect(sql('CREATE TABLE zu.zx3 (a VARCHAR2(40) ENCRYPT, b NUMBER) TABLESPACE users;')).toContain('Table created.');
    sql("INSERT INTO zu.zx3 VALUES ('CARTE-COLONNE', 1);", 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM CHECKPOINT;');
    expect(sql('DESC zu.zx3')).toContain('VARCHAR2(40) ENCRYPT');
    expect(sql("SELECT column_name, encryption_alg, salt, integrity_alg FROM dba_encrypted_columns WHERE table_name = 'ZX3';")).toMatch(/AES 192 bits key\s+YES\s+SHA-1/);
    expect(sh('grep -rl CARTE-COLONNE /u01/app/oracle/oradata /u01/app/oracle/fast_recovery_area').trim()).toBe('');
    sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE CLOSE IDENTIFIED BY "Coffre-26";');
    expect(sql('SELECT b FROM zu.zx3;')).not.toContain('ORA-');
    expect(sql('SELECT a FROM zu.zx3;')).toContain('ORA-28365');
    expect(sql('SELECT * FROM zu.zx3;')).toContain('ORA-28365');
    expect(sql('INSERT INTO zu.zx3 (b) VALUES (2);')).toContain('1 row created.');
    expect(sql("INSERT INTO zu.zx3 VALUES ('x', 2);")).toContain('ORA-28365');
  });

  it('shares one key and one algorithm per table, and refuses an index over a salted column', () => {
    furnished();
    sql('CREATE TABLE zu.k1 (a VARCHAR2(10), b VARCHAR2(10), c VARCHAR2(10));');
    expect(sql("ALTER TABLE zu.k1 MODIFY (a ENCRYPT USING 'AES256');")).toContain('Table altered.');
    expect(sql("ALTER TABLE zu.k1 MODIFY (b ENCRYPT USING 'AES192' NO SALT);")).toContain('ORA-28340: A different encryption algorithm');
    expect(sql('ALTER TABLE zu.k1 MODIFY (b ENCRYPT NO SALT);')).toContain('Table altered.');
    expect(sql('ALTER TABLE zu.k1 MODIFY (a ENCRYPT);')).toContain('ORA-28334: column is already encrypted');
    expect(sql('ALTER TABLE zu.k1 MODIFY (c DECRYPT);')).toContain('ORA-28333: column is not encrypted');
    expect(sql('CREATE INDEX zu.ki ON zu.k1(a);')).toContain('ORA-28338: Column(s) cannot be both indexed and encrypted with salt');
    expect(sql('CREATE INDEX zu.kj ON zu.k1(b);')).toContain('Index created.');
    expect(sql('CREATE TABLE zu.k3 (a VARCHAR2(10) ENCRYPT PRIMARY KEY);')).toContain('ORA-28341: cannot encrypt constraint column(s) with salt');
    expect(sql("ALTER TABLE zu.k1 REKEY USING 'AES128';")).toContain('Table altered.');
    expect(sql("SELECT DISTINCT encryption_alg FROM dba_encrypted_columns WHERE table_name = 'K1';")).toContain('AES 128 bits key');
  });
});

describe('Data Pump and the master key', () => {
  const dump = (command: string): string => sh(`${command} 2>&1`);
  const export_ = (file: string, rest: string): string => dump(`expdp system/oracle directory=DATA_PUMP_DIR dumpfile=${file} nologfile=y ${rest}`);
  const import_ = (file: string, rest: string): string => dump(`impdp system/oracle directory=DATA_PUMP_DIR dumpfile=${file} nologfile=y ${rest}`);
  const clear = (file: string): string => sh(`strings $(find /u01 -name ${file}) | grep -c CARTE`).trim();
  const closed = (): string => sql('ADMINISTER KEY MANAGEMENT SET KEYSTORE CLOSE IDENTIFIED BY "Coffre-26";');

  it('warns that the encrypted rows left the vault, unless the dump is encrypted too', () => {
    furnished();
    expect(export_('a.dmp', 'tables=zu.zx1')).toMatch(/exported "ZU"\."ZX1".*1 rows\nORA-39173: Encrypted data has been stored unencrypted in dump file set\.\nMaster table/);
    expect(clear('a.dmp')).toBe('1');
    const sealed = export_('b.dmp', 'tables=zu.zx1 encryption_password=Dump-26');
    expect(sealed).toContain('encryption_password=********');
    expect(sealed).not.toMatch(/Dump-26|ORA-39173/);
    expect(clear('b.dmp')).toBe('0');
    expect(import_('b.dmp', 'table_exists_action=replace')).toMatch(/imported "ZU"\."ZX1"/);
    expect(sql('SELECT a FROM zu.zx1;')).toContain('CARTE-4970-1012');
    closed();
    expect(import_('b.dmp', 'table_exists_action=replace')).toContain('ORA-39002: invalid operation\nORA-39189: unable to decrypt dump file set\nORA-28365: wallet is not open');
    expect(import_('b.dmp', 'table_exists_action=replace encryption_password=Dump-26')).toContain('ORA-39121: Table "ZU"."ZX1" can\'t be replaced, data will be skipped. Failing error is:\nORA-28365');
    expect(export_('l.dmp', 'tables=zu.zx1')).toMatch(/ORA-31693: Table data object "ZU"\."ZX1" failed.*\nORA-02354: .*\nORA-28365/);
    expect(export_('m.dmp', 'tables=zu.zx1 encryption=all')).toContain('ORA-39188: unable to encrypt dump file set\nORA-28365');
  });

  it('asks for the password of a dump made without any master key', () => {
    sql('CREATE USER zu IDENTIFIED BY "Zu-2026-zu" QUOTA UNLIMITED ON users;', 'CREATE TABLE zu.t9 (a VARCHAR2(20)) TABLESPACE users;', "INSERT INTO zu.t9 VALUES ('CARTE-9');", 'COMMIT;');
    expect(export_('z.dmp', 'tables=zu.t9 encryption=all encryption_password=Dump-26')).toContain('successfully completed');
    expect(clear('z.dmp')).toBe('0');
    expect(import_('z.dmp', 'table_exists_action=replace')).toContain('ORA-39174: Encryption password must be supplied.');
    expect(import_('z.dmp', 'table_exists_action=replace encryption_password=Faux')).toContain('ORA-39176: Encryption password is incorrect.');
    expect(import_('z.dmp', 'table_exists_action=replace encryption_password=Dump-26')).toMatch(/imported "ZU"\."T9".*1 rows/);
    expect(export_('y.dmp', 'tables=zu.t9 encryption=none encryption_password=x')).toContain('ORA-39050: parameter ENCRYPTION is incompatible with parameter ENCRYPTION_PASSWORD');
    expect(export_('w.dmp', 'tables=zu.t9 encryption=bidule')).toContain("LRM-00121: 'bidule' is not an allowable value for 'encryption'");
  });
});
