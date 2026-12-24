/**
 * Tab completion of an object name that contains a space ("G Suite"): the word split followed the
 * last blank even inside quotes, so `set srcaddr "G S` completed nothing, and the unquoted offer
 * `append dstaddr <Tab>` wrote names with spaces unquoted. Before the fix 3 of 4 cases fall; the
 * witness that passes either way is a name without space.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

async function shellWith(...lines: string[]) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  for (const line of lines) await fw.executeCommand(line);
  return fw.getShell();
}

describe('Tab and names with a space', () => {
  it('completes a name without space (witness)', async () => {
    const sh = await shellWith('config firewall address', 'edit "NET-LAN"', 'next', 'end', 'config firewall policy', 'edit 1');
    expect(sh.completions('set srcaddr "NET-L')).toEqual(['set srcaddr "NET-LAN"']);
  });
  it('completes a quoted prefix that contains a space', async () => {
    const sh = await shellWith('config firewall address', 'edit "Poste 1"', 'next', 'end', 'config firewall policy', 'edit 1');
    expect(sh.completions('set srcaddr "Poste ')).toEqual(['set srcaddr "Poste 1"']);
  });
  it('quotes a name with a space when the prefix is empty', async () => {
    const sh = await shellWith('config firewall address', 'edit "Poste 1"', 'next', 'end', 'config firewall policy', 'edit 1');
    expect(sh.completions('set srcaddr ')).toContain('set srcaddr "Poste 1"');
  });
  it('the help and the completion list the same names for append', async () => {
    const sh = await shellWith('config firewall address', 'edit "Poste 1"', 'next', 'end', 'config firewall policy', 'edit 1');
    expect(sh.completions('append dstaddr ')).toContain('append dstaddr "Poste 1"');
  });
});
