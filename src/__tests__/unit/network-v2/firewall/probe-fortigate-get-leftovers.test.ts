/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch): `get system checksum|info|session-helper-info`
 * and `get firewall iprope` are branches needing an argument, `get webfilter status` prints the service
 * table, user guest and ftgd-local-cat entries exist. Before the fix 6 of the 7 cases fall; the
 * `get system status` case is the witness that the lab itself answers.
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

describe('get leftovers', () => {
  it('WITNESS: get system status answers', async () => {
    expect((await lab('get system status'))[0]).toContain('Version:');
  });
  it.each(['get system checksum', 'get system info', 'get system session-helper-info', 'get firewall iprope'])(
    '%s needs an argument', async (command) => {
      expect((await lab(command))[0]).toContain('no object in the end');
    });
  it('get webfilter status lists the services', async () => {
    expect((await lab('get webfilter status'))[0]).toBe(
      'Locale       : english\n\nService      : Web-filter\nStatus       : Disable\n\nService      : Antispam\nStatus       : Disable\n\nService      : Virus Outbreak Prevention\nStatus       : Disable');
  });
  it('user guest and ftgd-local-cat custom1 are shipped', async () => {
    const out = await lab('get user local', 'get webfilter ftgd-local-cat');
    expect(out[0]).toContain('== [ guest ]');
    expect(out[1]).toContain('== [ custom1 ]');
  });
});
