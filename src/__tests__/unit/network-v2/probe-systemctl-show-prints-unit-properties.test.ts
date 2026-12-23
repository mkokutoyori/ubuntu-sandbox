/**
 * `systemctl show`, `set-property` and `status` read one description of the
 * unit, as systemd 249 (v249: src/core/dbus-unit.c, dbus-service.c,
 * dbus-timer.c, dbus-manager.c, dbus-cgroup.c, src/systemctl/systemctl-show.c,
 * systemctl-set-property.c, src/shared/bus-unit-util.c, bus-print-properties.c,
 * cgroup-show.c).
 *
 * Measured before: `show` printed a dozen invented keys, `set-property` kept a
 * string in memory that no file held, `status` invented the memory and the CPU
 * time from the pid, `systemctl status` without a unit named the machine
 * `localhost`, `systemctl` alone printed a help text that does not exist, a new
 * unit file needed daemon-reload, and daemon-reload cut a running service from
 * its process. 27 of the 28 cases fall on the parent commit; the witness passes
 * on both, since it only proves the lab's services run.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { stripAnsi } from '@/terminal/core/OutputFormatter';

let srv: LinuxServer;
const run = async (command: string): Promise<string> => stripAnsi(await srv.executeCommand(command)).replace(/\n$/, '');
const unit = async (name: string, text: string): Promise<void> => {
  await run(`cat > /etc/systemd/system/${name} <<'EOF'\n${text}\nEOF`);
};

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  srv = new LinuxServer('linux-server', 'SRV');
  srv.powerOn();
});

it('witness: the services of the lab run', async () => {
  expect(await run('systemctl is-active ssh cron')).toBe('active\nactive');
});

describe('show', () => {
  it('prints the selected properties in the order of the bus interfaces, one block per unit', async () => {
    expect(await run('systemctl show -p ActiveState,MainPID ssh cron')).toMatch(/^MainPID=\d+\nActiveState=active\n\nMainPID=\d+\nActiveState=active$/);
  });

  it('-P prints the values alone and an unknown property prints nothing', async () => {
    expect(await run('systemctl show -P SubState ssh')).toBe('running');
    expect(await run('systemctl show -p NoSuchThing ssh')).toBe('');
  });

  it('prints ExecStart= as a structure with the state of the process', async () => {
    const pid = await run('systemctl show -P MainPID cron');
    expect(await run('systemctl show -p ExecStart cron')).toMatch(
      new RegExp(`^ExecStart=\\{ path=/usr/sbin/cron ; argv\\[\\]=/usr/sbin/cron -f -P \\$EXTRA_OPTS ; ignore_errors=no ; start_time=\\[.*\\] ; stop_time=\\[n/a\\] ; pid=${pid} ; code=\\(null\\) ; status=0/0 \\}$`));
  });

  it('answers for a unit that does not exist with the values of its stub', async () => {
    expect(await run('systemctl show nope -p LoadState,LoadError,MainPID; echo $?')).toBe(
      'MainPID=0\nLoadState=not-found\nLoadError=org.freedesktop.systemd1.NoSuchUnit "Unit nope.service not found."\n0');
  });

  it('counts the implicit dependencies of a service', async () => {
    expect(await run('systemctl show -p Requires,Conflicts cron')).toBe('Requires=system.slice sysinit.target\nConflicts=shutdown.target');
  });

  it('shows the manager when no unit is named', async () => {
    const shown = await run('systemctl show -p Version,SystemState,DefaultTimeoutStartUSec');
    expect(shown).toBe('Version=249.11-0ubuntu3\nSystemState=running\nDefaultTimeoutStartUSec=1min 30s');
  });

  it('refuses a timestamp style it does not know', async () => {
    expect(await run('systemctl show --timestamp=zz ssh; echo $?')).toBe('Invalid value: zz.\n1');
  });

  it('gives a monotonic timer its elapse time, and 0 to the base that has not happened', async () => {
    expect(await run('systemctl show -p TimersMonotonic systemd-tmpfiles-clean.timer')).toBe(
      'TimersMonotonic={ OnUnitActiveUSec=1d ; next_elapse=0 }\nTimersMonotonic={ OnBootUSec=15min ; next_elapse=15min }');
  });
});

describe('set-property', () => {
  it('writes the drop-in systemd writes, which cat, show and status read back', async () => {
    expect(await run('systemctl set-property cron MemoryMax=200M CPUQuota=50%')).toBe('');
    expect(await run('cat /etc/systemd/system.control/cron.service.d/50-MemoryMax.conf')).toBe([
      '# This is a drop-in unit file extension, created via "systemctl set-property"', '# or an equivalent operation. Do not edit.', '[Service]', 'MemoryMax=209715200',
    ].join('\n'));
    expect(await run('systemctl show -p MemoryMax,CPUQuotaPerSecUSec cron')).toBe('CPUQuotaPerSecUSec=500ms\nMemoryMax=209715200');
    const status = await run('systemctl status cron');
    expect(status).toContain('    Drop-In: /etc/systemd/system.control/cron.service.d\n             └─50-CPUQuota.conf, 50-MemoryMax.conf');
    expect(status).toMatch(/ {5}Memory: [\d.]+M \(max: 200\.0M available: [\d.]+M\)/);
    expect(await run('systemctl cat cron')).toContain('# /etc/systemd/system.control/cron.service.d/50-CPUQuota.conf');
  });

  it('--runtime writes under /run', async () => {
    await run('systemctl set-property --runtime cron CPUWeight=200');
    expect(await run('systemctl show -P DropInPaths cron')).toBe('/run/systemd/system.control/cron.service.d/50-CPUWeight.conf');
  });

  it.each([
    ['cron MemoryMax=abc', 'Failed to parse MemoryMax=abc: Invalid argument'],
    ['cron CPUWeight=20000', 'Failed to parse CPUWeight=20000: Numerical result out of range'],
    ['cron Foo=1', 'Unknown assignment: Foo=1'],
    ['cron MemoryMax', 'Not an assignment: MemoryMax'],
    ['cron MemoryMax=0', 'Failed to set unit properties on cron.service: Value specified in MemoryMax is out of range'],
    ['cron Restart=always', 'Failed to set unit properties on cron.service: Cannot set property Restart, or unknown property.'],
    ['nope MemoryMax=1G', 'Failed to set unit properties on nope.service: Unit nope.service not found.'],
    ['multi-user.target MemoryMax=1G', 'Not supported unit type'],
  ])('refuses %s', async (assignment, message) => {
    expect(await run(`systemctl set-property ${assignment}; echo $?`)).toBe(`${message}\n1`);
    expect(await run('ls /etc/systemd/system.control 2>&1')).toContain('No such file or directory');
  });

  it('applies nothing when one assignment of the command is refused', async () => {
    await run('systemctl set-property cron CPUWeight=200 MemoryMax=0');
    expect(await run('systemctl show -P CPUWeight cron')).toBe('[not set]');
  });
});

describe('status', () => {
  it('adds up the memory of the processes of the control group', async () => {
    const rss = Number(await run('ps -o rss= -p $(systemctl show -P MainPID cron)'));
    expect(await run('systemctl show -P MemoryCurrent cron')).toBe(String(rss * 1024));
    expect(await run('systemctl status cron')).toContain(`     Memory: ${(Math.floor(rss * 10 / 1024) / 10).toFixed(1)}M\n`);
  });

  it('places a unit in the slice it declares, and /proc agrees', async () => {
    await unit('t.service', '[Service]\nExecStart=/bin/sleep 300\nSlice=lab-web.slice');
    await run('systemctl start t');
    expect(await run('systemctl show -P ControlGroup t')).toBe('/lab.slice/lab-web.slice/t.service');
    expect(await run('cat /proc/$(systemctl show -P MainPID t)/cgroup')).toBe('0::/lab.slice/lab-web.slice/t.service');
    expect(await run('systemctl status t')).toContain('     CGroup: /lab.slice/lab-web.slice/t.service\n');
  });

  it('without a unit describes the machine and its control groups', async () => {
    const lines = (await run('systemctl status')).split('\n');
    expect(lines.slice(0, 4)).toEqual(['● SRV', '    State: running', '     Jobs: 0 queued', '   Failed: 0 units']);
    expect(lines.slice(5, 9)).toEqual(['   CGroup: /', '           ├─init.scope ', '           │ └─1 /sbin/init', '           └─system.slice ']);
    expect(lines.join('\n')).not.toContain('kthreadd');
  });

  it('systemctl alone lists the units', async () => {
    expect(await run('systemctl')).toBe(await run('systemctl list-units'));
  });
});

describe('unit files that change', () => {
  it('a new unit file is loaded without daemon-reload', async () => {
    await unit('t.service', '[Service]\nExecStart=/bin/sleep 300');
    expect(await run('systemctl start t; systemctl is-active t')).toBe('active');
  });

  it('a loaded unit keeps its settings and warns until daemon-reload', async () => {
    const warning = "Warning: The unit file, source configuration file or drop-ins of cron.service changed on disk. Run 'systemctl daemon-reload' to reload units.";
    await run('echo "# note" >> /lib/systemd/system/cron.service');
    expect(await run('systemctl show -P NeedDaemonReload cron')).toBe('yes');
    expect(await run('systemctl restart cron')).toBe(warning);
    await run('systemctl daemon-reload');
    expect(await run('systemctl restart cron')).toBe('');
  });

  it('daemon-reload leaves a running service tied to its process', async () => {
    await unit('t.service', '[Service]\nExecStart=/bin/sleep 300');
    await run('systemctl start t; systemctl daemon-reload; kill -9 $(systemctl show -P MainPID t)');
    expect(await run('systemctl show -p ActiveState,Result t')).toBe('Result=signal\nActiveState=failed');
  });
});

describe('MemoryMax= on a unit that runs its ExecStart=', () => {
  it('the kernel kills it, Restart= retries it, and the start limit keeps the result', async () => {
    await unit('t.service', '[Service]\nExecStart=/bin/sleep 300\nMemoryMax=1M\nRestart=on-failure');
    await run('systemctl start t; sleep 5');
    expect(await run('systemctl show -p Result,NRestarts,ActiveState t')).toBe('Result=oom-kill\nNRestarts=5\nActiveState=failed');
    expect(await run('journalctl -u t -n 4 -o cat')).toBe([
      'Stopped t.service.', 't.service: Start request repeated too quickly.', "t.service: Failed with result 'oom-kill'.", 'Failed to start t.service.',
    ].join('\n'));
    expect(await run('journalctl -k -n 1 -o cat')).toMatch(/^Memory cgroup out of memory: Killed process \d+ \(sleep\) total-vm:/);
  });
});
