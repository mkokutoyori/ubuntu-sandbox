/*
 * Probe: the vocabulary of the simulator's `get`, `diagnose` and `execute` trees against the one of a REAL FortiOS 7.6.2 (vrnetlab image,
 * QEMU). `fixtures/fortios-7.6.2-command-tree.json` holds the words the real box offered for `?` after 48 prefixes (the three roots and
 * their first sub-levels). Measured: the real box offers 716 words the simulator does not have (it carries a subset of the command set:
 * `get firewall` has 58 more tables, `diagnose` 48 more families, `execute` 68 more commands...) and the simulator offers 8 the real box
 * does not (words of features a single-VDOM VM image hides, and three `execute log` operations the real image lacks). The first number is the open work, recorded in TODO.md; this probe pins the
 * second: a word the simulator offers must exist on the real image, except the documented list below, so the simulator never invents a
 * command. Discriminated by adding an invented word to a vocabulary: the probe names it.
 *
 * Witness: the roots of the three trees are compared at all, and the real `get` offers `firewall`, `router`, `system` that the simulator
 * also offers.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import '../../new_firewall/fortigateBatteryHarness';

const real = (JSON.parse(readFileSync(join(__dirname, 'fixtures', 'fortios-7.6.2-command-tree.json'), 'utf8')) as { levels: Record<string, string[]> }).levels;

const SIMULATOR_ONLY: Readonly<Record<string, readonly string[]>> = {
  get: ['vdom'],
  'get system': ['nat64', 'vdom-property'],
  'get sys': ['nat64', 'vdom-property'],
  'diagnose sys': ['checkused'],
  'diagnose netlink': ['port'],
  'execute log': ['delete', 'delete-all', 'roll'],
};

function simulated(shell: FortiShell, prefix: string): string[] {
  return shell.help(`${prefix} `).map((line) => line.trim().split(/\s{2,}/)[0]).filter((word) => /^[a-z][a-z0-9_-]*$/.test(word));
}

describe('the simulator offers no command word a real FortiOS 7.6.2 does not offer', () => {
  const shell = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
  const COMPLETED_VALUE_LEVELS = new Set(['execute enter']);

  it('witness: the three roots are compared and share their main branches', () => {
    expect(Object.keys(real)).toEqual(expect.arrayContaining(['get', 'diagnose', 'execute']));
    for (const word of ['firewall', 'router', 'system']) {
      expect(real.get).toContain(word);
      expect(simulated(shell, 'get')).toContain(word);
    }
  });

  it('every level offers only words the real image offers, but the documented ones', () => {
    const invented: Record<string, string[]> = {};
    for (const [prefix, words] of Object.entries(real)) {
      if (COMPLETED_VALUE_LEVELS.has(prefix)) continue;
      const known = new Set(words);
      const extra = simulated(shell, prefix).filter((word) => !known.has(word));
      if (extra.length > 0) invented[prefix] = extra.sort();
    }
    const expected = Object.fromEntries(Object.entries(SIMULATOR_ONLY).map(([prefix, words]) => [prefix, [...words].sort()]));
    expect(invented).toEqual(expected);
  });
});
