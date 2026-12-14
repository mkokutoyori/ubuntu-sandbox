/**
 * Battery b170 against Oracle Database 19c 19.9 (docker, non-CDB): a row that breaks several constraints answers the CHECK first, then the primary/unique key, then the foreign key, whatever the declaration order;
 * DISABLE CONSTRAINT <pk> CASCADE disables the foreign keys that depend on it; a check with a subquery is ORA-02251 (caret under select); a foreign key to a table with no primary key and no column list is ORA-02268
 * (caret under the table); a unique key on the columns of an existing key is ORA-02261 (caret under the keyword).
 * Discrimination (git stash -- src/database): 7 of 9 cases fail before; the witnesses (a lone FK violation, a lone check violation) pass either way.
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
  'create table p (id number primary key);', 'insert into p values (1);',
  'create table t1 (id number, pid number, v number, constraint t1_fk foreign key (pid) references p(id), constraint t1_ck check (v > 0), constraint t1_pk primary key (id));',
  'create table t2 (id number, pid number, v number, constraint t2_pk primary key (id), constraint t2_ck check (v > 0), constraint t2_fk foreign key (pid) references p(id));',
  'insert into t1 values (1, 1, 1);', 'insert into t2 values (1, 1, 1);', ...lines);

describe('19c constraint rules', () => {
  it('WITNESS: a lone foreign key violation is ORA-02291', async () => {
    expect(await lab('insert into t1 values (2, 9, 1);')).toContain('ORA-02291: integrity constraint (C##Z_T.T1_FK) violated - parent key not found');
  });
  it('WITNESS: a lone check violation is ORA-02290', async () => {
    expect(await lab('insert into t1 values (2, 1, -1);')).toContain('ORA-02290: check constraint (C##Z_T.T1_CK) violated');
  });
  it('check and foreign key broken: the check answers, FK declared first', async () => {
    expect(await lab('insert into t1 values (2, 9, -1);')).toContain('ORA-02290: check constraint (C##Z_T.T1_CK) violated');
  });
  it('primary key and foreign key broken: the key answers, FK declared first', async () => {
    expect(await lab('insert into t1 values (1, 9, 1);')).toContain('ORA-00001: unique constraint (C##Z_T.T1_PK) violated');
  });
  it('check, key and foreign key broken: the check answers', async () => {
    expect(await lab('insert into t2 values (1, 9, -1);')).toContain('ORA-02290: check constraint (C##Z_T.T2_CK) violated');
  });
  it('DISABLE CONSTRAINT ... CASCADE disables the dependent foreign keys', async () => {
    const out = await lab('create table q (id number constraint q_pk primary key);', 'create table r (qid number constraint r_fk references q(id));',
      'alter table q disable constraint q_pk;', 'alter table q disable constraint q_pk cascade;', "select constraint_name || '|' || status from user_constraints where table_name in ('Q', 'R') order by 1;");
    expect(out).toContain('ORA-02297: cannot disable constraint (C##Z_T.Q_PK) - dependencies exist');
    expect(out).toContain('Q_PK|DISABLED');
    expect(out).toContain('R_FK|DISABLED');
  });
  it('a check with a subquery is ORA-02251 under select', async () => {
    const statement = 'alter table t1 add constraint t1_c2 check (v in (select 1 from dual))';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('select'))}*\nERROR at line 1:\nORA-02251: subquery not allowed here`);
  });
  it('a foreign key to a table without a primary key is ORA-02268 under the table', async () => {
    const statement = 'alter table t1 add foreign key (v) references t3';
    expect(await lab('create table t3 (x number);', `${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('t3'))}*\nERROR at line 1:\nORA-02268: referenced table does not have a primary key`);
  });
  it('a unique key on the columns of the primary key is ORA-02261', async () => {
    const statement = 'alter table t1 add unique (id)';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('unique'))}*\nERROR at line 1:\nORA-02261: such unique or primary key already exists in the table`);
  });
});
