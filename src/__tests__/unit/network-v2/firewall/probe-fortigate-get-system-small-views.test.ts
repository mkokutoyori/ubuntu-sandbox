/*
 * Probe: seven `get system` views read on a real FortiOS 7.6.2 (vrnetlab image) that the simulator answered with a parse error or did not
 * list: `fips-cc`, `ip-conflict status` and `ipv6-neighbor-cache` (silent), `ha-monitor` (`monitor-vlan        : disable`),
 * `speed-test-setting` (`latency-threshold   : 60`, `multiple-tcp-stream : 4`), `fortiguard-log-service status` (`FortiCloud info is
 * unavailable.`) and `security-rating` (a branch: `no object in the end`, -160). Checksums, session counters and the timezone list read
 * in the same capture carry values of the box and are not ported.
 * Discriminated with git stash on src/network: 6 of 7 fall before the change; the witness (`get system ha status`) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import '../../new_firewall/fortigateBatteryHarness';

const ask = (command: string) => new FortiGate('firewall-fortinet', 'FGT', 0, 0).executeCommand(command);

describe('small get system views', () => {
  it('witness: get system ha status still answers', async () => {
    expect(await ask('get system ha status')).toContain('HA Health Status');
  });

  it.each(['get system fips-cc', 'get system ip-conflict status', 'get system ipv6-neighbor-cache'])('%s is silent', async (command) => {
    expect(await ask(command)).toBe('');
  });

  it('get system ha-monitor', async () => {
    expect((await ask('get system ha-monitor')).trim()).toBe('monitor-vlan        : disable');
  });

  it('get system speed-test-setting', async () => {
    expect(await ask('get system speed-test-setting')).toBe('latency-threshold   : 60\nmultiple-tcp-stream : 4');
  });

  it('get system fortiguard-log-service status', async () => {
    expect(await ask('get system fortiguard-log-service status')).toBe('FortiCloud info is unavailable.');
  });

  it('get system security-rating is a branch', async () => {
    expect((await ask('get system security-rating')).split('\n').slice(0, 2)).toEqual(['no object in the end', 'Command fail. Return code -160']);
  });
});
