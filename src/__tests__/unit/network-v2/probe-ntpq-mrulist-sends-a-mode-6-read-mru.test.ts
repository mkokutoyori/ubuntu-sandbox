/**
 * NTPsec ntpq `mrulist` (ntpq/ntpq.c, CTL_OP_READ_MRU = 10): the monitoring list of an NTP server is read with a mode 6 request,
 * the successor of the mode 7 `monlist` that ntpdc sent (ntpdc is gone from Ubuntu 22.04, and chronyd, the time daemon of this
 * image, answers neither).
 *
 * Measured on the base: `ntpq -c mrulist` answered "***Command `mrulist' unknown" (1 of 2 cases falls); the witness
 * (`associations` towards the same silent host gets the same refusal wording) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function lab() {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const a = new LinuxServer('linux-server', 'A', 0, 0);
  const b = new LinuxServer('linux-server', 'B', 0, 0);
  new Cable('1').connect(a.getPorts()[0], sw.getPorts()[0]);
  new Cable('2').connect(b.getPorts()[0], sw.getPorts()[1]);
  a.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  b.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  return a;
}

describe('ntpq mrulist', () => {
  it('witness: associations towards a host with no NTP service is refused', async () => {
    const a = await lab();
    expect(await a.executeCommand('ntpq -c associations 10.0.0.2')).toContain('Connection refused');
  });

  it('asks the server with a mode 6 request and reports the same refusal', async () => {
    const a = await lab();
    const out = await a.executeCommand('ntpq -c mrulist 10.0.0.2');
    expect(out).toContain('Connection refused');
    expect(out).not.toContain('unknown');
  });
});
