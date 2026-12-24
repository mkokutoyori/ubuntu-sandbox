/*
 * systemd-analyze security scores a unit as systemd 249 scores it.
 *
 * Authority: systemd v249.11 src/analyze/analyze-security.c (the assessor table with its weights and ranges, the badness formula, the
 * predicates and their thresholds) and src/shared/seccomp-util.c (the system call sets).
 *
 * Measured before the change: "Unknown verb security. Only 'calendar' and 'timespan' are simulated."
 *
 * 5 cases, 4 fall before the change. Passes either way: the WITNESS (systemd-analyze calendar).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let host: LinuxServer;
const run = (command: string): Promise<string> => host.executeCommand(command);

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  host = new LinuxServer('linux-server', 'SRV', 0, 0);
  host.powerOn();
});

const EXPOSURE = /Overall exposure level for (\S+): (\d+\.\d) (\S+)/;
const exposureOf = async (unit: string): Promise<number> => Number(EXPOSURE.exec(await run(`systemd-analyze security ${unit} --no-pager`))?.[2]);

async function unit(name: string, settings: readonly string[]): Promise<void> {
  await run(`printf '%s\\n' '[Service]' 'ExecStart=/bin/sleep infinity' ${settings.map((line) => `'${line}'`).join(' ')} > /etc/systemd/system/${name}.service; systemctl daemon-reload; systemctl start ${name}`);
}

describe('systemd-analyze security', () => {
  it('a unit that hardens nothing scores 9.6 UNSAFE', async () => {
    await unit('bare', []);
    expect(EXPOSURE.exec(await run('systemd-analyze security bare --no-pager'))?.slice(1)).toEqual(['bare.service', '9.6', 'UNSAFE']);
  });

  it('each protection lowers the exposure', async () => {
    await unit('step0', []);
    await unit('step1', ['NoNewPrivileges=yes']);
    await unit('step2', ['NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes', 'PrivateTmp=yes']);
    await unit('step3', ['NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes', 'PrivateTmp=yes', 'User=www-data', 'CapabilityBoundingSet=', 'SystemCallFilter=@system-service']);
    const scores = [await exposureOf('step0'), await exposureOf('step1'), await exposureOf('step2'), await exposureOf('step3')];
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(new Set(scores).size).toBe(4);
  });

  it('without a unit it lists the running services', async () => {
    const list = await run('systemd-analyze security --no-pager');
    expect(list.split('\n')[0]).toMatch(/^UNIT +EXPOSURE PREDICATE HAPPY/);
    expect(list).toMatch(/^ssh\.service +9\.6 UNSAFE/m);
  });

  it('an unknown unit and an unknown verb are refused', async () => {
    expect(await run('systemd-analyze security nope --no-pager')).toContain('Unit nope.service not found, cannot analyze.');
    expect(await run('systemd-analyze zorglub')).toContain('Unknown command verb zorglub.');
  });

  it('WITNESS: systemd-analyze still answers calendar', async () => {
    expect(await run("systemd-analyze calendar 'Mon *-*-* 02:00'")).toContain('Next elapse:');
  });
});
