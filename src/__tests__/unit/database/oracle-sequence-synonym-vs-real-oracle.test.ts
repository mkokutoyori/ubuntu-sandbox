/**
 * Sequences and synonyms against Oracle Database Free 23.26.4 (docker, battery b111): ALTER SEQUENCE ... MAXVALUE below the current value with an INCREMENT larger than the range is ORA-04005 (the increment check comes before the current-value checks); ORA-04004 is one line, not wrapped inside the message;
 * a name that resolves through a synonym to a table that does not exist (never created, or dropped) is ORA-00980 `synonym translation is no longer valid`, not ORA-00942, for a select, DML and a public synonym alike.
 * Not closed (TODO.md): the default MAX_VALUE is 28 nines on the real box and 1E28 here (a JavaScript double; SQL*Plus shows 1.0000E+28 in both, but a concatenation prints the digits), the 23ai wording of ORA-08002 (`Sequence C##SQ2.CURRVAL is not yet defined in this session.`), USER_OBJECTS status of a synonym whose target was dropped, the ORA-04005 / ORA-04009 order for a CREATE.
 * Discrimination (git stash -- src/database): 2 of 4 cases fail before; the witness (a valid synonym) and the ORA-04005 case pass either way (the lab never calls NEXTVAL, so ORA-04009 does not compete there; the check order of SequenceRules is the measured one: an increment wider than the range is ORA-04005 before ORA-04009, an increment equal to the range is ORA-04009 first).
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 220\n${lines.join('\n')}\nEXIT\nEOF`);
const tagged = (out: string, tag: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.startsWith(`${tag}:`)).map(line => line.slice(tag.length + 1));

describe('sequences', () => {
  it('MAXVALUE below the range of a large INCREMENT is ORA-04005', async () => {
    const out = await sql('create sequence c##sq1 start with 5 increment by 5 minvalue 1 maxvalue 100 cycle;', 'alter sequence c##sq1 increment by 50 maxvalue 120;', 'alter sequence c##sq1 maxvalue 10;');
    expect(out).toContain('ORA-04005: The INCREMENT must be less than the MAXVALUE minus MINVALUE.');
  });
  it('ORA-04004 is on one line', async () => {
    expect(await sql('create sequence c##sq3 minvalue 10 maxvalue 5;')).toContain('ORA-04004: The MINVALUE integer value is not less than the MAXVALUE integer value.');
  });
});

describe('synonyms', () => {
  it('witness: a synonym of an existing table answers', async () => {
    const out = await sql('create table c##syt (id number);', 'create synonym c##sy1 for c##syt;', "select 'c:' || count(*) from c##sy1;");
    expect(tagged(out, 'c')).toEqual(['0']);
  });
  it('a synonym of a table that does not exist is ORA-00980, private and public', async () => {
    const out = await sql('create synonym c##sy2 for c##nowhere;', 'select * from c##sy2;', 'create public synonym c##psy2 for c##nowhere;', 'select * from c##psy2;', 'insert into c##sy2 values (1);');
    expect(out.match(/ORA-00980: synonym translation is no longer valid/g)).toHaveLength(3);
    expect(out).not.toContain('ORA-00942');
  });
});
