/**
 * The ROWID pseudo-column against Oracle Database Free 23.26.4 (docker, battery b98): `rowid` is an 18-character extended rowid (data object id, file, block, row) that identifies a row of a table across statements and survives an UPDATE of the row;
 * MIN / MAX / DISTINCT / = / IN work on it, `select *` does not return it, USER_TAB_COLUMNS does not list it, a join of two tables makes an unqualified `rowid` ambiguous (ORA-00918), a qualified one is fine,
 * `delete ... where rowid not in (select min(rowid) ... group by ...)` removes the duplicates, `update ... where rowid = (...)` touches one row, ROWIDTOCHAR is the identity, CHARTOROWID refuses a text that is not a rowid
 * (ORA-01410), DBMS_ROWID.ROWID_OBJECT / RELATIVE_FNO / BLOCK_NUMBER / ROW_NUMBER decode it.
 * Not closed (TODO.md): a rowid compared with a text that is not a rowid is ORA-01410 on the real box and silently false here, rowids are stable across UPDATE but not across a rollback that restores copies of the rows, a row that moves
 * (ALTER TABLE ... MOVE, SHRINK) keeps its rowid, UROWID columns, ROWID as a stored column type with its width, the group-function mix `length(rowid) || min(rowid)` (ORA-00937), the numbers of the block / row do not follow Oracle's physical layout.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before (ORA-00904 on the first `rowid`); the select-* / USER_TAB_COLUMNS case passes either way, it is the witness that the hidden column does not leak.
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

const SETUP = [
  'create table c##r (id number, n varchar2(5));',
  'create table c##r2 (id number);',
  "insert into c##r values (1,'a');", "insert into c##r values (1,'a');", "insert into c##r values (2,'b');", "insert into c##r values (2,'b');", "insert into c##r values (2,'b');",
  'insert into c##r2 values (1);',
  'commit;',
];
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${SETUP.join('\n')}\n${lines.join('\n')}\nEXIT\nEOF`);
const tagged = (out: string, tag: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.startsWith(`${tag}:`)).map(line => line.slice(tag.length + 1));

describe('ROWID', () => {
  it('is 18 characters, distinct per row, and orderable', async () => {
    const out = await sql("select 'a:' || length(min(rowid)) || ':' || length(max(rowid)) from c##r;", "select 'b:' || count(distinct rowid) || ':' || (case when min(rowid) < max(rowid) then 'ordered' else 'same' end) from c##r;");
    expect(tagged(out, 'a')).toEqual(['18:18']);
    expect(tagged(out, 'b')).toEqual(['5:ordered']);
  });
  it('is not part of select * nor of USER_TAB_COLUMNS', async () => {
    const out = await sql("select 'c:' || count(*) from (select * from c##r);", "select 'd:' || count(*) from user_tab_columns where table_name = 'C##R' and column_name = 'ROWID';");
    expect(tagged(out, 'c')).toEqual(['5']);
    expect(tagged(out, 'd')).toEqual(['0']);
  });
  it('= and IN with a subquery', async () => {
    const out = await sql("select 'e:' || count(*) from c##r where rowid = (select min(rowid) from c##r where id = 1);", "select 'f:' || count(*) from c##r where rowid in (select min(rowid) from c##r group by id);");
    expect(tagged(out, 'e')).toEqual(['1']);
    expect(tagged(out, 'f')).toEqual(['2']);
  });
  it('a qualified rowid in a join, an unqualified one is ambiguous', async () => {
    const out = await sql("select 'g:' || a.id || ':' || (case when a.rowid <> b.rowid then 'diff' else 'same' end) from c##r a join c##r2 b on a.id = b.id order by a.rowid;", 'select rowid from c##r a, c##r2 b where a.id = b.id;');
    expect(tagged(out, 'g')).toEqual(['1:diff', '1:diff']);
    expect(out).toContain('ORA-00918');
  });
  it('removes the duplicates', async () => {
    const out = await sql('delete from c##r where rowid not in (select min(rowid) from c##r group by id, n);', "select 'h:' || id || ':' || n from c##r order by id;");
    expect(tagged(out, 'h')).toEqual(['1:a', '2:b']);
  });
  it('an UPDATE keeps the rowid, an UPDATE by rowid touches one row', async () => {
    const out = await sql("update c##r set n = 'z' where rowid = (select min(rowid) from c##r);", "select 'i:' || count(*) from c##r where n = 'z';", "select 'j:' || (case when min(rowid) = (select min(rowid) from c##r where n = 'z') then 'kept' else 'moved' end) from c##r;");
    expect(tagged(out, 'i')).toEqual(['1']);
    expect(tagged(out, 'j')).toEqual(['kept']);
  });
  it('ROWIDTOCHAR, CHARTOROWID and ORA-01410', async () => {
    const out = await sql("select 'k:' || (case when rowidtochar(rowid) = rowid then 'same' end) from c##r where rownum = 1;", "select 'l:' || count(*) from c##r where rowid = chartorowid(rowidtochar(rowid));", "select chartorowid('junk') from dual;");
    expect(tagged(out, 'k')).toEqual(['same']);
    expect(tagged(out, 'l')).toEqual(['5']);
    expect(out).toContain('ORA-01410: invalid ROWID');
  });
  it('DBMS_ROWID decodes it', async () => {
    const out = await sql("select 'm:' || (case when dbms_rowid.rowid_object(rowid) > 0 then 'ok' end) || ':' || dbms_rowid.rowid_relative_fno(rowid) from c##r where rownum = 1;");
    expect(tagged(out, 'm')).toEqual(['ok:1']);
  });
});
