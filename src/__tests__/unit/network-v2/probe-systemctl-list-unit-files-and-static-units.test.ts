/*
 * `systemctl list-unit-files` was answered by the `list-units` renderer (LOAD/ACTIVE/SUB columns, "N loaded units listed",
 * and "0 loaded units listed" as soon as `--state=enabled` was given, since no runtime state is called "enabled"). It is now
 * a port of systemd v249 (the version jammy ships) src/systemctl/systemctl-list-unit-files.c: the UNIT FILE / STATE /
 * VENDOR PRESET table of format-table.c (one space between columns, the last one not padded), sorted by suffix then name
 * with strcasecmp, "-" where show_preset_for_state hides the preset, "N unit files listed.", exit 1 when nothing matches.
 * A unit file without installation rules (no WantedBy=, RequiredBy=, Alias=, Also=) is `static` (src/shared/install.c,
 * unit_file_lookup_state), where the simulator called it `disabled`; `systemctl enable` on it creates nothing and prints the
 * notice of src/systemctl/systemctl-enable.c, and `disable` leaves it static.
 *
 * Measured with `git stash push -u -- src/network`: 7 of 8 cases fall before the fix. Passing either way: "an enabled
 * service keeps its state and its vendor preset" is a WITNESS (ssh is enabled with or without the change).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('systemctl list-unit-files and static units', () => {
  it('lists unit files in the table of systemd 249, filtered by type and state', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    const out = await server.executeCommand('systemctl list-unit-files --type=service --state=enabled');
    expect(out).toMatch(/^UNIT FILE +STATE +VENDOR PRESET$/m);
    expect(out).toMatch(/^ssh\.service +enabled +enabled$/m);
    expect(out).toMatch(/^\d+ unit files listed\.$/m);
    expect(out).not.toMatch(/disabled|LOAD|loaded units listed/);
  });

  it('sorts case-insensitively by suffix, then by name', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    const ids = (await server.executeCommand('systemctl list-unit-files --no-legend')).split('\n').map((line) => line.split(' ')[0]);
    expect(ids.indexOf('ufw.service')).toBeGreaterThan(-1);
    expect(ids.indexOf('ufw.service')).toBeLessThan(ids.indexOf('apt-daily.timer'));
    expect(ids.indexOf('networking.service')).toBeLessThan(ids.indexOf('NetworkManager.service'));
    expect(ids.indexOf('NetworkManager.service')).toBeLessThan(ids.indexOf('nginx.service'));
  });

  it('says how many it listed even when nothing matches, and fails', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    expect(await server.executeCommand('systemctl list-unit-files nope.service; echo "exit=$?"')).toBe('UNIT FILE STATE VENDOR PRESET\n\n0 unit files listed.\nexit=1');
  });

  it('a unit file with no [Install] section is static, without a vendor preset', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    expect(await server.executeCommand('systemctl is-enabled apt-daily.service')).toBe('static');
    expect(await server.executeCommand('systemctl list-unit-files apt-daily.service')).toMatch(/^apt-daily\.service static -$/m);
  });

  it('systemctl status shows no vendor preset for a static unit', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    expect(await server.executeCommand('systemctl status apt-daily.service')).toMatch(/^ +Loaded: loaded \(\/lib\/systemd\/system\/apt-daily\.service; static\)$/m);
  });

  it('enable on a static unit creates nothing and prints the notice of systemd 249', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    const out = await server.executeCommand('systemctl enable apt-daily.service; echo "exit=$?"');
    expect(out).toMatch(/^The unit files have no installation config \(WantedBy=, RequiredBy=, Also=,$/m);
    expect(out).toMatch(/^\u2022 A unit may be started when needed via activation \(socket, path, timer,$/m);
    expect(out).toMatch(/^exit=0$/m);
    expect(out).not.toMatch(/Created symlink/);
    expect(await server.executeCommand('systemctl is-enabled apt-daily.service')).toBe('static');
  });

  it('disable on a static unit leaves it static, and -q silences the notice', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    await server.executeCommand('systemctl disable apt-daily.service');
    expect(await server.executeCommand('systemctl is-enabled apt-daily.service')).toBe('static');
    expect(await server.executeCommand('systemctl -q enable apt-daily.service')).toBe('');
    expect(await server.executeCommand('ls /etc/systemd/system/multi-user.target.wants/apt-daily.service 2>&1')).toMatch(/No such file or directory/);
  });

  it('an enabled service keeps its state and its vendor preset', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    expect(await server.executeCommand('systemctl is-enabled ssh')).toBe('enabled');
    expect(await server.executeCommand('systemctl status ssh')).toMatch(/Loaded: loaded \(\/lib\/systemd\/system\/ssh\.service; enabled; vendor preset: enabled\)/);
  });
});
