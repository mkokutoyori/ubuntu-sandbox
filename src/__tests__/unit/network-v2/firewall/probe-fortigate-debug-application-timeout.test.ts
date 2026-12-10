/**
 * `diagnose debug application <daemon> <level>` measured on the real FortiOS 7.6.2 box:
 * a non-zero level answers `Debug messages will be on for 30 minutes.`, level 0 is silent,
 * `miglogd x` answers `'x' is not a valid debug level.  Please enter an <integer> value.`
 * and `miglogd` is an accepted daemon.
 * Before the fix 3 of the 4 cases fall (message missing, wrong refusal wording, miglogd refused);
 * the level 0 case passes either way (witness: the command itself is accepted).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

describe('diagnose debug application timeout notice', () => {
  const fw = () => new FortiGate('fw1');
  it('announces the 30 minute window for a non-zero level', async () => {
    expect(await fw().executeCommand('diagnose debug application dhcps -1')).toContain('Debug messages will be on for 30 minutes.');
  });
  it('accepts miglogd', async () => {
    expect(await fw().executeCommand('diagnose debug application miglogd 1')).toContain('Debug messages will be on for 30 minutes.');
  });
  it('refuses a non integer level in the box wording', async () => {
    expect(await fw().executeCommand('diagnose debug application miglogd x'))
      .toContain("'x' is not a valid debug level.  Please enter an <integer> value.");
  });
  it('stays silent for level 0', async () => {
    expect((await fw().executeCommand('diagnose debug application dhcps 0')).trim()).toBe('');
  });
});
