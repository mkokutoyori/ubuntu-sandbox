/**
 * Coherence between the tablespace commands and the dictionary, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: DROP TABLESPACE of a tablespace
 * holding a table dropped it silently (the table kept pointing at a tablespace that no longer existed; Oracle says ORA-01549 and, with INCLUDING CONTENTS, drops the segments too),
 * ALTER DATABASE DEFAULT [TEMPORARY] TABLESPACE was accepted and ignored and DATABASE_PROPERTIES did not exist, AUTOEXTEND OFF left MAXBYTES at the file size where Oracle says 0, the
 * NEXT of AUTOEXTEND was parsed and thrown away (INCREMENT_BY ignored it) and DBA_TEMP_FILES.STATUS said AVAILABLE where Oracle says ONLINE.
 * Discrimination (git stash of the tracked sources, 8 cases): 7 fall before the fix; the single witness is an empty tablespace dropping normally.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;
const ORADATA = '/u01/app/oracle/oradata/ORCL';

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = async (query: string) => Number(/\d+/.exec((await sql(query)).replace(/-+/g, ''))![0]);

describe('DROP TABLESPACE', () => {
  const setup = () => sql(`CREATE TABLESPACE zzts DATAFILE '${ORADATA}/zzts01.dbf' SIZE 10M;`, 'CREATE USER zzf IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON zzts;', 'CREATE TABLE zzf.t (a NUMBER) TABLESPACE zzts;');

  it('an empty tablespace drops (witness)', async () => {
    await sql(`CREATE TABLESPACE zzts DATAFILE '${ORADATA}/zzts01.dbf' SIZE 10M;`);
    expect(await sql('DROP TABLESPACE zzts;')).toContain('Tablespace dropped.');
  });

  it('a tablespace holding a table is ORA-01549 and stays', async () => {
    await setup();
    expect(await sql('DROP TABLESPACE zzts;')).toMatch(/ORA-01549: tablespace not empty, use INCLUDING CONTENTS option/);
    expect(await count("SELECT COUNT(*) FROM dba_tablespaces WHERE tablespace_name = 'ZZTS';")).toBe(1);
    expect(await count("SELECT COUNT(*) FROM dba_tables WHERE owner = 'ZZF';")).toBe(1);
  });

  it('INCLUDING CONTENTS drops the tablespace and its tables', async () => {
    await setup();
    expect(await sql('DROP TABLESPACE zzts INCLUDING CONTENTS AND DATAFILES;')).toContain('Tablespace dropped.');
    expect(await count("SELECT COUNT(*) FROM dba_tables WHERE owner = 'ZZF';")).toBe(0);
    expect(await count("SELECT COUNT(*) FROM v$datafile WHERE name LIKE '%zzts01%';")).toBe(0);
  });

  it('an unknown tablespace is ORA-00959', async () => {
    expect(await sql('DROP TABLESPACE nosuch;')).toMatch(/ORA-00959/);
  });
});

describe('default tablespaces', () => {
  it('DATABASE_PROPERTIES reports the defaults and ALTER DATABASE DEFAULT changes them and the next user', async () => {
    expect(flat(await sql("SELECT property_value FROM database_properties WHERE property_name = 'DEFAULT_TEMP_TABLESPACE';"))).toContain('TEMP');
    await sql(`CREATE TEMPORARY TABLESPACE zztmp TEMPFILE '${ORADATA}/zztmp01.dbf' SIZE 5M;`, `CREATE TABLESPACE zzts DATAFILE '${ORADATA}/zzts01.dbf' SIZE 10M;`);
    await sql('ALTER DATABASE DEFAULT TEMPORARY TABLESPACE zztmp;', 'ALTER DATABASE DEFAULT TABLESPACE zzts;', 'CREATE USER zzu IDENTIFIED BY "Pw_12345";');
    expect(flat(await sql("SELECT property_value FROM database_properties WHERE property_name = 'DEFAULT_TEMP_TABLESPACE';"))).toContain('ZZTMP');
    expect(flat(await sql("SELECT property_value FROM database_properties WHERE property_name = 'DEFAULT_PERMANENT_TABLESPACE';"))).toContain('ZZTS');
    expect(flat(await sql("SELECT default_tablespace, temporary_tablespace FROM dba_users WHERE username = 'ZZU';"))).toMatch(/ZZTS ZZTMP/);
  });

  it('a permanent tablespace cannot be the default temporary one (ORA-12902) and an unknown one is ORA-00959', async () => {
    expect(await sql('ALTER DATABASE DEFAULT TEMPORARY TABLESPACE users;')).toMatch(/ORA-12902/);
    expect(await sql('ALTER DATABASE DEFAULT TABLESPACE nosuch;')).toMatch(/ORA-00959/);
  });
});

describe('datafile attributes', () => {
  it('AUTOEXTEND OFF gives MAXBYTES 0 and AUTOEXTEND ON NEXT gives its increment in blocks', async () => {
    await sql(`CREATE TABLESPACE zzts DATAFILE '${ORADATA}/zzts01.dbf' SIZE 10M AUTOEXTEND ON NEXT 1M MAXSIZE 100M;`);
    expect(flat(await sql("SELECT autoextensible, maxbytes, increment_by FROM dba_data_files WHERE tablespace_name = 'ZZTS';"))).toMatch(/YES 104857600 128/);
    await sql(`ALTER DATABASE DATAFILE '${ORADATA}/zzts01.dbf' AUTOEXTEND OFF;`);
    expect(flat(await sql("SELECT autoextensible, maxbytes FROM dba_data_files WHERE tablespace_name = 'ZZTS';"))).toMatch(/NO 0/);
  });

  it('a tempfile is ONLINE', async () => {
    await sql(`CREATE TEMPORARY TABLESPACE zztmp TEMPFILE '${ORADATA}/zztmp01.dbf' SIZE 5M;`);
    expect(flat(await sql("SELECT status FROM dba_temp_files WHERE tablespace_name = 'ZZTMP';"))).toContain('ONLINE');
  });
});
