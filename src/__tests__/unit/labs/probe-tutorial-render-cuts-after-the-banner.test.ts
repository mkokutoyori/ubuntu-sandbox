/**
 * Probe: a cut step (`head`/`tail`) counts the lines the reader sees. The RMAN banner (`Recovery Manager: Release`, its `Version` line, `Copyright (c)`) is never shown, so it is not
 * counted and never leaves an omission marker behind.
 * Measured before the fix, in chapter 13 of the RMAN book: `LIST BACKUP TAG 'dimanche'` cut with head 6 and tail 0, and the second `CROSSCHECK BACKUP` cut with head 4 and tail 3, printed
 * `[... 2 lignes omises ...]` and `[... 1 ligne omise ...]` under `rman target /`: the connection part was cut while it still held the banner, which the rendering removes afterwards.
 * Discriminated with git stash on src/labs: 2 of the 3 cases fall. Passes either way: the witness, a cut of the command's own output, which has no banner.
 */
import { describe, it, expect } from 'vitest';
import { renderStep } from '@/labs/tutorial/render';
import type { TutorialRecord, TutorialStep } from '@/labs/tutorial/engine';

const BANNER = ['', 'Recovery Manager: Release 19.0.0.0.0 - Production on Wed Jan 13 23:30:36 2027', 'Version 19.3.0.0.0', '', 'Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.', '', 'connected to target database: ORCL (DBID=1603570525)', ''].join('\n');
const LISTING = ['using target database control file instead of recovery catalog', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].join('\n');

function rendered(step: Partial<TutorialStep>): string[] {
  const record: TutorialRecord = {
    step: { id: 'cut', device: 'SRV-A', kind: 'rman', input: 'LIST BACKUP;', expects: [], ...step },
    command: 'LIST BACKUP;',
    output: LISTING,
    parts: [{ command: 'rman target /', prompt: 'oracle@srv-ora:~$ ', output: BANNER }, { command: 'LIST BACKUP;', prompt: 'RMAN> ', output: LISTING }],
    missing: [],
    forbidden: [],
  };
  return renderStep(record, {}).split('\n').slice(1, -1);
}

describe('a cut step counts what the reader sees', () => {
  it('witness: the command output is cut and the omission counted', () => {
    expect(rendered({ head: 6, tail: 0 })).toContain('[... 4 lignes omises ...]');
  });

  it('the connection part keeps every visible line under a short head', () => {
    const lines = rendered({ head: 6, tail: 0 });
    expect(lines.slice(0, lines.indexOf('RMAN> LIST BACKUP;'))).toEqual(['oracle@srv-ora:~$ rman target /', '', 'connected to target database: ORCL (DBID=1603570525)', '']);
  });

  it('no omission marker is left where the banner was', () => {
    const lines = rendered({ head: 4, tail: 3 });
    expect(lines.slice(0, lines.indexOf('RMAN> LIST BACKUP;')).some(line => line.includes('omise'))).toBe(false);
  });
});
