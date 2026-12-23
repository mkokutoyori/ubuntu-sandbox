/*
 * Reference: systemd v255 logind-dbus.c method_create_session / logind-session.c session_new (the session id is the kernel audit session id that pam_loginuid assigns, a decimal
 * counter that starts at 1 and grows by one per login; the scope is session-<id>.scope) and proc(5) /proc/<pid>/sessionid.
 * Before this change the id of a session was the PID of its shell (a number such as 43), so `loginctl list-sessions`, /run/systemd/sessions, the journal "New session N of user"
 * and /proc/<pid>/sessionid agreed with each other but not with a real machine, where the first two logins are sessions 1 and 2.
 *
 * Measured against the commit before (git stash of src/network): see the commit message for the count; the WITNESS passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

let pc: LinuxPC;
let srv: LinuxServer;

beforeEach(async () => {
  EquipmentRegistry.resetInstance();
  pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
  srv = new LinuxServer('linux-server', 'srv1', 0, 0);
  const sw = new CiscoSwitch('switch-cisco', 'sw', 8, 0, 0);
  [pc, srv, sw].forEach((d) => d.powerOn());
  new Cable('c1').connect(pc.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(srv.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  await pc.executeCommand('sudo ifconfig eth0 10.0.0.1');
  await srv.executeCommand('sudo ifconfig eth0 10.0.0.2');
});

const run = (command: string) => srv.executeCommand(command);
const ids = async () => (await run('loginctl list-sessions --no-legend')).split('\n').map((line) => line.trim().split(/\s+/)[0]).filter(Boolean).sort();

describe('session ids are audit ids', () => {
  it('WITNESS an ssh login adds a session', async () => {
    const before = (await ids()).length;
    await pc.executeCommand('ssh alice@10.0.0.2 sleep 60', 'alice\n');
    expect((await ids()).length).toBe(before + 1);
  });

  it('the console is session 1 and the first ssh login is session 2, the next is 3', async () => {
    await pc.executeCommand('ssh alice@10.0.0.2 sleep 60', 'alice\n');
    expect(await ids()).toEqual(['1', '2']);
    await pc.executeCommand('ssh bob@10.0.0.2 sleep 60', 'bob\n');
    expect(await ids()).toEqual(['1', '2', '3']);
  });

  it('the id of a closed session is not reused', async () => {
    await pc.executeCommand('ssh alice@10.0.0.2 sleep 60', 'alice\n');
    await run('loginctl terminate-session 2');
    await pc.executeCommand('ssh bob@10.0.0.2 sleep 60', 'bob\n');
    expect(await ids()).toEqual(['1', '3']);
  });

  it('/run/systemd/sessions, the scope and the journal use the same id', async () => {
    await pc.executeCommand('ssh alice@10.0.0.2 sleep 60', 'alice\n');
    expect(await run('cat /run/systemd/sessions/2')).toContain('SCOPE=session-2.scope');
    expect(await run('loginctl show-session 2 -P Scope')).toBe('session-2.scope');
    expect(await run('journalctl --no-pager -t systemd-logind | grep "New session"')).toContain('New session 2 of user alice.');
  });

  it('/proc/<pid>/sessionid of the shell is the session id', async () => {
    await pc.executeCommand('ssh alice@10.0.0.2 sleep 60', 'alice\n');
    const leader = await run('loginctl show-session 2 -P Leader');
    expect((await run(`cat /proc/${leader}/sessionid`)).trim()).toBe('2');
  });
});
