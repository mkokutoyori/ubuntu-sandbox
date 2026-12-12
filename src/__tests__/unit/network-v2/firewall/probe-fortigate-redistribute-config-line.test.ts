/**
 * Measured on the real FortiOS 7.6.2 box (corpus misc 288 and the ospf6 `show full`): the predefined redistribute
 * entries of router rip, ospf6 and isis are shown as `config redistribute "name" ... end` blocks, every entry even when
 * it holds nothing, and entered with that same line. Before the fix 4 of the 4 cases fall.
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

describe('redistribute entries on the config line', () => {
  it('router rip shows the five entries as keyed blocks', async () => {
    const out = (await lab('config router rip', 'show'))[1];
    expect(out).toContain('config redistribute "connected"\n    end');
    expect(out).toContain('config redistribute "isis"');
  });
  it('the keyed line enters an entry', async () => {
    const out = await lab('config router rip', 'config redistribute "static"', 'set status enable', 'set metric 3', 'end', 'show');
    expect(out.slice(1, 4)).toEqual(['', '', '']);
    expect(out[5]).toContain('config redistribute "static"\n        set status enable\n        set metric 3\n    end');
  });
  it('ospf6 and isis take the same line', async () => {
    const out = await lab('config router ospf6', 'config redistribute "bgp"', 'set status enable', 'end', 'end',
      'config router isis', 'config redistribute "ospf"', 'set status enable');
    expect(out[1]).toBe('');
    expect(out[7]).toBe('');
  });
  it('an export of the shown text replays without a rejection', async () => {
    const { fw, text } = await (async () => {
      setHintsEnabled(false);
      const first = new FortiGate('firewall-fortinet', 'A', 0, 0);
      for (const line of ['config router rip', 'config redistribute "static"', 'set status enable', 'end', 'end']) await first.executeCommand(line);
      const shown = await first.executeCommand('show router rip');
      return { fw: new FortiGate('firewall-fortinet', 'B', 0, 0), text: shown };
    })();
    expect(await fw.replayConfig(text)).toEqual([]);
    expect(await fw.executeCommand('show router rip')).toContain('config redistribute "static"\n        set status enable');
  });
});
