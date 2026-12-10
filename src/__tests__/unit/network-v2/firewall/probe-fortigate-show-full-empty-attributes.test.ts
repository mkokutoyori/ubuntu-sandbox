/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3): `show full` of an icap profile, a videofilter profile
 * and an emailfilter profile prints an empty reference as `set <name> ''` and an empty list as
 * `unset <name>`; the tables of the other corpora do not (a global rule regressed 5 of their cases, so the
 * rule is a per-table flag). Before the fix 3 of the 4 cases fall; the icap comment line is the witness.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function showFull(path: string, key: string): Promise<string> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  await fw.executeCommand(path);
  await fw.executeCommand(`edit "${key}"`);
  return (await fw.executeCommand('show full')).trim();
}

describe('show full prints empty attributes', () => {
  it('WITNESS: an icap profile prints its comment', async () => {
    expect(await showFull('config icap profile', 'i1')).toContain("set comment ''");
  });
  it('an icap profile prints its empty reference and its empty lists', async () => {
    const out = await showFull('config icap profile', 'i1');
    expect(out).toContain("set replacemsg-group ''");
    expect(out).toContain('unset file-transfer');
    expect(out).toContain('unset extension-feature');
  });
  it('a videofilter profile prints its empty reference', async () => {
    expect(await showFull('config videofilter profile', 'v1')).toContain("set replacemsg-group ''");
  });
  it('an emailfilter profile prints its empty options and tables', async () => {
    const out = await showFull('config emailfilter profile', 'ef1');
    expect(out).toContain('unset options');
    expect(out).toContain('unset spam-bword-table');
  });
});
