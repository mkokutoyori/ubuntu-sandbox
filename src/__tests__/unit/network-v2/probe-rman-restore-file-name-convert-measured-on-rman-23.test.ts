/**
 * RESTORE DATABASE FILE_NAME_CONVERT, measured on RMAN 23.26.4 (container ora, FREE; only statements that fail before any file is touched): an unparenthesized list counts every quoted string and
 * every bare word as a pattern, and an odd count is `Starting restore`, the channel lines, RMAN-03002 and `RMAN-06588: number of patterns (n) to DB_FILE_NAME_CONVERT should be even` (the message
 * names DB_FILE_NAME_CONVERT whichever keyword was typed: `'a'` is 1, `'a','b' foo` is 3); a parenthesized list followed by a word is the restore continuation list at the word's column.
 * The simulator ran the restore for all three. Even lists are not evaluated by the simulator (SET NEWNAME and FILE_NAME_CONVERT renames are accepted and not applied: TODO [rman-set-accepted-unevaluated]).
 * Discriminated with git stash on src/terminal: 3 of the 5 cases fall; the two that pass either way are the witnesses (an even list, a valid parenthesized list) proving the checks do not fire on valid forms.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  batch('backup database;');
});

describe('odd number of patterns', () => {
  it.each([["restore database file_name_convert 'a'", 1], ["restore database file_name_convert 'a','b' foo", 3]])('%s', (typed, count) => {
    const out = batch(`${typed};`);
    expect(out).toContain('Starting restore at');
    expect(out).toContain('RMAN-03002: failure of restore command at');
    expect(out).toContain(`RMAN-06588: number of patterns (${count}) to DB_FILE_NAME_CONVERT should be even`);
  });
});

describe('parenthesized list', () => {
  it('a word after the list is refused with the restore continuation list', () => {
    const out = batch("restore database file_name_convert ('a','b') foo;");
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, to restore point, until restore point, until, using, validate, ;"');
    expect(out).toContain('RMAN-01007: at line 1 column 46 file: standard input');
  });
  it("witness: ('a','b') alone is valid", () => {
    expect(batch("restore database file_name_convert ('a','b');")).not.toContain('RMAN-00558');
  });
});

describe('even unparenthesized list', () => {
  it("witness: 'a','b' is not an odd-pattern error", () => {
    expect(batch("restore database file_name_convert 'a','b';")).not.toContain('RMAN-06588');
  });
});
