/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch): firewall traffic-class is keyed by a class-id
 * of 2-31 with a class-name, system speed-test-schedule is keyed by an interface and carries nine attributes,
 * and firewall internet-service-addition / extension refuse any key (`entry not found in datasource`,
 * -3: the database holds nothing to extend on this image). Before the fix 3 of the 4 cases fall; the witness
 * checks the lab answers.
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

describe('traffic-class, speed-test-schedule, internet-service-addition', () => {
  it('WITNESS: get system status answers', async () => {
    expect((await lab('get system status'))[0]).toContain('Version:');
  });
  it('traffic-class keys are 2-31 and carry a class-name', async () => {
    const out = await lab('config firewall traffic-class', 'edit 1', 'edit 5', 'set class-name "voice"', 'show full');
    expect(out[1]).toContain('must be in the range of 2-31');
    expect(out[2]).toContain("new entry '5' added");
    expect(out[4]).toContain('set class-name "voice"');
  });
  it('speed-test-schedule is keyed by an interface', async () => {
    const out = await lab('config system speed-test-schedule', 'edit port1', 'show full');
    expect(out[1]).toContain("new entry 'port1' added");
    expect(out[2]).toContain('set mode Auto');
  });
  it('internet-service-addition and extension have no entry to edit', async () => {
    expect((await lab('config firewall internet-service-addition', 'edit 1'))[1]).toContain('entry not found in datasource');
    expect((await lab('config firewall internet-service-extension', 'edit 1'))[1]).toContain('entry not found in datasource');
  });
});
