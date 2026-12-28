/*
 * Probe: every Windows machine of the simulator has Send-SyslogMessage (Posh-SYSLOG 4.1.5) from its creation, a topology saved
 * before the module was shipped included, and the module does not weigh on a saved topology.
 *
 * Authority: the module itself (src/network/devices/windows/modules/Posh-SYSLOG/4.1.5), in the shared folder of $env:PSModulePath.
 * A real Windows does not ship it: the user asked for it to be preinstalled in the simulator.
 *
 * Discrimination on the parent commit 5ff06267a: 4 of 5 cases fall (the command was "not recognized"). The removed module passes
 * either way: it is the WITNESS that a topology keeps what the user deleted.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import { createDevice } from '@/network/devices/DeviceFactory';
import type { DeviceType } from '@/network/core/types';
import type { Equipment } from '@/network';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { poshSyslogLab, runPosh } from '@/__tests__/support/poshSyslog';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const MODULE = 'C:\\Program Files\\PowerShell\\Modules\\Posh-SYSLOG';

beforeEach(() => restoreProductionDefaults());

const ask = async (device: Equipment, line: string): Promise<string> =>
  runPosh(PowerShellSubShell.create(device as WindowsPC).subShell, line);

describe('Posh-SYSLOG is there from the start', () => {
  it.each(['windows-pc', 'windows-server'] as DeviceType[])('on a new %s, for an ordinary account too', async (type) => {
    const device = createDevice(type, 0, 0);
    expect(await ask(device, 'Get-Command Send-SyslogMessage')).toMatch(/^Function +Send-SyslogMessage +4\.1\.5 +Posh-SYSLOG$/m);
    expect(await ask(device, `(Get-ChildItem '${MODULE}' -Recurse -File).Count`)).toBe('17');
  });

  it('and it reaches a collector over the wire', async () => {
    const { collector, shell } = await poshSyslogLab();
    expect(await runPosh(shell, "Send-SyslogMessage -Server 10.0.0.50 -Message 'fresh machine' -Severity Informational -Facility user")).toBe('');
    expect(await collector.executeCommand('sudo grep -c "fresh machine" /var/log/syslog')).toBe('1');
  });
});

describe('a saved topology', () => {
  it('does not carry the module, and brings it back', async () => {
    const device = createDevice('windows-pc', 0, 0);
    const saved = exportTopology('p', new Map([[device.getId(), device]]), []);
    expect(JSON.stringify(saved)).not.toContain('Posh-SYSLOG');
    const [restored] = [...(await importTopology(saved)).deviceInstances.values()];
    expect(await ask(restored, 'Get-Command Send-SyslogMessage')).toMatch(/Posh-SYSLOG/);
  });

  it('WITNESS: remembers that the module was removed', async () => {
    const device = createDevice('windows-pc', 0, 0) as WindowsPC;
    device.setCurrentUser('Administrator');
    await ask(device, `New-Item -ItemType Directory '${MODULE}' -Force | Out-Null; Remove-Item '${MODULE}' -Recurse -Force`);
    const [restored] = [...(await importTopology(exportTopology('p', new Map([[device.getId(), device]]), []))).deviceInstances.values()];
    expect(await ask(restored, `Test-Path '${MODULE}'`)).toBe('False');
  });
});
