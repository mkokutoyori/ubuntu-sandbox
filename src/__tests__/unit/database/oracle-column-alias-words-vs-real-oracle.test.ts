/**
 * Unquoted column aliases against Oracle Database Free 23.26.4 (docker): 67 of the 90 words probed (`select 1 <word> from dual`) are accepted as an alias, 23 are refused. The simulator refused 32 of the
 * accepted ones (LOCKED, TYPE, COUNT, RANGE, PARTITION, BEGIN, CACHE, KEY, FIRST, NEXT, OPEN, ROLE, PROFILE, TIMESTAMP, TABLESPACE, PACKAGE, PROCEDURE, FUNCTION ...) because the parser took only
 * IDENTIFIER tokens, and accepted MODE, SIZE and CLUSTER which Oracle reserves. The rule now follows V$RESERVED_WORDS of the real database: a RESERVED = 'Y' word, or a RES_SEMI = 'Y' word (USER, ROW,
 * ROWS, SESSION, COMMENT, AUDIT, LEVEL ...) is refused, every other keyword is an alias. END stays refused (it closes CASE). Table aliases are untouched (JOIN, ON ... follow a table).
 * Discrimination (git stash -- src/database): 24 of 34 cases fail before; the witnesses (plain identifier aliases, a join after a table) pass either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);

describe('unquoted column aliases', () => {
  it('witness: ordinary identifiers and a join after a table alias', async () => {
    const text = await sql('SELECT 1 total FROM dual a JOIN dual b ON a.dummy = b.dummy;');
    expect(text).toContain('TOTAL');
    expect(text).not.toContain('ORA-');
  });
  it.each(['locked', 'type', 'count', 'range', 'partition', 'begin', 'cache', 'key', 'first', 'next', 'open', 'role', 'profile', 'timestamp', 'tablespace', 'package', 'procedure', 'function', 'quota', 'plan'])('%s is accepted as an alias', async (word) => {
    const text = await sql(`SELECT 1 ${word} FROM dual;`);
    expect(text).not.toContain('ORA-');
    expect(text.toUpperCase()).toContain(word.toUpperCase());
  });
  it.each(['mode', 'size', 'cluster', 'comment', 'rows', 'user', 'session', 'row', 'audit', 'number', 'date', 'index'])('%s is refused as an alias', async (word) => {
    expect(await sql(`SELECT 1 ${word} FROM dual;`)).toContain('ERROR at line 1:');
  });
  it('a case expression aliased LOCKED reads back like the real run', async () => {
    const text = await sql("SELECT CASE WHEN dummy IS NOT NULL THEN 'yyyyyyy' END locked FROM dual;");
    expect(text).not.toContain('ORA-');
    expect(text).toContain('LOCKED');
  });
});
