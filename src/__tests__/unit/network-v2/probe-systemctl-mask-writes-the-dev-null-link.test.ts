/*
 * `systemctl mask` writes the link systemd reads, and a masked unit cannot be started.
 *
 * Measured on a linux-server while a reopened lab was made to boot from its restored disk: `systemctl mask cron` printed
 * `Created symlink /etc/systemd/system/cron.service → /dev/null.` but created nothing, the mask lived in memory only, so
 * `systemctl daemon-reload` or `reboot` gave back `enabled`; `systemctl start cron` started the masked unit; `unmask`
 * printed `Removed symlink ...`, the wording of older systemd; masking a unit whose file the administrator put in
 * /etc/systemd/system succeeded and hid the file.
 *
 * Authority: systemd 249.11 (the version the machine announces), src/shared/install.c (`unit_file_mask`, `create_symlink`,
 * `unit_file_changes_dump`: "Created symlink %s → %s.", "Removed %s.", "Failed to %s unit, file %s already exists."),
 * src/core/dbus-unit.c (`bus_unit_validate_load_state`: "Unit %s is masked.") and src/systemctl/systemctl-start-unit.c
 * ("Failed to %s %s: %s").
 *
 * Discriminated with git stash of src/network: 6 of the 7 cases fall. Passes either way: the WITNESS (mask is reported by
 * `is-enabled` right after the command, which proves the lab and the command are sound).
 *
 * The refused-mask case writes a unit with no [Install] section; it expected `is-enabled` to answer `disabled`, which
 * encoded a defect: install.c (unit_file_lookup_state) calls a unit file without installation rules `static`. It now
 * expects `static` (see probe-systemctl-list-unit-files-and-static-units).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function masked(): Promise<{ srv: LinuxServer; printed: string }> {
  const srv = new LinuxServer('linux-server', 'S1');
  const printed = await srv.executeCommand('sudo systemctl mask cron');
  return { srv, printed };
}

describe('systemctl mask', () => {
  it('WITNESS: is-enabled reports the mask right after the command', async () => {
    const { srv } = await masked();
    expect((await srv.executeCommand('systemctl is-enabled cron')).trim()).toBe('masked');
  });

  it('writes /etc/systemd/system/cron.service as a link to /dev/null', async () => {
    const { srv, printed } = await masked();
    expect([printed.trim(), (await srv.executeCommand('readlink /etc/systemd/system/cron.service')).trim()])
      .toEqual(['Created symlink /etc/systemd/system/cron.service → /dev/null.', '/dev/null']);
  });

  it('survives a daemon-reload', async () => {
    const { srv } = await masked();
    await srv.executeCommand('sudo systemctl daemon-reload');
    expect((await srv.executeCommand('systemctl is-enabled cron')).trim()).toBe('masked');
  });

  it('survives a reboot, and the unit does not start at boot', async () => {
    const { srv } = await masked();
    await srv.executeCommand('sudo reboot');
    expect([(await srv.executeCommand('systemctl is-enabled cron')).trim(), (await srv.executeCommand('systemctl is-active cron')).trim()])
      .toEqual(['masked', 'inactive']);
  });

  it('a masked unit refuses to start, and a restart leaves it running', async () => {
    const { srv } = await masked();
    const start = await srv.executeCommand('sudo systemctl start cron');
    const restart = await srv.executeCommand('sudo systemctl restart cron');
    expect([start.trim(), restart.trim(), (await srv.executeCommand('systemctl is-active cron')).trim()]).toEqual([
      'Failed to start cron.service: Unit cron.service is masked.',
      'Failed to restart cron.service: Unit cron.service is masked.',
      'active',
    ]);
  });

  it('unmask removes the link with the systemd 249 wording', async () => {
    const { srv } = await masked();
    const printed = await srv.executeCommand('sudo systemctl unmask cron');
    expect([printed.trim(), (await srv.executeCommand('systemctl is-enabled cron')).trim(), (await srv.executeCommand('ls /etc/systemd/system/cron.service')).trim()])
      .toEqual(['Removed /etc/systemd/system/cron.service.', 'enabled', "ls: cannot access '/etc/systemd/system/cron.service': No such file or directory"]);
  });

  it('refuses to mask a unit whose file the administrator put in /etc/systemd/system', async () => {
    const srv = new LinuxServer('linux-server', 'S1');
    await srv.executeCommand("printf '[Unit]\\nDescription=Hello\\n[Service]\\nExecStart=/bin/true\\n' | sudo tee /etc/systemd/system/hello.service");
    await srv.executeCommand('sudo systemctl daemon-reload');
    const printed = await srv.executeCommand('sudo systemctl mask hello');
    expect([printed.trim(), (await srv.executeCommand('systemctl is-enabled hello')).trim()])
      .toEqual(['Failed to mask unit, file /etc/systemd/system/hello.service already exists.', 'static']);
  });
});
