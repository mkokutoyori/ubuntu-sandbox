/*
 * busctl and the services it talks to, which did not exist (`command not found`, though dpkg listed the command). Ported from systemd v249:
 * src/busctl/busctl.c, src/libsystemd/sd-bus/{bus-introspect,bus-dump,bus-objects}.c, and the vtables (signatures, flags) of
 * src/core/dbus-*.c, src/login/logind-*dbus.c, src/hostname/hostnamed.c, src/timedate/timedated.c, src/locale/localed.c,
 * src/network/networkd-*-bus.c and src/resolve/resolved-bus.c.
 * Discriminated on the parent commit: 20 of the 21 cases fall (`command not found`). Passes either way: the WITNESS that the daemons and the units exist.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');
const SYSTEMD = 'org.freedesktop.systemd1 /org/freedesktop/systemd1 org.freedesktop.systemd1.Manager';
const HOSTNAME = 'org.freedesktop.hostname1 /org/freedesktop/hostname1 org.freedesktop.hostname1';

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: the daemons the bus shows are running, and their own tools answer', async () => {
  expect(await run('systemctl is-active systemd-logind systemd-networkd systemd-resolved dbus')).toBe('active\nactive\nactive\nactive');
  expect(await run('hostnamectl --static')).toBe('SRV');
});

describe('busctl list and status', () => {
  it('shows the names, their processes and their units, sorted by name', async () => {
    const pid = await run('systemctl show -p MainPID --value systemd-logind');
    const lines = (await run('busctl')).split('\n').map((line) => line.trim().split(/ +/));
    expect(lines[0]).toEqual(['NAME', 'PID', 'PROCESS', 'USER', 'CONNECTION', 'UNIT', 'SESSION', 'DESCRIPTION']);
    expect(lines.find(([name]) => name === 'org.freedesktop.login1')).toEqual(['org.freedesktop.login1', pid, 'systemd-logind', 'root', expect.stringMatching(/^:1\.\d+$/), 'systemd-logind.service', '-', '-']);
    expect(lines.find(([name]) => name === 'org.freedesktop.timedate1')).toEqual(['org.freedesktop.timedate1', '-', '-', '-', '(activatable)', '-', '-', '-']);
    const names = lines.slice(1).map(([name]) => name);
    expect(names).toEqual([...names].sort());
  });

  it('gives the credentials of a name', async () => {
    const status = await run('busctl status org.freedesktop.systemd1');
    expect(status).toMatch(/^PID=1\nPPID=n\/a\nTTY=n\/a\nUID=0\nEUID=0\n/);
    expect(status).toMatch(/^EffectiveCapabilities=cap_chown cap_dac_override cap_dac_read_search \n {8}cap_fowner /m);
  });
});

describe('busctl tree and introspect', () => {
  it('draws the objects of a service', async () => {
    expect(await run('busctl tree org.freedesktop.hostname1')).toBe('└─/org\n  └─/org/freedesktop\n    └─/org/freedesktop/hostname1');
    expect(await run('busctl --list tree org.freedesktop.systemd1 | grep -c "/unit/ssh_2eservice$"')).toBe('1');
  });

  it('lists the members with the signatures and flags of the vtables, and the current values', async () => {
    const lines = (await run('busctl introspect org.freedesktop.timedate1 /org/freedesktop/timedate1 org.freedesktop.timedate1')).split('\n').map((line) => line.split(/ +/));
    expect(lines).toContainEqual(['NAME', 'TYPE', 'SIGNATURE', 'RESULT/VALUE', 'FLAGS']);
    expect(lines).toContainEqual(['.SetTimezone', 'method', 'sb', '-', '-']);
    expect(lines).toContainEqual(['.ListTimezones', 'method', '-', 'as', '-']);
    expect(lines).toContainEqual(['.Timezone', 'property', 's', '"Etc/UTC"', 'emits-change']);
  });
});

describe('busctl call and the properties', () => {
  it('reads the units systemctl shows', async () => {
    expect(await run('busctl get-property org.freedesktop.systemd1 /org/freedesktop/systemd1/unit/cron_2eservice org.freedesktop.systemd1.Unit ActiveState Id')).toBe('s "active"\ns "cron.service"');
    const pid = await run('systemctl show -p MainPID --value cron');
    expect(await run('busctl get-property org.freedesktop.systemd1 /org/freedesktop/systemd1/unit/cron_2eservice org.freedesktop.systemd1.Service MainPID')).toBe(`u ${pid}`);
    expect(await run(`busctl call ${SYSTEMD} GetUnitByPID u ${pid}`)).toBe('o "/org/freedesktop/systemd1/unit/cron_2eservice"');
  });

  it('stops and starts a unit', async () => {
    expect(await run(`busctl call ${SYSTEMD} StopUnit ss cron.service replace`)).toMatch(/^o "\/org\/freedesktop\/systemd1\/job\/\d+"$/);
    expect(await run('systemctl is-active cron')).toBe('inactive');
    await run(`busctl -q call ${SYSTEMD} StartUnit ss cron.service replace`);
    expect(await run('systemctl is-active cron')).toBe('active');
  });

  it('changes what the other tools show', async () => {
    await run('busctl call org.freedesktop.timedate1 /org/freedesktop/timedate1 org.freedesktop.timedate1 SetTimezone sb Europe/Paris false');
    expect(await run('timedatectl show -p Timezone --value')).toBe('Europe/Paris');
    await run(`busctl call ${HOSTNAME} SetPrettyHostname sb 'Mon serveur' false`);
    expect(await run('hostnamectl --pretty')).toBe('Mon serveur');
  });

  it('prints JSON and the long form', async () => {
    expect(await run(`busctl --json=short get-property ${HOSTNAME} StaticHostname`)).toBe('{"type":"s","data":"SRV"}');
    expect(await run(`busctl --json=short call ${SYSTEMD} GetDefaultTarget`)).toMatch(/^\{"type":"s","data":\["[\w-]+\.target"\]\}$/);
    expect(await run(`busctl --verbose call ${SYSTEMD} GetUnit s ssh.service`)).toBe('MESSAGE "o" {\n        OBJECT_PATH "/org/freedesktop/systemd1/unit/ssh_2eservice";\n};\n');
  });

  it('asks polkit for an unprivileged caller', async () => {
    await run('useradd -m carol');
    expect(await run(`su carol -c 'busctl --allow-interactive-authorization=no call ${HOSTNAME} SetStaticHostname sb x false'`)).toBe('Call failed: Interactive authentication required.');
    expect(await run('hostnamectl --static')).toBe('SRV');
  });
});

describe('what is refused', () => {
  it.each([
    ['busctl call org.zut /a org.b.c D', 'Call failed: The name org.zut was not provided by any .service files'],
    [`busctl call ${SYSTEMD} Zut`, 'Call failed: Unknown method Zut or interface org.freedesktop.systemd1.Manager.'],
    ['busctl call org.freedesktop.systemd1 /zut org.freedesktop.systemd1.Manager GetUnit', "Call failed: Unknown object '/zut'."],
    [`busctl call ${SYSTEMD} GetUnit`, "Call failed: Invalid arguments '' to call org.freedesktop.systemd1.Manager.GetUnit(), expecting 's'."],
    [`busctl call ${SYSTEMD} GetUnit s zut.service`, 'Call failed: Unit zut.service not loaded.'],
    [`busctl call ${SYSTEMD} GetUnit s`, 'Too few parameters for signature.'],
    [`busctl call -- ${SYSTEMD} GetUnitByPID u -4`, "Failed to parse '-4' as unsigned 32bit integer: Numerical result out of range"],
    [`busctl get-property ${HOSTNAME} Zut`, 'Failed to get property Zut on interface org.freedesktop.hostname1: Unknown interface org.freedesktop.hostname1 or property Zut.'],
    [`busctl set-property ${HOSTNAME} Hostname s x`, "Failed to set property Hostname on interface org.freedesktop.hostname1: Property 'Hostname' is not writable."],
    ['busctl zut', 'Unknown command verb zut.'],
  ])('%s', async (command, answer) => {
    expect(await run(`${command}; echo $?`)).toBe(`${answer}\n1`);
  });

  it('monitor, which has nothing to observe', async () => {
    expect(await run('busctl monitor')).toBe('Call to org.freedesktop.DBus.Monitoring.BecomeMonitor failed: Operation not supported');
  });
});
