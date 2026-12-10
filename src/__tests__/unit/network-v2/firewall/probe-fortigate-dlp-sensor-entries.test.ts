/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3 and one `set ?` probe): a dlp sensor entry carries a
 * mandatory dictionary (checked in the datasource), a count of 1-255 and a status. Before the fix 4 of the 5
 * cases fall; the sensor match-type is the witness.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of ['config dlp sensor', 'edit "s1"', 'config entries', 'edit 1', ...lines]) out.push((await fw.executeCommand(line)).trim());
  return out.slice(4);
}

describe('dlp sensor entries', () => {
  it('WITNESS: the sensor takes a match-type', async () => {
    setHintsEnabled(false);
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await fw.executeCommand('config dlp sensor');
    await fw.executeCommand('edit "s1"');
    expect((await fw.executeCommand('set match-type match-all')).trim()).toBe('');
  });
  it('dictionary is checked in the datasource', async () => {
    expect((await lab('set dictionary bogus'))[0]).toContain('entry not found in datasource');
  });
  it('count keeps 1-255', async () => {
    expect((await lab('set count 0'))[0]).toContain('must be in the range of 1-255');
  });
  it('status takes enable or disable', async () => {
    expect((await lab('set status maybe'))[0]).toContain("command parse error before 'maybe'");
  });
  it('dictionary is mandatory at next', async () => {
    expect((await lab('next'))[0]).toContain("Attribute 'dictionary' MUST be set.");
  });
});
