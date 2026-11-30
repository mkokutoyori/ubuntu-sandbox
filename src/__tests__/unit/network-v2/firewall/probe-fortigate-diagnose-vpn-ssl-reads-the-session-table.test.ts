/**
 * FortiOS 7.6.7 CLI Reference: `diagnose vpn ssl list` (List current connections), `diagnose vpn ssl user-session` and `diagnose vpn ssl statistics`
 * were refused (`diagnose vpn ssl` had no entry); they now read the same session table as `execute vpn sslvpn list`, so the two views cannot
 * disagree, and `execute vpn sslvpn del-all` empties it. The layout of the statistics lines is not in the reference and is ours.
 *
 * Measured on the base: 2 of 3 fall (the two cases that run the diagnose commands); the witness (`execute vpn sslvpn list` shows the seeded session) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

function lab() {
  const fw = new FortiGate('firewall-fortinet', 'FGT1', 0, 0);
  fw.getSslVpnPortal().sessionTable().open({ user: 'alice', group: 'REMOTE', sourceIp: '198.51.100.7', mode: 'web' });
  return { fw, sh: new FortiShell(fw) };
}

describe('diagnose vpn ssl', () => {
  it('witness: execute vpn sslvpn list shows the session', () => {
    expect(lab().sh.execute('execute vpn sslvpn list')).toContain('alice');
  });

  it('list and user-session show the session the execute view shows', () => {
    const { sh } = lab();
    expect(sh.execute('diagnose vpn ssl list')).toContain('alice');
    expect(sh.execute('diagnose vpn ssl user-session')).toContain('198.51.100.7');
  });

  it('statistics counts it and del-all empties the table', () => {
    const { sh } = lab();
    expect(sh.execute('diagnose vpn ssl statistics')).toContain('web sessions: 1');
    sh.execute('execute vpn sslvpn del-all');
    expect(sh.execute('diagnose vpn ssl statistics')).toContain('total sessions: 0');
    expect(sh.execute('diagnose vpn ssl list')).not.toContain('alice');
  });
});
