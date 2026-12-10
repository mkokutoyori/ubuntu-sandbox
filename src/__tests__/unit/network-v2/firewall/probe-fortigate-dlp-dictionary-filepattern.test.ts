/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3): `config dlp dictionary` (entries child, type refused
 * by the datasource, type mandatory at next) and `config dlp filepattern` (integer key, mandatory name, entries
 * child with filter-type) exist. Before the fix 5 of the 6 cases fall; get system status is the witness.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return out;
}

describe('dlp dictionary and filepattern', () => {
  it('WITNESS: get system status answers', async () => {
    expect((await lab('get system status'))[0]).toContain('Version:');
  });
  it('a dictionary takes match-type and refuses a bad uuid', async () => {
    const out = await lab('config dlp dictionary', 'edit "d1"', 'set match-type bogus', 'set match-type match-all', 'set uuid bogus');
    expect(out[2]).toContain("command parse error before 'bogus'");
    expect(out[3]).toBe('');
    expect(out[4]).toContain("value parse error before 'bogus'");
  });
  it('a dictionary entry needs a type that the datasource refuses', async () => {
    const out = await lab('config dlp dictionary', 'edit "d1"', 'config entries', 'edit 1', 'set type credit-card', 'next');
    expect(out[4]).toContain('entry not found in datasource');
    expect(out[5]).toContain("Attribute 'type' MUST be set.");
  });
  it('a dictionary entry pattern is refused while type is empty', async () => {
    const out = await lab('config dlp dictionary', 'edit "d1"', 'config entries', 'edit 1', 'set pattern "x"');
    expect(out[4]).toContain('node_check_object fail! for pattern is empty.');
  });
  it('a filepattern entry takes a filter-type', async () => {
    const out = await lab('config dlp filepattern', 'edit 1', 'set name "fp1"', 'config entries', 'edit 1', 'set filter-type bogus', 'set filter-type type');
    expect(out[5]).toContain("command parse error before 'bogus'");
    expect(out[6]).toBe('');
  });
  it('a filepattern needs a name at next', async () => {
    const out = await lab('config dlp filepattern', 'edit 1', 'next');
    expect(out[2]).toContain("Attribute 'name' MUST be set.");
  });
});
