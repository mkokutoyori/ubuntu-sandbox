/**
 * Indexes against Oracle Database Free 23.26.4 (docker), one script on both sides: CREATE INDEX refused INVISIBLE / VISIBLE / REVERSE / COMPRESS n; DBA_INDEXES lacked COMPRESSION, PREFIX_LENGTH, VISIBILITY, FUNCIDX_STATUS,
 * TABLESPACE_NAME and most of the 64-column set; a descending column was typed NORMAL and listed under its own name (Oracle: FUNCTION-BASED NORMAL, hidden column SYS_NC00004$, expression in DBA_IND_EXPRESSIONS, a view the
 * simulator did not have); a second index on an indexed column list was accepted (ORA-01408), ALTER INDEX answered a parse error for VISIBLE / INVISIBLE / COALESCE / a bogus option (ORA-02243), a visible duplicate
 * was not refused (ORA-14147), COMPRESS prefix lengths were not checked (ORA-25194) and LOGGING / NOLOGGING / COALESCE were treated as a REBUILD that cleared UNUSABLE.
 * Discrimination (git stash of the tracked sources): all 10 cases fail before the fix (the witness reads VISIBILITY, a column DBA_INDEXES did not have).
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzo IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzo.t (a NUMBER, b VARCHAR2(10), c DATE);');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const one = async (name: string, columns: string) => flat(await sql(`SELECT ${columns} AS s FROM dba_indexes WHERE owner = 'ZZO' AND index_name = '${name}';`));

describe('CREATE INDEX options and DBA_INDEXES', () => {
  it('witness: a plain index is NORMAL, NONUNIQUE, VALID and VISIBLE', async () => {
    await sql('CREATE INDEX zzo.i0 ON zzo.t(a);');
    expect(await one('I0', "index_type || ':' || uniqueness || ':' || status || ':' || visibility")).toContain('NORMAL:NONUNIQUE:VALID:VISIBLE');
  });
  it('creates an invisible index and flips it', async () => {
    await sql('CREATE INDEX zzo.i1 ON zzo.t(c) INVISIBLE;');
    expect(await one('I1', 'visibility')).toContain('INVISIBLE');
    await sql('ALTER INDEX zzo.i1 VISIBLE;');
    expect(await one('I1', 'visibility')).toMatch(/S -+ VISIBLE/);
  });
  it('types a reverse index NORMAL/REV and a compressed one with its prefix', async () => {
    await sql('CREATE INDEX zzo.i2 ON zzo.t(a) REVERSE;', 'CREATE INDEX zzo.i3 ON zzo.t(a, b) COMPRESS 1;');
    expect(await one('I2', 'index_type')).toContain('NORMAL/REV');
    expect(await one('I3', "compression || ':' || prefix_length")).toContain('ENABLED:1');
  });
  it('lists a descending column as FUNCTION-BASED with a hidden column and an expression', async () => {
    await sql('CREATE INDEX zzo.i4 ON zzo.t(a, b DESC);');
    expect(await one('I4', "index_type || ':' || funcidx_status")).toContain('FUNCTION-BASED NORMAL:ENABLED');
    expect(flat(await sql("SELECT column_name || ':' || descend AS s FROM dba_ind_columns WHERE index_owner = 'ZZO' AND index_name = 'I4' ORDER BY column_position;"))).toContain('A:ASC SYS_NC00004$:DESC');
    expect(flat(await sql("SELECT column_expression FROM dba_ind_expressions WHERE index_owner = 'ZZO' AND index_name = 'I4';"))).toContain('"B"');
    expect(flat(await sql("SELECT column_position AS s FROM dba_ind_expressions WHERE index_owner = 'ZZO' AND index_name = 'I4';"))).toContain('2');
  });
});

describe('index rules', () => {
  it('refuses a second index on the same column list (ORA-01408)', async () => {
    await sql('CREATE INDEX zzo.i5 ON zzo.t(a);');
    expect(await sql('CREATE INDEX zzo.i6 ON zzo.t(a) INVISIBLE;')).toContain('ORA-01408');
    expect(await sql('CREATE BITMAP INDEX zzo.i7 ON zzo.t(a);')).toContain('ORA-01408');
    expect(await sql('CREATE BITMAP INDEX zzo.i8 ON zzo.t(a) INVISIBLE;')).toContain('Index created.');
  });
  it('refuses to make a duplicate visible (ORA-14147)', async () => {
    await sql('CREATE INDEX zzo.i9 ON zzo.t(a);', 'CREATE BITMAP INDEX zzo.i10 ON zzo.t(a) INVISIBLE;');
    expect(await sql('ALTER INDEX zzo.i10 VISIBLE;')).toContain('ORA-14147');
  });
  it('checks the COMPRESS prefix length (ORA-25194)', async () => {
    expect(await sql('CREATE INDEX zzo.i11 ON zzo.t(b) COMPRESS 2;')).toContain('ORA-25194');
  });
  it('answers ORA-02243 to an unknown ALTER INDEX option', async () => {
    await sql('CREATE INDEX zzo.i12 ON zzo.t(a);');
    expect(await sql('ALTER INDEX zzo.i12 BOGUS;')).toContain('ORA-02243');
  });
  it('keeps an index UNUSABLE through COALESCE and LOGGING, and rebuilds it with REBUILD', async () => {
    await sql('CREATE INDEX zzo.i13 ON zzo.t(a);', 'ALTER INDEX zzo.i13 UNUSABLE;', 'ALTER INDEX zzo.i13 COALESCE;', 'ALTER INDEX zzo.i13 NOLOGGING;');
    expect(await one('I13', "status || ':' || logging")).toContain('UNUSABLE:NO');
    await sql('ALTER INDEX zzo.i13 REBUILD;');
    expect(await one('I13', 'status')).toMatch(/S -+ VALID/);
  });
  it('rebuilds NOCOMPRESS over a compressed index', async () => {
    await sql('CREATE INDEX zzo.i14 ON zzo.t(a, b) COMPRESS 2;', 'ALTER INDEX zzo.i14 REBUILD NOCOMPRESS;');
    expect(await one('I14', 'compression')).toMatch(/S -+ DISABLED/);
  });
});
