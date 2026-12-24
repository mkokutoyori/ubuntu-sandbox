/*
 * Probe: five small `get` views read on a real FortiOS 7.6.2 (vrnetlab image) that the simulator answered with a parse error:
 * `get system source-ip status` (header, two blank lines and the `=======finished getting system source-ip status=======` footer when no
 * service is bound), `get router info vrrp` (silent), `get router info multicast` (`Command fail. Return code -9999`, the daemon is not
 * running), `get vpn status` and `get log fortianalyzer` (branches: `no object in the end`, -160).
 * Discriminated with git stash on src/network: 5 of 6 fall before the change; the witness (`get vpn ssl monitor`, silent) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import '../../new_firewall/fortigateBatteryHarness';

const ask = (command: string) => new FortiGate('firewall-fortinet', 'FGT', 0, 0).executeCommand(command);

describe('small get views', () => {
  it('witness: get vpn ssl monitor is silent', async () => {
    expect(await ask('get vpn ssl monitor')).toBe('');
  });

  it('get system source-ip status prints its header and footer', async () => {
    const out = await ask('get system source-ip status');
    expect(out.split('\n')[0]).toBe('The following services force their communication to use');
    expect(out).toContain('a specific source IP address:');
    expect(out.trim().endsWith('=======finished getting system source-ip status=======')).toBe(true);
  });

  it('get router info vrrp is silent', async () => {
    expect(await ask('get router info vrrp')).toBe('');
  });

  it('get router info multicast fails with -9999 while the daemon is not running', async () => {
    expect(await ask('get router info multicast')).toBe('Command fail. Return code -9999');
  });

  it('get vpn status is a branch', async () => {
    expect((await ask('get vpn status')).split('\n').slice(0, 2)).toEqual(['no object in the end', 'Command fail. Return code -160']);
  });

  it('get log fortianalyzer is a branch', async () => {
    expect((await ask('get log fortianalyzer')).split('\n').slice(0, 2)).toEqual(['no object in the end', 'Command fail. Return code -160']);
  });
});
