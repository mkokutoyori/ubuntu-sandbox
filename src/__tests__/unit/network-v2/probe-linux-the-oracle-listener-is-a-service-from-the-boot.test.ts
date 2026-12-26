/**
 * The Oracle listener of a Linux server is a systemd service from the boot on, not only after the first Oracle command.
 *
 * Before: port 1521 listened at boot with no owner, `ps` showed no tnslsnr, `systemctl is-active oracle-listener-ORCL`
 * answered `inactive` and `systemctl stop oracle-listener-ORCL` said the unit did not exist; a listener stopped by the
 * administrator came back by itself at the first Oracle command.
 *
 * The unit is pulled by oracle-ohasd (`WantedBy=`) and stops with it (`PartOf=`), systemd.unit(5): `systemctl disable
 * --now oracle-ohasd` still leaves a machine without any listener, also after a reboot.
 *
 * Discrimination (sources of 08f1774ad): 5 of the 6 cases fall. Passes either way: the WITNESS.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';

const UNIT = 'oracle-listener-ORCL';
const SOCKETS = 'sudo ss -ltnp';

function lab() {
  const server = new LinuxServer('linux-server', 'DB', 0, 0);
  const client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  new Cable('c').connect(server.getPorts()[0], client.getPorts()[0]);
  const run = async (line: string): Promise<string> => (await server.executeCommand(line)).trim();
  const knock = (): Promise<string> => client.executeCommand('nc -zv 10.0.0.1 1521');
  return { run, knock };
}

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

describe('the Oracle listener from the boot on', () => {
  it('is an active unit whose process owns port 1521', async () => {
    const { run } = lab();
    expect(await run(`systemctl is-active ${UNIT}`)).toBe('active');
    const pid = await run(`systemctl show -p MainPID --value ${UNIT}`);
    expect(await run(`ps -o args= -p ${pid}`)).toContain('tnslsnr LISTENER');
    expect(await run(SOCKETS)).toMatch(new RegExp(`0\\.0\\.0\\.0:1521 .*"tnslsnr",pid=${pid},`));
  });

  it('closes the port when it is stopped, and a later Oracle command does not bring it back', async () => {
    const { run, knock } = lab();
    await run(`sudo systemctl stop ${UNIT}`);
    expect(await knock()).toMatch(/refused/);
    expect(await run('lsnrctl status')).toContain('TNS-12541');
    expect(await run(`systemctl is-active ${UNIT}`)).toBe('inactive');
    expect(await run(SOCKETS)).not.toContain(':1521');
    await run(`sudo systemctl start ${UNIT}`);
    expect(await knock()).toMatch(/succeeded|open/);
    expect(await run('lsnrctl status')).toContain('Start Date');
  });

  it('stops with oracle-ohasd and starts again with it', async () => {
    const { run, knock } = lab();
    await run('sudo systemctl stop oracle-ohasd');
    expect(await run(`systemctl is-active ${UNIT}`)).toBe('inactive');
    expect(await knock()).toMatch(/refused/);
    await run('sudo systemctl start oracle-ohasd');
    expect(await run(`systemctl is-active ${UNIT}`)).toBe('active');
    expect(await knock()).toMatch(/succeeded|open/);
  });

  it('comes back after a reboot, unless oracle-ohasd is disabled', async () => {
    const { run } = lab();
    await run('sudo reboot');
    expect(await run(`systemctl is-active ${UNIT}`)).toBe('active');
    expect(await run(SOCKETS)).toContain(':1521');
    await run('sudo systemctl disable --now oracle-ohasd');
    await run('sudo reboot');
    expect(await run(`systemctl is-active ${UNIT}`)).toBe('inactive');
    expect(await run(SOCKETS)).not.toContain(':1521');
  });

  it('keeps one listener process once the database is used', async () => {
    const { run } = lab();
    expect(await run('pgrep -c tnslsnr')).toBe('1');
    await run('lsnrctl status');
    expect(await run('pgrep -c tnslsnr')).toBe('1');
  });

  it('WITNESS: the port answers from another machine', async () => {
    const { knock } = lab();
    expect(await knock()).toMatch(/succeeded|open/);
  });
});
