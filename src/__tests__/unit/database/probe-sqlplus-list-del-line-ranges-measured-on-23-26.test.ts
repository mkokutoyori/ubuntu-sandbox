/**
 * Probe - the line ranges of LIST and DEL and their refusals, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): each
 * fixture of fixtures/sqlplus-23.26-line-ranges was run with `sqlplus -s / as sysdba @script` and kept as captured. 23.26 follows every
 * SP2 message with a `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print; the simulator announces 19c, so the
 * probe drops those lines from the captures and from nothing else. The 19c SQL*Plus message reference names the same texts: SP2-0026 No
 * lines to delete, SP2-0223 No lines in buffer_name buffer, SP2-0224 invalid starting line number, SP2-0225 invalid ending line number,
 * SP2-0226 Invalid line number, SP2-0622 Starting line number must be less than ending line number.
 *
 * What SQL*Plus does. LIST (L, LI, LIS) and DEL (no abbreviation: `d 2` and `de 2` are SP2-0042) take the same range: `n`, `m n`, `*`
 * (the current line), LAST (L, LA, LAS), a signed number (`+3`, `02`); a third word is ignored. A start that is not a line number is
 * SP2-0224, an end that is not one SP2-0225; a start after the end is SP2-0622, checked before the buffer size; then a single line out
 * of the buffer is `SP2-0226: Invalid line number` and a range out of it `SP2-0226: Invalid line number range` (`m m` counts as a single
 * line). An empty buffer answers SP2-0223 (LIST) or SP2-0026 (DEL) whatever follows. After DEL the line following the deleted range is
 * current, or the new last line when none follows; after LIST the last listed line is.
 *
 * Discriminated with `git stash`: the 4 range cases fail before the change (DEL knew only `DEL` and `DEL n`, LIST answered SP2-0226 or
 * SP2-0042 to every refusal, LI, LIS and the LAST abbreviations were unknown, DEL kept the old current line). The witness passes either
 * way: DEL and DEL n, LIST with no range, `m n`, `*` and LAST, a line number typed alone, a line out of the buffer.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-line-ranges');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const expandTabs = (line: string): string => {
  let expanded = '';
  for (const character of line) expanded += character === '\t' ? ' '.repeat(8 - (expanded.length % 8)) : character;
  return expanded.replace(/\s+$/, '');
};

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n').map(expandTabs);

const expected = (name: string): string[] =>
  screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8').split('\n').filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/')).join('\n'));

const runScript = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('LIST and DEL line ranges as SQL*Plus reads them', () => {
  it('WITNESS: DEL and DEL n, LIST with no range, m n, * and LAST, a line number alone, a line out of the buffer', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('DEL m n, m *, * n, m LAST, LAST and *, a reversed range kept intact, no abbreviation, a terminator after the range', async () => {
    expect(await runScript('range01')).toEqual(expected('range01'));
  });

  it('DEL refusals one by one, a third number ignored, and the line made current after each deletion', async () => {
    expect(await runScript('range02')).toEqual(expected('range02'));
  });

  it('LIST refusals: a bad start, a bad end, a reversed range, a range out of the buffer, a line typed alone', async () => {
    expect(await runScript('range03')).toEqual(expected('range03'));
  });

  it('an empty buffer before the range, LI and LIS, signed numbers, LAST abbreviated, the same start and end', async () => {
    expect(await runScript('range04')).toEqual(expected('range04'));
  });
});
