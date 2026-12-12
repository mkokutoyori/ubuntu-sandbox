/**
 * SET ENCRYPTION and SET DECRYPTION outside a RUN block, measured on RMAN 23.26.4 (container ora, FREE; 19 statements).
 * `set encryption on|off [identified by <pw> [only]] [for all tablespaces] [algorithm '<a>']` answers `executing command: SET encryption` (the first one prints the repository notice after it) and
 * `set decryption identified by <pw>[, <pw>]` answers `executing command: SET decryption`; the passwords may be bare identifiers, single- or double-quoted. The simulator refused both (`unknown command`).
 * The incomplete and stray-word forms carry the real lists and columns (RMAN-01009 / 01008 / 01007). The password is stored nowhere: no backup is encrypted nor decrypted by these statements (TODO.md [rman-set-accepted-unevaluated]).
 * Discriminated with git stash on src/terminal: 16 of the 20 cases fall; the four witnesses (set decryption;, set decryption identified;, set encryption;, set decryption wallet;, already refused with the same lists) pass either way.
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
});

describe('accepted forms', () => {
  it.each([["set encryption on;", "SET encryption"], ["set encryption off;", "SET encryption"], ["set encryption on identified by 'x' only;", "SET encryption"], ["set encryption on identified by x;", "SET encryption"], ["set encryption on identified by \"x\" only;", "SET encryption"], ["set encryption identified by 'x';", "SET encryption"], ["set decryption identified by x;", "SET decryption"], ["set decryption identified by \"x\", 'y';", "SET decryption"], ["set encryption on for all tablespaces;", "SET encryption"], ["set encryption on algorithm 'AES256';", "SET encryption"]] as ReadonlyArray<readonly [string, string]>)('%s', (statement, answer) => {
    const out = batch(statement);
    expect(out).toContain(`executing command: ${answer}`);
    expect(out).not.toContain('RMAN-00569');
  });
  it('the first one prints the repository notice after its answer', () => {
    expect(batch('set encryption on;')).toContain('executing command: SET encryption\nusing target database control file instead of recovery catalog');
  });
});

describe('refused forms', () => {
  it.each([["set decryption;", ["RMAN-01009: syntax error: found \";\": expecting one of: \"identified, wallet\"", "RMAN-01007: at line 1 column 15 file: standard input"]], ["set decryption identified;", ["RMAN-01009: syntax error: found \";\": expecting one of: \"by\"", "RMAN-01007: at line 1 column 26 file: standard input"]], ["set decryption identified by;", ["RMAN-01009: syntax error: found \";\": expecting one of: \"double-quoted-string, identifier, single-quoted-string\"", "RMAN-01007: at line 1 column 29 file: standard input"]], ["set encryption;", ["RMAN-01009: syntax error: found \";\": expecting one of: \"algorithm, identified, off, on, using\"", "RMAN-01007: at line 1 column 15 file: standard input"]], ["set encryption on identified;", ["RMAN-01009: syntax error: found \";\": expecting one of: \"by\"", "RMAN-01007: at line 1 column 29 file: standard input"]], ["set encryption on identified by;", ["RMAN-01009: syntax error: found \";\": expecting one of: \"double-quoted-string, identifier, single-quoted-string\"", "RMAN-01007: at line 1 column 32 file: standard input"]], ["set encryption on identified by 'x' foo;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"algorithm, identified, newline, off, only, on, using, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 37 file: standard input"]], ["set encryption on identified by 'x' only foo;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"algorithm, identified, newline, off, on, using, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 42 file: standard input"]], ["set decryption wallet;", ["RMAN-01009: syntax error: found \";\": expecting one of: \"open\"", "RMAN-01007: at line 1 column 22 file: standard input"]]] as ReadonlyArray<readonly [string, readonly string[]]>)('%s', (statement, lines) => {
    expect(batch(statement).split('\n').filter(line => /^RMAN-010(?:07|08|09)/.test(line))).toEqual(lines);
  });
});
