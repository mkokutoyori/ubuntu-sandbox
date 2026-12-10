/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 9-21): an application custom `category` takes any unsigned
 * integer, `protocol`, `technology`, `behavior` and `vendor` take names, ids or `all` and refuse anything else with
 * `user define attr <name> parse operator return error <value>` (-160), and an entry whose signature is not an
 * `F-SBID( ... )` text is refused at `next` (`object set operator error, -714 discard the setting`). Before the fix 6 of
 * the 8 cases fall; the other two pass either way (the WITNESS, a valid signature is kept, and `vendor all`, which the old multi-choice accepted).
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

const OPEN = ['config application custom', 'edit "ac1"'];
const SIGNATURE = 'set signature "F-SBID( --name abc; --protocol tcp; --flow from_client; --pattern abc; )"';

describe('application custom values', () => {
  it('WITNESS: a valid signature is kept', async () => {
    expect((await lab(...OPEN, SIGNATURE, 'next'))[3]).toBe('');
  });
  it('category takes any unsigned integer', async () => {
    expect((await lab(...OPEN, 'set category 999'))[2]).toBe('');
  });
  it('protocol takes a name', async () => {
    expect((await lab(...OPEN, 'set protocol TCP'))[2]).toBe('');
  });
  it('protocol refuses an unknown word', async () => {
    const out = (await lab(...OPEN, 'set protocol bogus'))[2];
    expect(out).toContain('user define attr protocol parse operator return error bogus');
    expect(out).toContain('Return code -160');
  });
  it('technology refuses an unknown word and accepts all', async () => {
    const out = await lab(...OPEN, 'set technology bogus', 'set technology all');
    expect(out[2]).toContain('user define attr technology parse operator return error bogus');
    expect(out[3]).toBe('');
  });
  it('behavior refuses an unknown word', async () => {
    expect((await lab(...OPEN, 'set behavior bogus'))[2]).toContain('user define attr behavior parse operator return error bogus');
  });
  it('vendor takes all', async () => {
    expect((await lab(...OPEN, 'set vendor all'))[2]).toBe('');
  });
  it('an entry without a valid signature is not kept', async () => {
    const out = (await lab(...OPEN, 'set signature bogus', 'next'))[3];
    expect(out).toContain('object set operator error, -714 discard the setting');
  });
});
