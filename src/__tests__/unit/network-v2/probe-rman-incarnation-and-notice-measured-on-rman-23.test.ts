/**
 * Measured on RMAN 23.26.4 (docker exec ora, rman target / < script):
 * - the line "using target database control file instead of recovery catalog" is printed once per session by the first
 *   SHOW, CONFIGURE, LIST or REPORT (the simulator printed it for jobs only), before the command's own output;
 * - LIST INCARNATION prints the recorded incarnations (not an invented PARENT row), dates as DD-MON-YY, and a rule line
 *   whose STATUS dashes are 3 wide ("--- ---------- ----------");
 * - REPORT UNRECOVERABLE with nothing to report prints its three header lines and nothing else (the simulator added
 *   "no files require backup due to unrecoverable operations");
 * - SHOW and REPORT print their first line straight after the command, no blank line (LIST keeps its blank).
 * Discriminated with `git stash push -- src/terminal`: 8 of the 10 cases fall (the once-per-session case falls too, the
 * notice never being printed). WITNESSES that pass either way: LIST INCARNATION keeps its table header, and invents no
 * parent incarnation (the lab holds one incarnation, the simulator listed it already).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const NOTICE = 'using target database control file instead of recovery catalog';
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const occurrences = (text: string, needle: string): number => text.split(needle).length - 1;

describe('repository notice and listings measured on RMAN 23.26', () => {
  it.each(['SHOW ALL;', 'CONFIGURE MAXSETSIZE TO 10G;', 'LIST BACKUP;', 'REPORT SCHEMA;'])('%s as first command prints the notice', (command) => {
    expect(rman(command)).toContain(NOTICE);
  });

  it('the notice precedes the output of the command', () => {
    const out = rman('SHOW MAXSETSIZE;');
    expect(out.indexOf(NOTICE)).toBeGreaterThan(-1);
    expect(out.indexOf(NOTICE)).toBeLessThan(out.indexOf('RMAN configuration parameters'));
  });

  it('witness: the notice is printed once per session', () => {
    expect(occurrences(rman('SHOW MAXSETSIZE;', 'LIST BACKUP;', 'REPORT SCHEMA;'), NOTICE)).toBe(1);
  });

  it('LIST INCARNATION prints dates as DD-MON-YY and the 3-dash STATUS rule', () => {
    const out = rman('LIST INCARNATION;');
    expect(out).toContain('------- ------- -------- ---------------- --- ---------- ----------');
    expect(out).toMatch(/CURRENT 1\s+\d\d-[A-Z]{3}-\d\d/);
  });

  it('witness: LIST INCARNATION keeps its table header', () => {
    expect(rman('LIST INCARNATION;')).toContain('DB Key  Inc Key DB Name  DB ID            STATUS  Reset SCN  Reset Time');
  });

  it('LIST INCARNATION invents no parent incarnation', () => {
    expect(rman('LIST INCARNATION;')).not.toContain('PARENT');
  });

  it('REPORT UNRECOVERABLE with nothing to report adds no line of its own', () => {
    expect(rman('REPORT UNRECOVERABLE;')).not.toContain('no files require backup');
  });
});
