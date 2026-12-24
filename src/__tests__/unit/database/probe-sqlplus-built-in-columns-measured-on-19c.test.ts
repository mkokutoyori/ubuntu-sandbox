/**
 * Probe - the SHOW commands that print rows go through the COLUMN definitions SQL*Plus is born with, measured on ora19x (19.9.1).
 *
 * `COLUMN` alone lists 38 built-in definitions, not 5: SHOW SGA, ERRORS, RECYCLEBIN, EDITION, CON_NAME, CON_ID and PDBS are queries
 * whose columns bear those names, so a format, a heading, CLEAR COLUMNS, a title, COLSEP, UNDERLINE, NEWPAGE or PAGESIZE changes what
 * they print. RECYCLEBIN keeps its own separator, underline and heading and never pages; SGA never has headings. A column name between
 * quotes names the same definition as the bare one, and is listed as typed. SHOW EDITION answers. WORD_WRAPPED drops the spaces at
 * both ends of a line and the empty lines, and keeps the spaces inside a line; TRUNCATED stops at the first line break.
 *
 * Fixture `_sqlplus-column-definitions-19c.json`: the scripts and what 19c printed. Normalised on both sides: tabs widened, sizes of
 * the SGA, name of the container, recycle bin names and dates.
 *
 * Discriminated with `git stash push -- src/database`: 6 of 6 fall before the change, none passes either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import captured from './_sqlplus-column-definitions-19c.json';

function widened(line: string): string {
  return line.split('\t').reduce((text, part, index) => (index === 0 ? part : text.padEnd((Math.floor(text.length / 8) + 1) * 8) + part), '');
}

function comparable(text: string): string[] {
  const lines = text.split('\n').map(line => widened(line)
    .replace(/\bORCLCDB\b|CDB\$ROOT/, 'CONTAINER')
    .replace(/^[01]$/, 'CONTAINER ID')
    .replace(/ *\d{7,10}\b/g, ' SIZE')
    .replace(/BIN\$[^ |]*/, 'BIN')
    .replace(/\d{4}-\d\d-\d\d:\d\d:\d\d:\d\d/, 'DROPTIME')
    .replace(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d\d/, 'TODAY')
    .trimEnd());
  while (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

describe('SQL*Plus built-in column definitions', () => {
  it.each(captured)('$title', async ({ script, output }) => {
    const server = new LinuxServer('linux-server', 'DB', 0, 0);
    server.powerOn();
    const printed = await server.executeCommand(script.replace(/sqlplus/g, 'NLS_LANG=AMERICAN_AMERICA.US7ASCII sqlplus'));
    expect(comparable(printed)).toEqual(comparable(output));
  }, 60_000);
});
