/*
 * `systemctl reload ssh` makes sshd re-execute itself: it writes "Received SIGHUP; restarting." and then, being a new
 * sshd, "Server listening on ..." for each listen address again.
 *
 * Authority: openssh-portable V_8_9_P1 sshd.c `sighup_restart()`: logit("Received SIGHUP; restarting."), then
 * `close_listen_socks()` and `execv(saved_argv[0], saved_argv)`; the new image runs `server_listen()`, whose
 * `listen_on_addrs()` writes "Server listening on %s port %s." for 0.0.0.0 and ::. The children that hold the
 * established sessions are not touched.
 *
 * Measured before the fix (git stash of src/network): after the reload, auth.log ended on "Received SIGHUP; restarting."
 * and no "Server listening" line followed (the listen sockets were kept as they were).
 *
 * 4 cases, 1 falls before the fix. Pass either way: the WITNESS (the boot writes both "Server listening" lines once), the
 * listening table after the reload (one listener per address, as before) and a login after the reload (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters(); MACAddress.resetCounter(); resetDeviceCounters(); Logger.reset(); EquipmentRegistry.resetInstance();
});

async function pair(): Promise<{ pc: LinuxPC; srv: LinuxServer }> {
  const pc = new LinuxPC('linux-pc', 'pc');
  const srv = new LinuxServer('linux-server', 'srv');
  new Cable('c').connect(pc.getPort('eth0')!, srv.getPort('eth0')!);
  pc.configureInterface('eth0', new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  srv.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  return { pc, srv };
}

async function authLog(srv: LinuxServer): Promise<string> {
  return srv.executeCommand('sudo cat /var/log/auth.log');
}

describe('sshd re-executes on SIGHUP (OpenSSH 8.9p1)', () => {
  it('WITNESS: the boot writes each "Server listening" line once', async () => {
    const { srv } = await pair();
    const log = await authLog(srv);
    expect([log.match(/Server listening on 0\.0\.0\.0 port 22\./g)?.length, log.match(/Server listening on :: port 22\./g)?.length])
      .toEqual([1, 1]);
  });

  it('a reload writes "Received SIGHUP; restarting." then both "Server listening" lines again', async () => {
    const { srv } = await pair();
    await srv.executeCommand('sudo systemctl reload ssh');
    const log = await authLog(srv);
    const afterHup = log.slice(log.indexOf('Received SIGHUP; restarting.'));
    expect(afterHup).toMatch(/^Received SIGHUP; restarting\.\n.*sshd\[\d+\]: Server listening on 0\.0\.0\.0 port 22\.\n.*sshd\[\d+\]: Server listening on :: port 22\.\n/);
  });

  it('after the reload, each address has exactly one listener on 22', async () => {
    const { srv } = await pair();
    await srv.executeCommand('sudo systemctl reload ssh');
    const lines = (await srv.executeCommand('ss -Hltn')).split('\n').filter((line) => /:22\s/.test(line));
    expect(lines.length).toBe(2);
  });

  it('a login after the reload succeeds', async () => {
    const { pc, srv } = await pair();
    await srv.executeCommand('sudo useradd -m alice');
    await srv.executeCommand("echo 'alice:Secret123' | sudo chpasswd");
    await srv.executeCommand('sudo systemctl reload ssh');
    const out = await pc.executeCommand('sshpass -p Secret123 ssh -o StrictHostKeyChecking=no alice@10.0.0.2 whoami');
    expect(out.trim().split('\n').pop()).toBe('alice');
  });
});
