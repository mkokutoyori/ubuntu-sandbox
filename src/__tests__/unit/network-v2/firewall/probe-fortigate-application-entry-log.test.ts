/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 55): an application list entry has `log`, enabled by default.
 * It is evaluated: a matched flow of a passed application is logged as monitored while `log` is enabled and not at all
 * while it is disabled, and a blocked application is logged only while `log` is enabled. Before the fix 3 of the 5 cases
 * fall; the other two pass either way (the WITNESS, and the clean verdict of a passed application with log disabled).
 */
import { describe, it, expect } from 'vitest';
import { scanApplicationControl } from '@/network/devices/firewall/inspection/ContentInspector';
import { utmLog } from '@/network/devices/firewall/vendors/fortios/log/utmLog';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

const flow = { protocol: 'http' as const, sourcePort: 1000, destinationPort: 80, payload: 'GET / HTTP/1.1\r\nHost: x\r\n\r\n', oversize: false };
const list = (action: 'allow' | 'block', log?: boolean) => ({
  name: 'al', otherApplicationAction: 'allow' as const,
  entries: [{ id: '1', application: 'HTTP.BROWSER', action, log }],
});

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return out;
}

describe('application list entry log', () => {
  it('WITNESS: a blocked application is a blocked verdict', () => {
    expect(scanApplicationControl(flow, list('block')).blocked).toBe(true);
  });
  it('a passed application with log enabled is a monitored verdict', () => {
    const verdict = scanApplicationControl(flow, list('allow', true));
    expect(verdict.kind).toBe('application-blocked');
    expect(verdict.blocked).toBe(false);
  });
  it('a passed application with log disabled is clean', () => {
    expect(scanApplicationControl(flow, list('allow', false)).kind).toBe('clean');
  });
  it('a blocked application with log disabled is blocked but not logged', () => {
    const verdict = scanApplicationControl(flow, list('block', false));
    expect(verdict.blocked).toBe(true);
    expect(verdict.logged).toBe(false);
    expect(utmLog({ originalPacket: undefined } as never, verdict, 0)).toBeUndefined();
  });
  it('the CLI accepts log on an entry', async () => {
    const out = await lab('config application list', 'edit "al1"', 'config entries', 'edit 1', 'set log disable');
    expect(out[4]).toBe('');
  });
});
