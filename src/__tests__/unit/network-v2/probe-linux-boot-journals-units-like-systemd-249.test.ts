/*
 * The boot of a reopened Linux machine journals its units the way systemd 249 does.
 *
 * Authority: systemd v249.11 (the version Ubuntu 22.04 ships).
 * - src/core/job.c `job_perform_on_unit()` / `job_emit_start_message()`: "Starting %s..." is written only when the job
 *   still runs after `unit_start()`; a unit that becomes active at once (a timer, a target, a service of Type=simple or
 *   Type=idle, active as soon as its process is forked) only writes "Started %s.".
 * - src/core/target.c: a target writes "Reached target %s." and "Stopped target %s.".
 * - debian/nginx.postinst + nginx's own `ngx_open_log_file`: nginx opens /var/log/nginx/access.log and error.log when it
 *   starts, so they exist as soon as the service runs, before any request.
 *
 * Measured before the fix (git stash of src/network, on a server that enabled nginx and a Type=simple unit, exported then
 * reopened through importTopology): the boot journal held a fixed list of "Started" lines seeded by populateBootMessages, not
 * the units the machine started, so `journalctl -u nginx` was empty, neither the simple unit nor the apt timer wrote a line;
 * no "Reached target" line was written; and /var/log/nginx was empty until a request arrived.
 *
 * 6 cases, 5 fall before the fix. Passes either way: the WITNESS (nginx and the simple unit run before the export, so the lab
 * is sound).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { buildConnection, type Connection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

beforeEach(() => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

const NGINX = 'A high performance web server and a reverse proxy server';
const SIMPLE_UNIT = [
  '[Unit]', 'Description=Lab Simple Worker', '', '[Service]', 'Type=simple', 'ExecStart=/usr/bin/sleep infinity', '',
  '[Install]', 'WantedBy=multi-user.target', '',
].join('\\n');

async function build() {
  const web = new LinuxServer('linux-server', 'SRV-WEB');
  const peer = new LinuxServer('linux-server', 'PEER');
  const connections = [buildConnection(web, 'eth0', peer, 'eth0', 'ethernet')].filter((c): c is Connection => c !== null);
  await web.executeCommand('sudo systemctl enable nginx');
  await web.executeCommand('sudo systemctl start nginx');
  await web.executeCommand(`printf '${SIMPLE_UNIT}' | sudo tee /etc/systemd/system/lab-worker.service`);
  await web.executeCommand('sudo systemctl daemon-reload');
  await web.executeCommand('sudo systemctl enable --now lab-worker');
  const devices = new Map<string, Equipment>([web, peer].map((d) => [d.getId(), d as Equipment]));
  return { web, devices, connections };
}

async function reopened(): Promise<LinuxServer> {
  const lab = await build();
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', lab.devices, lab.connections)));
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  const imported = await importTopology(saved);
  return [...imported.deviceInstances.values()].find((d) => d.getName() === 'SRV-WEB') as LinuxServer;
}

async function systemdLines(web: LinuxServer): Promise<string[]> {
  return (await web.executeCommand('journalctl -b -o cat --no-pager _PID=1')).split('\n').filter((line) => line !== '');
}

describe('the boot of a reopened Linux machine journals its units like systemd 249', () => {
  it('WITNESS: before the export, nginx and the Type=simple unit run', async () => {
    const { web } = await build();
    expect([await web.executeCommand('systemctl is-active nginx'), await web.executeCommand('systemctl is-active lab-worker')])
      .toEqual(['active', 'active']);
  });

  it('nginx, a forking service, writes "Starting ..." then "Started ." in its own journal', async () => {
    const web = await reopened();
    expect(await web.executeCommand('journalctl -b -u nginx -o cat --no-pager')).toBe(`Starting ${NGINX}...\nStarted ${NGINX}.`);
  });

  it('a Type=simple unit writes only "Started ."', async () => {
    const lines = await systemdLines(await reopened());
    expect(lines.filter((line) => line.includes('Lab Simple Worker'))).toEqual(['Started Lab Simple Worker.']);
  });

  it('a timer writes only "Started ."', async () => {
    const lines = await systemdLines(await reopened());
    expect(lines.filter((line) => line.includes('Daily apt download activities'))).toEqual(['Started Daily apt download activities.']);
  });

  it('the targets are reached in order, multi-user last', async () => {
    const lines = await systemdLines(await reopened());
    const reached = lines.filter((line) => line.startsWith('Reached target '));
    expect(reached).toEqual([
      'Reached target Local File Systems.', 'Reached target Path Units.', 'Reached target Socket Units.', 'Reached target Preparation for Network.', 'Reached target System Initialization.',
      'Reached target Basic System.', 'Reached target Network.', 'Reached target Host and Network Name Lookups.', 'Reached target Timer Units.', 'Reached target Multi-User System.',
    ]);
    expect(lines.at(-2)).toBe('Reached target Multi-User System.');
    expect(lines.at(-1)).toMatch(/^Startup finished in /);
  });

  it('nginx opens its log files when it starts, before any request', async () => {
    const web = await reopened();
    expect(await web.executeCommand('ls /var/log/nginx')).toMatch(/^access\.log\s+error\.log$/);
  });
});
