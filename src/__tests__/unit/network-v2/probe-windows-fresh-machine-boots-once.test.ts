/**
 * Probe: a Windows machine that has just been created has booted once, and every view of that boot tells the same story.
 *
 * Reference (rule 3, one machine, one boot): `systeminfo` (System Boot Time) and Win32_OperatingSystem.LastBootUpTime date the boot to the
 * machine's creation; Microsoft-Windows-Kernel-General 12 reads "The operating system started at system time {StartTime}." (manifest dump
 * nasbench/EVTX-ETW-Resources, Windows 11 24H2), so its StartTime is that boot. The W32Time registry seed already holds the rule for the
 * Type value (NT5DS for a domain member, NTP otherwise); a standalone server is no domain member.
 *
 * Measured on lab 00 of the Syslog book before the change: on SRV-FICHIERS, a workgroup Windows Server booted at 10:10:40 PM, Kernel-General
 * 12 and Kernel-Boot 20 were dated a week earlier, two 7036 three and four days earlier, Winlogon 7001 a day earlier and EventLog 6005 two
 * hours earlier; `w32tm /query /configuration` printed `Type: NT5DS (Local)` and the System log held a Time-Service 129 "unable to set a
 * domain peer" (the server's directory store, a field of the subclass, was still undefined while the base constructor seeded the registry,
 * and `undefined !== null` made every server a domain member); `wevtutil gli Security` printed a creationTime later than its lastWriteTime,
 * because the creation date of a log was the instant of the query.
 *
 * A member restored from a saved lab is a member: restoring the membership has the join's own effect (Type NT5DS), and the export
 * diffs the registry against a factory twin that holds the same membership, so an NTP type chosen on a member is still saved.
 *
 * Discrimination (git stash push -- src/network src/store): 5 of 10 cases fall on the base. Five pass either way: the WITNESS that a
 * workgroup PC is configured NTP, the WITNESS that lastWriteTime follows the newest event, and three NON-REGRESSION cases on the Boreal
 * lab (members imported as NT5DS, kept NT5DS through a save, an NTP member kept NTP through a save), which the base got right only
 * because every server was born NT5DS; each falls when the member adoption or the twin's membership is removed from the fix.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { readFileSync } from 'fs';

const shellOf = (machine: WindowsPC): ((line: string) => Promise<string>) => {
  machine.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(machine).subShell;
  return async (line) => (await shell.processLine(line)).output.join('\n').trim();
};

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/;

let server: WindowsServer;
let ps: (line: string) => Promise<string>;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  server = new WindowsServer('SRV', 0, 0);
  ps = shellOf(server);
});

const bootMs = (machine: WindowsPC): number => machine.getLifecycle().bootedAt()?.getTime() ?? Number.NaN;

describe('the time service of a machine that is in no domain', () => {
  it('WITNESS: a workgroup PC is configured to use a manual NTP peer', async () => {
    const pc = new WindowsPC('windows-pc', 'PC', 0, 0);
    expect(await shellOf(pc)('w32tm /query /configuration')).toMatch(/^Type: NTP \(Local\)$/m);
  });

  it('a workgroup server is configured to use a manual NTP peer, not the domain hierarchy', async () => {
    expect(await ps('w32tm /query /configuration')).toMatch(/^Type: NTP \(Local\)$/m);
  });

  it('a workgroup server reports its unreachable manual peer, not a missing domain peer', async () => {
    const ids = await ps('Get-WinEvent -FilterHashtable @{LogName="System"; ProviderName="Microsoft-Windows-Time-Service"} | ForEach-Object { $_.Id }');
    expect(ids.split('\n')).toContain('134');
    expect(ids.split('\n')).not.toContain('129');
  });
});

describe('the boot', () => {
  it('Kernel-General 12 announces the boot that systeminfo reports', async () => {
    const text = await ps('Get-WinEvent -FilterHashtable @{LogName="System"; ProviderName="Microsoft-Windows-Kernel-General"; Id=12} | ForEach-Object { $_.Message }');
    const stamp = /^The operating system started at system time (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{9}Z)\.$/.exec(text)?.[1];
    expect(stamp).toMatch(ISO);
    expect(Math.abs(Date.parse(stamp ?? '') - bootMs(server))).toBeLessThan(1000);
  });

  it('no entry of the System, Application or Security log is older than the boot', async () => {
    for (const log of ['System', 'Application', 'Security']) {
      const oldest = await ps(`Get-WinEvent -LogName ${log} -Oldest -MaxEvents 1 | ForEach-Object { $_.TimeCreated.ToUniversalTime().ToString("o") }`);
      expect(oldest).toMatch(ISO);
      expect(Date.parse(oldest), log).toBeGreaterThanOrEqual(bootMs(server) - 1000);
    }
  });
});

describe('wevtutil gli', () => {
  const field = (text: string, name: string): number => Date.parse(new RegExp(`^${name}: (\\S+)$`, 'm').exec(text)?.[1] ?? '');

  it('WITNESS: lastWriteTime follows the newest event', async () => {
    const boot = bootMs(server);
    server.advanceTime(60_000);
    await ps('eventcreate /T INFORMATION /ID 10 /L APPLICATION /SO Probe /D "written later"');
    const info = await ps('wevtutil gli Application');
    expect(field(info, 'lastWriteTime') - boot).toBeGreaterThanOrEqual(59_000);
  });

  it('a log is not created after its last write, and its creation date does not move', async () => {
    const before = await ps('wevtutil gli Security');
    server.advanceTime(60_000);
    const after = await ps('wevtutil gli Security');
    expect(field(before, 'creationTime')).toBeLessThanOrEqual(field(before, 'lastWriteTime'));
    expect(field(after, 'creationTime')).toBe(field(before, 'creationTime'));
  });
});

describe('a saved lab', () => {
  const typeOf = async (machines: Map<string, unknown>, name: string): Promise<string> => {
    const machine = machines.get(name) as WindowsPC;
    return /^Type: (\S+) \(Local\)$/m.exec(await shellOf(machine)('w32tm /query /configuration'))?.[1] ?? '';
  };
  const open = async (topology: TopologyExport): Promise<Map<string, unknown>> => {
    EquipmentRegistry.getInstance().clear();
    const result = await importTopology(JSON.parse(JSON.stringify(topology)) as TopologyExport);
    return new Map([...result.deviceInstances.values()].map((device) => [device.getName(), device]));
  };
  const save = async (machines: Map<string, unknown>): Promise<TopologyExport> => {
    const devices = new Map([...machines.values()].map((device) => [(device as WindowsPC).getId(), device as WindowsPC]));
    return exportTopology('boreal', devices, []);
  };
  const BOREAL = JSON.parse(readFileSync('labs/boreal-ad/topology.json', 'utf8')) as TopologyExport;

  it('NON-REGRESSION: the member server and the member PCs of a lab come back as domain members', async () => {
    const machines = await open(BOREAL);
    expect(await typeOf(machines, 'FS1')).toBe('NT5DS');
    expect(await typeOf(machines, 'WS1')).toBe('NT5DS');
  });

  it('NON-REGRESSION: a member server saved and reopened is still a domain member', async () => {
    const reopened = await open(await save(await open(BOREAL)));
    expect(await typeOf(reopened, 'FS1')).toBe('NT5DS');
  });

  it('NON-REGRESSION: a member told to use a manual peer keeps it through a save', async () => {
    const machines = await open(BOREAL);
    await shellOf(machines.get('WS1') as WindowsPC)('w32tm /config /manualpeerlist:10.30.10.10 /syncfromflags:manual /update');
    expect(await typeOf(machines, 'WS1')).toBe('NTP');
    expect(await typeOf(await open(await save(machines)), 'WS1')).toBe('NTP');
  });
});
