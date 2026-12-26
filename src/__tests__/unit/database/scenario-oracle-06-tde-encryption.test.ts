/**
 * Scenario 6 — Transparent Data Encryption: wallet lifecycle gates
 * tablespace/column encryption, encrypted tablespaces are unreadable
 * plaintext at the OS/VFS level, and SQL access stays fully transparent.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

function boot(name: string) {
  const srv = new LinuxServer('linux-server', name, 100, 100);
  const { subShell } = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
  return { srv, subShell };
}

const WALLET = '/u01/app/oracle/admin/ORCL/wallet';

function createKeystore({ srv, subShell }: ReturnType<typeof boot>): void {
  srv.executeShellCommandSync(`mkdir -p ${WALLET}`);
  srv.executeShellCommandSync(`chown oracle:oinstall ${WALLET}`);
  sql(subShell, `ADMINISTER KEY MANAGEMENT CREATE KEYSTORE '${WALLET}' IDENTIFIED BY "WalletP@ss1";`);
}

function withOpenWallet(lab: ReturnType<typeof boot>): void {
  createKeystore(lab);
  sql(lab.subShell, 'ADMINISTER KEY MANAGEMENT SET KEYSTORE OPEN IDENTIFIED BY "WalletP@ss1";');
  sql(lab.subShell, 'ADMINISTER KEY MANAGEMENT SET KEY USING TAG \'master-2026\' IDENTIFIED BY "WalletP@ss1" WITH BACKUP;');
}

const sql = (s: ReturnType<typeof boot>['subShell'], q: string) => s.processLine(q).output.join('\n');

describe('creating an encrypted tablespace requires an open wallet with an active key', () => {
  it('fails with ORA-28361 when no master key was ever set, wallet or not', () => {
    const lab = boot('tde1');
    const { subShell: s } = lab;
    const out = sql(s,
      "CREATE SMALLFILE TABLESPACE secure_ts DATAFILE '/u01/app/oracle/oradata/ORCL/secure01.dbf' SIZE 1M ENCRYPTION USING 'AES256' ENCRYPT;");
    expect(out).toMatch(/ORA-28361/);
    s.dispose();
  });

  it('still fails with ORA-28361 once the keystore exists without a master key', () => {
    const lab = boot('tde2');
    const { subShell: s } = lab;
    createKeystore(lab);
    const out = sql(s,
      "CREATE SMALLFILE TABLESPACE secure_ts DATAFILE '/u01/app/oracle/oradata/ORCL/secure01.dbf' SIZE 1M ENCRYPTION USING 'AES256' ENCRYPT;");
    expect(out).toMatch(/ORA-28361/);
    s.dispose();
  });

  it('succeeds once the keystore is open and a master key is set', () => {
    const lab = boot('tde3');
    const { subShell: s } = lab;
    withOpenWallet(lab);

    const status = sql(s, 'SELECT status FROM v$encryption_wallet;');
    expect(status).toContain('OPEN');
    expect(status).not.toContain('CLOSED');
    expect(status).not.toContain('NO_MASTER_KEY');

    const out = sql(s,
      "CREATE SMALLFILE TABLESPACE secure_ts DATAFILE '/u01/app/oracle/oradata/ORCL/secure01.dbf' SIZE 1M ENCRYPTION USING 'AES256' ENCRYPT;");
    expect(out).toContain('Tablespace created');
    s.dispose();
  });

  it('closing the keystore blocks further encrypted tablespace creation again', () => {
    const lab = boot('tde4');
    const { subShell: s } = lab;
    withOpenWallet(lab);
    sql(s, "ADMINISTER KEY MANAGEMENT SET KEYSTORE CLOSE IDENTIFIED BY \"WalletP@ss1\";");

    const out = sql(s,
      "CREATE SMALLFILE TABLESPACE later_ts DATAFILE '/u01/app/oracle/oradata/ORCL/later01.dbf' SIZE 1M ENCRYPTION USING 'AES256' ENCRYPT;");
    expect(out).toMatch(/ORA-28365/);
    s.dispose();
  });
});

describe('V$ENCRYPTED_TABLESPACES and DBA_TABLESPACES.ENCRYPTED reflect real state', () => {
  it('an encrypted tablespace shows up in both views; a plain one does not', () => {
    const lab = boot('tde5');
    const { subShell: s } = lab;
    withOpenWallet(lab);
    sql(s, "CREATE SMALLFILE TABLESPACE secure_ts DATAFILE '/u01/app/oracle/oradata/ORCL/secure01.dbf' SIZE 1M ENCRYPTION USING 'AES256' ENCRYPT;");
    sql(s, "CREATE SMALLFILE TABLESPACE plain_ts DATAFILE '/u01/app/oracle/oradata/ORCL/plain01.dbf' SIZE 1M;");

    const tbs = sql(s, "SELECT tablespace_name, encrypted FROM dba_tablespaces WHERE tablespace_name IN ('SECURE_TS','PLAIN_TS');");
    expect(tbs).toMatch(/SECURE_TS\s+YES/);
    expect(tbs).toMatch(/PLAIN_TS\s+NO/);

    const enc = sql(s, 'SELECT encryptedts FROM v$encrypted_tablespaces;');
    expect(enc).toContain('YES');
    expect(enc.match(/YES/g)?.length).toBe(1);
    s.dispose();
  });

  it('ALTER TABLESPACE ... ENCRYPTION ONLINE ENCRYPT re-encrypts an existing tablespace', () => {
    const lab = boot('tde6');
    const { subShell: s } = lab;
    withOpenWallet(lab);
    sql(s, "CREATE SMALLFILE TABLESPACE later_ts DATAFILE '/u01/app/oracle/oradata/ORCL/later01.dbf' SIZE 1M;");
    expect(sql(s, "SELECT encrypted FROM dba_tablespaces WHERE tablespace_name = 'LATER_TS';")).toContain('NO');

    sql(s, 'ALTER TABLESPACE later_ts ENCRYPTION ONLINE ENCRYPT;');
    expect(sql(s, "SELECT encrypted FROM dba_tablespaces WHERE tablespace_name = 'LATER_TS';")).toContain('YES');
    expect(sql(s, 'SELECT COUNT(*) FROM v$encrypted_tablespaces;')).not.toMatch(/^\s*0\s*$/m);
    s.dispose();
  });
});

describe('encrypted datafiles are unreadable plaintext at the OS/VFS level; unencrypted ones are not', () => {
  it('an unencrypted datafile shows a readable tablespace marker; an encrypted one keeps its header but not its rows', () => {
    const lab = boot('tde7');
    const { srv, subShell: s } = lab;
    withOpenWallet(lab);
    sql(s, "CREATE SMALLFILE TABLESPACE secure_ts DATAFILE '/u01/app/oracle/oradata/ORCL/secure01.dbf' SIZE 1M ENCRYPTION USING 'AES256' ENCRYPT;");
    sql(s, "CREATE SMALLFILE TABLESPACE plain_ts DATAFILE '/u01/app/oracle/oradata/ORCL/plain01.dbf' SIZE 1M;");
    for (const [table, tablespace] of [['hidden', 'secure_ts'], ['shown', 'plain_ts']]) {
      sql(s, `CREATE TABLE ${table} TABLESPACE ${tablespace} AS SELECT 'SECRET-1' word FROM dual;`);
    }
    sql(s, 'ALTER SYSTEM CHECKPOINT;');

    const plainContent = srv.executeShellCommandSync('cat /u01/app/oracle/oradata/ORCL/plain01.dbf');
    expect(plainContent).toContain('PLAIN_TS');
    expect(plainContent).toMatch(/ORACLE DATAFILE/);

    const secureContent = srv.executeShellCommandSync('cat /u01/app/oracle/oradata/ORCL/secure01.dbf');
    expect(secureContent).toContain('SECURE_TS');
    expect(secureContent).not.toContain('SECRET-1');
    expect(plainContent).toContain('SECRET-1');
    s.dispose();
  });

  it('an online-encrypted datafile turns unreadable at the moment it is re-encrypted', () => {
    const lab = boot('tde8');
    const { srv, subShell: s } = lab;
    withOpenWallet(lab);
    sql(s, "CREATE SMALLFILE TABLESPACE later_ts DATAFILE '/u01/app/oracle/oradata/ORCL/later01.dbf' SIZE 1M;");
    sql(s, "CREATE TABLE later_t TABLESPACE later_ts AS SELECT 'SECRET-1' word FROM dual;");
    sql(s, 'ALTER SYSTEM CHECKPOINT;');

    const before = srv.executeShellCommandSync('cat /u01/app/oracle/oradata/ORCL/later01.dbf');
    expect(before).toContain('SECRET-1');

    sql(s, 'ALTER TABLESPACE later_ts ENCRYPTION ONLINE ENCRYPT;');
    const after = srv.executeShellCommandSync('cat /u01/app/oracle/oradata/ORCL/later01.dbf');
    expect(after).not.toContain('SECRET-1');
    s.dispose();
  });
});

describe('column-level ENCRYPT also requires an open wallet with an active key', () => {
  it('ALTER TABLE MODIFY (col ENCRYPT) fails before a key exists, succeeds after', () => {
    const lab = boot('tde9');
    const { subShell: s } = lab;
    sql(s, 'CREATE TABLE system.customers (id NUMBER, ssn VARCHAR2(11));');

    const before = sql(s, 'ALTER TABLE system.customers MODIFY (ssn ENCRYPT);');
    expect(before).toMatch(/ORA-28365/);

    withOpenWallet(lab);

    const after = sql(s, 'ALTER TABLE system.customers MODIFY (ssn ENCRYPT);');
    expect(after).toContain('Table altered');

    const cols = sql(s, "SELECT table_name, column_name FROM dba_encrypted_columns WHERE table_name = 'CUSTOMERS';");
    expect(cols).toContain('SSN');
    s.dispose();
  });
});

describe('TDE is fully transparent to SQL: encrypted data reads and writes exactly like plaintext', () => {
  it('SELECT/INSERT against an encrypted tablespace behave identically to a normal one', () => {
    const lab = boot('tde10');
    const { subShell: s } = lab;
    withOpenWallet(lab);
    sql(s, "CREATE SMALLFILE TABLESPACE secure_ts DATAFILE '/u01/app/oracle/oradata/ORCL/secure01.dbf' SIZE 1M ENCRYPTION USING 'AES256' ENCRYPT;");
    const created = sql(s, 'CREATE TABLE vault (customer VARCHAR2(30)) TABLESPACE secure_ts;');
    expect(created).toContain('Table created');
    const inserted = sql(s, "INSERT INTO vault VALUES ('BOB');");
    expect(inserted).toMatch(/1 row created/);
    const rows = sql(s, 'SELECT customer FROM vault;');
    expect(rows).toContain('BOB');
    s.dispose();
  });
});
