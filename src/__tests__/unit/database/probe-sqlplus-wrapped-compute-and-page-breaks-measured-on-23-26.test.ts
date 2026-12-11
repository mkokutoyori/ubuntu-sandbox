/**
 * Probe - COMPUTE lines of a row that wraps over several LINESIZE groups, WORD_WRAPPED values, and where a page breaks around a
 * BREAK SKIP, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): each fixture of
 * fixtures/sqlplus-23.26-break-compute was run with `sqlplus -s / as sysdba @script` and kept as captured (none prints an error, so
 * none carries the `Help:` line 23.26 adds). The 19.3 image these pages were first measured on was lost; the 19.3 pagination probe
 * (probe-sqlplus-pagination-measured-on-oracle-19c) still passes under the rules below.
 *
 * What SQL*Plus does. A COMPUTE block is records like a row: the mark record (`*` under the break column, `-` under each computed
 * column), then one record per function, the label under the break column (the first column for REPORT). When the columns wrap
 * over several LINESIZE groups, each record is cut per group as a row is, an empty line standing for a group with nothing in it,
 * and under RECSEP WRAP each record is followed by the record separator; RECSEP EACH and OFF put none after a COMPUTE record. A
 * WORD_WRAPPED column drops leading blanks, so its numbers and its COMPUTE values print at the left. A row reprints its BREAK
 * value only when it is the first printed line of its page: a row that follows the separator or the continuation of the previous
 * row on a new page does not. A page that holds nothing but SKIP lines is never closed: the SKIP lines and the next row's first
 * line go on it even past its last line (visible when the headings leave one or two lines per page).
 *
 * Discriminated with `git stash`: the 6 cases fail before the change (COMPUTE records printed on one line past LINESIZE with no
 * separator, WORD_WRAPPED numbers right-aligned, the BREAK value reprinted after a separator that opened the page, a page closed
 * after its SKIP lines). The witness passes either way: BREAK with the value reprinted on a page a row opens, BREAK SKIP with COMPUTE
 * and ON REPORT, and the listing of a BREAK with ON REPORT written twice, on narrow pages.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-break-compute');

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

const expected = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const runScript = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('COMPUTE lines of wrapped rows and page breaks around BREAK SKIP as SQL*Plus prints them', () => {
  it('WITNESS: BREAK values reprinted on a page a row opens, SKIP with COMPUTE and ON REPORT, ON REPORT written twice', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('a COMPUTE block is cut per LINESIZE group, one record per function, with LABEL, several functions and ON REPORT', async () => {
    expect(await runScript('wrap01')).toEqual(expected('wrap01'));
  });

  it('RECSEP EACH puts no separator after COMPUTE lines, WORD_WRAPPED values print at the left, RECSEPCHAR separates records', async () => {
    expect(await runScript('wrap02')).toEqual(expected('wrap02'));
  });

  it('RECSEP OFF and EACH put no separator after the COMPUTE records of a wrapped row', async () => {
    expect(await runScript('wrap03')).toEqual(expected('wrap03'));
  });

  it('SKIP lines at the end and the top of a page, WORD_WRAPPED numbers and COMPUTE values', async () => {
    expect(await runScript('skip01')).toEqual(expected('skip01'));
  });

  it('pages of two to six lines: the BREAK value is reprinted only on the first line of a page, SKIP-only pages stay open', async () => {
    expect(await runScript('skip02')).toEqual(expected('skip02'));
  });

  it('a page of one line: the row after a SKIP that opened the page prints on that page', async () => {
    expect(await runScript('skip03')).toEqual(expected('skip03'));
  });
});
