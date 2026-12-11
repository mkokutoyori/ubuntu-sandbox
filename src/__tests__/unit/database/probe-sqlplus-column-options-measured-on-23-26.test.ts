/**
 * Probe - the options of COLUMN as SQL*Plus 23.26 parses, lists and prints them, measured on Oracle Free 23.26 (gvenzl/oracle-free,
 * SQL*Plus 23.26): each fixture of fixtures/sqlplus-23.26-column-options was run with `sqlplus -s / as sysdba @script` and kept as
 * captured. 23.26 follows every SP2 message with a `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print;
 * the simulator announces 19c, so the probe drops those lines from the captures and from nothing else.
 *
 * What SQL*Plus does. FOLD_AFTER and FOLD_BEFORE (NEWLINE is FOLD_BEFORE) cut every record, headings, rows and COMPUTE lines alike,
 * into line groups at that column; a fold before the first column or after the last has no effect, two folds at one boundary make
 * one break, LINESIZE still wraps inside a group, and under RECSEP WRAP a record cut into groups is followed by the separator. The
 * height of a heading is that of the tallest heading of its group. A fold takes one optional integer, which the listing ignores
 * (`FOLD_AFTER 1 `). An option is recognised from a minimum abbreviation (NOP, PR, AL, NEW, FOLD_, ENT, WO, WR, TR, LIK are unknown);
 * an unknown option, a JUSTIFY outside LEFT/CENTER/CENTRE/RIGHT, an ENTMAP outside ON/OFF, a missing ALIAS/FORMAT/HEADING/NULL/LIKE
 * value or a LIKE naming no column refuses the whole command, which then changes nothing and creates nothing; NEW_VALUE and OLD_VALUE
 * without a name only warn (SP2-0317). CLEAR anywhere among the options deletes the column, and on an undefined column answers
 * SP2-0046. PRINT/NOPRINT and ON/OFF: the last one wins. LIKE copies every attribute but ON/OFF, and the explicit options of the same
 * command win whatever their order. ALIAS names the column for COLUMN, LIKE and BREAK ON, the newest column first; COMPUTE OF and
 * COMPUTE ON do not resolve it, they match the names literally. The listing order is COLUMN, ENTMAP, ALIAS, HEADING, FORMAT, NULL,
 * OLD_VALUE, NEW_VALUE, then FOLD_BEFORE, FOLD_AFTER, JUSTIFY, the wrap mode and PRINT/NOPRINT. A line ending with a hyphen
 * continues on the next one: the hyphen becomes a blank and the next line is appended as typed.
 *
 * Two answers are not reproduced, and recorded in TODO.md [oracle-sqlplus-column]: a NOPRINT column followed by a FOLD_BEFORE column
 * prints an empty first line per row and a blank heading line; `column b entmap format a3` answers `SP2-0642: SQL*Plus internal
 * error state 2540` before refusing "a3". The fixtures leave both out.
 *
 * Discriminated with `git stash`: the 11 cases fail before the change (folds ignored, one heading height for the whole record,
 * abbreviations accepted, refusals that still defined the column, no ALIAS/ENTMAP/LIKE as the real client, CLEAR of an undefined
 * column silent, continuation lines joined with one blank). The witness passes either way: FORMAT, HEADING and NULL listed, a
 * record wrapped by LINESIZE with one-line headings, NOPRINT and PRINT, a column OFF, and SP2-0046 on an undefined column.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-column-options');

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

describe('COLUMN options as SQL*Plus parses, lists and prints them', () => {
  it('WITNESS: FORMAT, HEADING and NULL listed, a record wrapped by LINESIZE, NOPRINT, PRINT, OFF, an undefined column', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('FOLD_AFTER and FOLD_BEFORE cut headings and rows into groups, and do nothing on the first or the last column', async () => {
    expect(await runScript('fold01')).toEqual(expected('fold01'));
  });

  it('each group of a folded record takes the height of its own tallest heading, LINESIZE still wraps inside a group', async () => {
    expect(await runScript('fold02')).toEqual(expected('fold02'));
  });

  it('fold listings, an unknown option refuses the whole command, and BREAK/COMPUTE records are cut at the fold', async () => {
    expect(await runScript('fold03')).toEqual(expected('fold03'));
  });

  it('a fold takes one integer, an unknown word after it refuses the command, OFF keeps the options', async () => {
    expect(await runScript('fold04')).toEqual(expected('fold04'));
  });

  it('options are recognised from their minimum abbreviation, and JUSTIFY takes a prefix of LEFT, CENTER, CENTRE or RIGHT', async () => {
    expect(await runScript('refuse01')).toEqual(expected('refuse01'));
  });

  it('missing values refuse, NEW_VALUE and OLD_VALUE only warn, CLEAR anywhere deletes, the last of PRINT/NOPRINT or ON/OFF wins', async () => {
    expect(await runScript('refuse02')).toEqual(expected('refuse02'));
  });

  it('every option listed in order, LIKE of an unknown column refused, ENTMAP ON/OFF', async () => {
    expect(await runScript('like01')).toEqual(expected('like01'));
  });

  it('LIKE copies every attribute but ON/OFF, resolves an alias, and the explicit options of the command win', async () => {
    expect(await runScript('like02')).toEqual(expected('like02'));
  });

  it('NEWLINE lists as FOLD_BEFORE, ENTMAP and ALIAS listed, BREAK and COMPUTE ON an alias', async () => {
    expect(await runScript('alias01')).toEqual(expected('alias01'));
  });

  it('COMPUTE OF and COMPUTE ON match names literally, BREAK ON an alias takes the newest column, CLEAR of an undefined column', async () => {
    expect(await runScript('alias02')).toEqual(expected('alias02'));
  });

  it('a hyphen at the end of a line becomes a blank and the next line is appended as typed', async () => {
    expect(await runScript('continuation')).toEqual(expected('continuation'));
  });
});
