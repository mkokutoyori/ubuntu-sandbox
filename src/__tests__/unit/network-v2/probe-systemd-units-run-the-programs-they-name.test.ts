/*
 * A unit runs the programs it names, as systemd 249 runs them.
 *
 * Authority: systemd v249.11 (systemd-stable tag, read, not run): src/core/load-fragment.c `config_parse_exec()` (prefixes `-@:+!`, empty
 * value resets the list, `;` separates commands), src/core/execute.c `exec_child()` (order USER, NAMESPACE, EXEC, CHDIR; "Failed to locate
 * executable", "Failed at step %s spawning %s: %m"), src/shared/exit-status.c (203/EXEC, 217/USER, 3/NOTIMPLEMENTED), src/core/unit-printf.c
 * (%i, %n), src/shared/dropin.c (`foo.service.d/*.conf`).
 *
 * Measured before the change: ExecStart= was a label. A unit went active whatever its program was; ExecStartPre=/ExecStartPost=, the second
 * ExecStart= of a oneshot, User=, Environment=, a drop-in and a template `foo@.service` were ignored or not found.
 *
 * 8 cases, 7 fall before the change. Passes either way: the WITNESS (a long-running program stays `active (running)`).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let server: LinuxServer;

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

async function unit(name: string, body: string): Promise<void> {
  await server.executeCommand(`mkdir -p $(dirname /etc/systemd/system/${name}); cat > /etc/systemd/system/${name} <<'EOF'\n${body}\nEOF`);
  await server.executeCommand('systemctl daemon-reload');
}

const run = (command: string): Promise<string> => server.executeCommand(command);

describe('systemd 249 runs the programs a unit names', () => {
  it('ExecStartPre=, every ExecStart= of a oneshot and ExecStartPost= run in order', async () => {
    await unit('steps.service', "[Service]\nType=oneshot\nExecStartPre=/bin/sh -c 'echo pre >> /tmp/steps'\nExecStart=/bin/sh -c 'echo one >> /tmp/steps'\nExecStart=/bin/sh -c 'echo two >> /tmp/steps'\nExecStartPost=/bin/sh -c 'echo post >> /tmp/steps'");
    await run('systemctl start steps');
    expect((await run('cat /tmp/steps')).trim().split('\n')).toEqual(['pre', 'one', 'two', 'post']);
  });

  it('a program that is missing fails with 203/EXEC', async () => {
    await unit('ghost.service', '[Service]\nExecStart=/usr/local/bin/ghost');
    await run('systemctl start ghost');
    const status = await run('systemctl status ghost --no-pager');
    expect(status).toContain('status=203/EXEC');
    expect(status).toContain('Failed at step EXEC spawning /usr/local/bin/ghost: No such file or directory');
  });

  it('a User= that does not exist fails with 217/USER', async () => {
    await unit('nobodyhome.service', '[Service]\nUser=zorglub\nExecStart=/bin/sleep 100');
    await run('systemctl start nobodyhome');
    expect(await run('systemctl status nobodyhome --no-pager')).toContain('status=217/USER');
  });

  it('the program runs under User= with the Environment= of the unit', async () => {
    await unit('who.service', "[Service]\nType=oneshot\nUser=www-data\nEnvironment=COLOUR=blue\nExecStart=/bin/sh -c 'id -un; echo $COLOUR'");
    await run('systemctl start who');
    const journal = await run('journalctl -u who --no-pager -o cat');
    expect(journal).toContain('www-data\nblue');
  });

  it('a drop-in completes the unit, and an empty ExecStart= resets the list', async () => {
    await unit('drop.service', "[Service]\nType=oneshot\nExecStart=/bin/sh -c 'echo original'");
    await unit('drop.service.d/override.conf', "[Service]\nExecStart=\nExecStart=/bin/sh -c 'echo replaced'");
    await run('systemctl start drop');
    const journal = await run('journalctl -u drop --no-pager -o cat');
    expect(journal).toContain('replaced');
    expect(journal).not.toContain('original');
    expect(await run('systemctl status drop --no-pager')).toContain('Drop-In: /etc/systemd/system/drop.service.d');
  });

  it('a template unit is instantiated with %i', async () => {
    await unit('hello@.service', "[Unit]\nDescription=Hello %i\n[Service]\nType=oneshot\nRemainAfterExit=yes\nExecStart=/bin/sh -c 'echo greeting %i'");
    await run('systemctl start hello@camille');
    expect(await run('systemctl status hello@camille --no-pager')).toContain('hello@camille.service - Hello camille');
    expect(await run('journalctl -u hello@camille --no-pager -o cat')).toContain('greeting camille');
    expect((await run('systemctl is-active hello@camille')).trim()).toBe('active');
  });

  it('a oneshot whose program fails leaves the unit failed with its status', async () => {
    await unit('bad.service', "[Service]\nType=oneshot\nExecStart=/bin/sh -c 'exit 3'");
    expect(await run('systemctl start bad')).toContain('Job for bad.service failed because the control process exited with error code.');
    expect(await run('systemctl status bad --no-pager')).toContain('status=3/NOTIMPLEMENTED');
  });

  it('WITNESS: a long-running program keeps the unit active (running)', async () => {
    await unit('nap.service', '[Service]\nExecStart=/bin/sleep 1000');
    await run('systemctl start nap');
    expect(await run('systemctl status nap --no-pager')).toContain('active (running)');
  });
});
