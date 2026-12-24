/**
 * Column headings of unaliased select items and functions over DUAL, against Oracle Database Free 23.26.4 (docker), one script on both sides: the heading of an expression is its text as typed,
 * upper-cased, with every blank removed (-0.25 stays -0.25, 1 + 2 is 1+2, UPPER( 'x y' ) is UPPER('XY'), CASE WHEN 1=1 THEN 2 END is CASEWHEN1=1THEN2END); the simulator printed EXPR for a negative
 * literal, a CASE and a subquery, spaced the binary operators (1 + 2), dropped the quotes of a literal argument, and every function applied to DUMMY of a DUAL read through a table alias answered NULL
 * (lower(dummy) gave an empty value and nvl(d.dummy, 'q') gave q).
 * Discrimination (git stash of the tracked sources): see the commit message.
 * UPPER('abc') is a CHAR(3), and Oracle 19c 19.3, the release the simulator announces, cuts its heading to that width: UPP (capture
 * t19k.out); the expectation follows that capture, and UPPER('abcdefghijklmnop'), a CHAR(16), is cut to UPPER('ABCDEFGHI on 23.26.4.
 * A literal argument keeps its quotes where the column is wide enough (TO_CHAR(D,'MONTH'), probe-oracle-expression-types-measured-on-oracle-19c).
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
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('headings of unaliased items', () => {
  it('keep the typed text, upper-cased, without blanks', async () => {
    const out = flat(await sql('SELECT -0.25, 1 + 2, 2 * 3.5, (1 + 2) * 3, -ABS(3), ABS( -3 ) FROM dual;'));
    expect(out).toContain('-0.25 1+2 2*3.5 (1+2)*3 -ABS(3) ABS(-3)');
  });

  it('a CASE keeps its words glued, a literal argument keeps its quotes', async () => {
    const out = flat(await sql("SELECT CASE WHEN 1 = 1 THEN 2 END, UPPER('abc'), NVL(NULL, 1) FROM dual;"));
    expect(out).toContain('CASEWHEN1=1THEN2END UPP NVL(NULL,1)');
    const wide = flat(await sql("SELECT CASE WHEN 1 = 1 THEN 2 END, UPPER('abcdefghijklmnop'), NVL(NULL, 1) FROM dual;"));
    expect(wide).toContain("CASEWHEN1=1THEN2END UPPER('ABCDEFGHI NVL(NULL,1)");
  });

  it('an alias still wins (witness)', async () => {
    expect(flat(await sql('SELECT 1 + 2 AS total FROM dual;'))).toMatch(/TOTAL -+ 3/);
  });

  it('the heading of a qualified column is the column, cut to its width', async () => {
    expect(await sql('SELECT d.dummy FROM dual d;')).toMatch(/^D\s*$/m);
  });
});

describe('functions over DUMMY', () => {
  it('see the value of the DUAL row through its alias, its name or bare', async () => {
    const out = flat(await sql("SELECT LOWER(dummy), LOWER(d.dummy), NVL(d.dummy, 'q'), NVL(dummy, 'q') AS n FROM dual d;"));
    expect(out).toMatch(/x x X X/);
  });
});
