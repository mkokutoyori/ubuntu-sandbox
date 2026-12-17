/*
 * Probe: committing a `firewall address6` that still covers ::/0 asks, as a real FortiOS 7.6.2 build3462 does (utm2 capture, entry
 * 94): "The IPv6 address is set to ::/0 which means all IPv6 addresses." / "Do you want to continue? (y/n)", and any answer but y
 * discards the entry: "object set operator error, -651 discard the setting", code 1 on `next`; on `end` the code is the operator
 * error's own, as every captured `end` shows (absent1 282, absent2 582, vpnssl 56: -651). The fixed-key table `endpoint-control
 * fctems` has no `delete` (utm3 332-333: "Unknown action 0").
 * Hints are off, as in the differential harness.
 * Before the change 5 of 7 cases fell (git stash). The two witnesses pass either way: an address6 with a real prefix commits
 * without a question, and a saved lab holding a confirmed ::/0 entry reopens with it, the replay answering no question.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

beforeEach(() => { setHintsEnabled(false); });
afterEach(() => { setHintsEnabled(true); });

function shell(): FortiShell {
  return new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
}

function run(sh: FortiShell, lines: string[]): string[] {
  return lines.map(line => sh.execute(line));
}

const QUESTION = 'The IPv6 address is set to ::/0 which means all IPv6 addresses.\nDo you want to continue? (y/n)';

describe('config firewall address6: an entry that covers ::/0', () => {
  it('is questioned on next', () => {
    const answers = run(shell(), ['config firewall address6', 'edit "a6"', 'next']);
    expect(answers[2]).toBe(QUESTION);
  });

  it('any answer but y discards it', () => {
    const sh = shell();
    const answers = run(sh, ['config firewall address6', 'edit "a6"', 'next', 'end', 'show firewall address6']);
    expect(answers[3]).toBe('object set operator error, -651 discard the setting\nCommand fail. Return code 1');
    expect(answers[4]).not.toContain('edit "a6"');
  });

  it('y commits it', () => {
    const sh = shell();
    const answers = run(sh, ['config firewall address6', 'edit "a6"', 'next', 'y', 'end', 'show firewall address6']);
    expect(answers[3]).toBe('');
    expect(answers[5]).toContain('edit "a6"');
  });

  it('on end, a refusal carries the operator error code', () => {
    const sh = shell();
    const answers = run(sh, ['config firewall address6', 'edit "a6"', 'end', 'n']);
    expect(answers[2]).toBe(QUESTION);
    expect(answers[3]).toBe('object set operator error, -651 discard the setting\nCommand fail. Return code -651');
    expect(sh.getPrompt()).toBe('FGT # ');
  });

  it('witness: a real prefix commits without a question', () => {
    const answers = run(shell(), ['config firewall address6', 'edit "a6"', 'set ip6 2001:db8::/64', 'next']);
    expect(answers[3]).toBe('');
  });

  it('witness: a saved lab holding a confirmed ::/0 entry reopens with it', async () => {
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    for (const line of ['config firewall address6', 'edit "a6"', 'next', 'y', 'edit "a7"', 'set ip6 2001:db8::/64', 'next', 'end']) {
      await fw.executeCommand(line);
    }
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[fw.getId(), fw as Equipment]]), [])));
    const imported = await importTopology(saved);
    expect(imported.warnings).toEqual([]);
    const reopened = [...imported.deviceInstances.values()][0] as FortiGate;
    const shown = await reopened.executeCommand('show firewall address6');
    expect(shown).toContain('edit "a6"');
    expect(shown).toContain('set ip6 2001:db8::/64');
  });
});

describe('config endpoint-control fctems', () => {
  it('has no delete', () => {
    const answers = run(shell(), ['config endpoint-control fctems', 'delete 1', 'delete 99']);
    expect(answers[1]).toBe('Unknown action 0');
    expect(answers[2]).toBe('Unknown action 0');
  });
});
