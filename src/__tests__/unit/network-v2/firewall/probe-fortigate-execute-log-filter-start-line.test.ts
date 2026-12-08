/*
 * Probe: `execute log filter start-line <n>` and `execute log filter dump` (captured on a real FortiOS 7.6.2 build3462: a start-line that is
 * not a positive integer answers `Command fail. Return code -651`; `dump` prints category, device, start-line, view-lines (10 by default),
 * max-checklines, HA member, log search mode, pre-fetch-pages and the Oftp search string). The start line is evaluated: `execute log display`
 * begins at that record. Before the change 4 of the 5 cases fell (git stash); the witness (display with no filter) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';

function shell(): FortiShell {
  return new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
}

describe('execute log filter start-line', () => {
  it('refuses a start line that is not a positive integer', () => {
    const sh = shell();
    expect(sh.execute('execute log filter start-line 0')).toContain('Return code -651');
    expect(sh.execute('execute log filter start-line abc')).toContain('Return code -651');
  });

  it('dump shows the default filter', () => {
    const dumped = shell().execute('execute log filter dump');
    expect(dumped).toContain('start-line: 1');
    expect(dumped).toContain('view-lines: 10');
    expect(dumped).toContain('log search mode: on-demand');
  });

  it('dump follows the start line that was set', () => {
    const sh = shell();
    sh.execute('execute log filter start-line 4');
    expect(sh.execute('execute log filter dump')).toContain('start-line: 4');
  });

  it('reset puts the start line back to 1', () => {
    const sh = shell();
    sh.execute('execute log filter start-line 4');
    sh.execute('execute log filter reset');
    expect(sh.execute('execute log filter dump')).toContain('start-line: 1');
  });

  it('witness: display with no filter answers', () => {
    expect(shell().execute('execute log display')).toContain('logs found');
  });
});
