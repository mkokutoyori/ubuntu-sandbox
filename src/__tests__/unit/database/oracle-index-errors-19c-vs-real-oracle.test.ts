/**
 * Battery b169 against Oracle Database 19c 19.9 (docker, non-CDB): DROP INDEX of the index that enforces a primary or unique key is ORA-02429 (caret under the index name); ORA-01408 carries its caret under the first column
 * even with a space before the parenthesis; ORA-25194 sits under the prefix length.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before; the witnesses (a plain index is dropped, a duplicate column list is ORA-01408) pass either way.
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

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'create table t (id number, a varchar2(10), b number);', 'create index i1 on t (a);', ...lines);

describe('19c index errors', () => {
  it('WITNESS: a plain index is dropped', async () => {
    expect(await lab('drop index i1;')).toContain('Index dropped.');
  });
  it('drop of the index behind a primary key', async () => {
    const statement = 'drop index pk';
    expect(await lab('alter table t add constraint pk primary key (id);', `${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('pk'))}*\nERROR at line 1:\nORA-02429: cannot drop index used for enforcement of unique/primary key`);
  });
  it('drop of the index behind a unique key', async () => {
    expect(await lab('alter table t add constraint uq unique (b);', 'drop index uq;')).toContain('ORA-02429');
  });
  it('WITNESS: the same column list twice is ORA-01408', async () => {
    expect(await lab('create index i2 on t (a);')).toContain('ORA-01408: such column list already indexed');
  });
  it('ORA-01408 caret under the first column with a space before the parenthesis', async () => {
    const statement = 'create bitmap index i4 on t (a)';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('(a') + 1)}*\nERROR at line 1:\nORA-01408`);
  });
  it('ORA-25194 caret under the prefix length', async () => {
    const statement = 'create index i3 on t (id, b) compress 3';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.length - 1)}*\nERROR at line 1:\nORA-25194`);
  });
});
