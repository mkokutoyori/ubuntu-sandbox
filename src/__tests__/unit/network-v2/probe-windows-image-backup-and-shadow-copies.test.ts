/*
 * wbadmin (Windows Server Backup), vssadmin and the smbclient that fetches the image. Measured on 9fd167692: `wbadmin` and `vssadmin` were not
 * recognized, `Install-WindowsFeature Windows-Server-Backup` found no feature, `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy1` was dialled as a
 * network server, smbclient had neither -A nor recurse/prompt/mget/lcd (samba 4.15.13, source3/client/client.c and
 * auth/credentials/credentials.c), PowerShell cut `-backupTarget:D:` in two arguments,
 * and a topology export lost every file of D:. The first ten cases fall there.
 * Measured on e2b497b63, where only the three later cases fall: the Groups of a match held no object, a destination typed after -LiteralPath was
 * ignored, and the record numbers of an event log started again after a reopening (that last one is structural there: no recordNumbering).
 * Texts: windows-commands (official_docs) for the syntax, captured sessions for the output.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '../../support/productionDefaults';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters();
  resetDeviceCounters();
  EquipmentRegistry.resetInstance();
});

const versionOf = (text: string): string => [...text.matchAll(/Version identifier: (\S+)/g)].at(-1)![1];

async function preparedServer(): Promise<{ server: WindowsServer; cmd: (line: string) => Promise<string> }> {
  const server = new WindowsServer('SRV');
  const cmd = async (line: string): Promise<string> => String(await server.executeCmdCommand(line));
  server.getRoleManager().install('Windows-Server-Backup');
  await cmd('mkdir C:\\Compta');
  await cmd('echo 1;Dupain;1250> C:\\Compta\\clients.csv');
  await cmd('icacls C:\\Compta /inheritance:r /grant Administrators:(OI)(CI)F');
  return { server, cmd };
}

describe('wbadmin', () => {
  it('exists only where the feature is installed', async () => {
    const server = new WindowsServer('SRV');
    expect(String(await server.executeCmdCommand('wbadmin get versions'))).toMatch(/not recognized/);
    server.getRoleManager().install('Windows-Server-Backup');
    expect(String(await server.executeCmdCommand('wbadmin get versions'))).toMatch(/^ERROR - No backup was found\.$/m);
  });

  it('backs a folder up on another volume and gives a deleted file back with its rights', async () => {
    const { cmd } = await preparedServer();
    const made = await cmd('wbadmin start backup -backupTarget:D: -include:C:\\Compta -quiet');
    expect(made).toMatch(/^The backup operation successfully completed\.$/m);
    const rights = await cmd('icacls C:\\Compta\\clients.csv');
    await cmd('del C:\\Compta\\clients.csv');
    const version = versionOf(await cmd('wbadmin get versions'));
    const back = await cmd(`wbadmin start recovery -version:${version} -items:C:\\Compta\\clients.csv -itemType:File -quiet`);
    expect(back).toMatch(/^Total files recovered: 1$/m);
    expect(await cmd('type C:\\Compta\\clients.csv')).toContain('1;Dupain;1250');
    expect(await cmd('icacls C:\\Compta\\clients.csv')).toBe(rights);
  });

  it('is a copy of the instant of the backup, and an erased target has nothing to give', async () => {
    const { cmd } = await preparedServer();
    await cmd('wbadmin start backup -backupTarget:D: -include:C:\\Compta -quiet');
    const version = versionOf(await cmd('wbadmin get versions'));
    await cmd('echo illisible> C:\\Compta\\clients.csv');
    await cmd(`wbadmin start recovery -version:${version} -items:C:\\Compta -itemType:File -recursive -overwrite:Overwrite -quiet`);
    expect(await cmd('type C:\\Compta\\clients.csv')).toContain('Dupain');
    await cmd('rmdir /s /q D:\\WindowsImageBackup');
    expect(await cmd('wbadmin get versions -backupTarget:D:')).toMatch(/No backup was found/);
    expect(await cmd(`wbadmin start recovery -version:${version} -items:C:\\Compta -itemType:File -recursive -quiet`)).toMatch(/^ERROR - /m);
  });

  it('brings the accounts and the registry back with the system state', async () => {
    const { server, cmd } = await preparedServer();
    await cmd('net user hugo Des-pommes-et-des-poires-7 /add');
    await cmd('reg add HKLM\\SOFTWARE\\Arpege /v Mode /d avant /f');
    await cmd('wbadmin start systemstatebackup -backupTarget:D: -quiet');
    await cmd('net user hugo /delete');
    await cmd('net user intrus Des-pommes-et-des-poires-8 /add');
    await cmd('reg add HKLM\\SOFTWARE\\Arpege /v Mode /d apres /f');
    await cmd(`wbadmin start systemstaterecovery -version:${versionOf(await cmd('wbadmin get versions'))} -quiet`);
    expect(server.getUserManager().getUser('hugo')).toBeDefined();
    expect(server.getUserManager().getUser('intrus')).toBeUndefined();
    expect(await cmd('reg query HKLM\\SOFTWARE\\Arpege /v Mode')).toMatch(/REG_SZ\s+avant/);
  });

  it('is refused to an account that is not an administrator', async () => {
    const { server, cmd } = await preparedServer();
    await cmd('net user hugo Des-pommes-et-des-poires-7 /add');
    server.getUserManager().setCurrentUser('hugo');
    expect(await cmd('wbadmin get versions')).toMatch(/^ERROR - Access is denied\./m);
  });
});

describe('from PowerShell', () => {
  it('a value attached to its switch by a colon stays one argument', async () => {
    const { server } = await preparedServer();
    const shell = PowerShellSubShell.create(server).subShell;
    const lines = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
    await lines('$place = "D:"');
    expect(await lines('wbadmin start backup -backupTarget:$place "-include:C:\\Compta" -quiet')).toMatch(/^The backup operation successfully completed\.$/m);
    expect(await lines('wbadmin get versions -backupTarget:D:')).toMatch(/^Version identifier: /m);
  });

  it('a captured group of a match is an object with its value, by number and by name', async () => {
    const { server } = await preparedServer();
    const shell = PowerShellSubShell.create(server).subShell;
    const lines = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
    expect(await lines("('port 445' | Select-String 'port (\\d+)').Matches.Groups[1].Value")).toBe('445');
    expect(await lines("[regex]::Match('port 445','port (?<n>\\d+)').Groups['n'].Value")).toBe('445');
  });

  it('a destination typed after -LiteralPath is the destination', async () => {
    const { server, cmd } = await preparedServer();
    const shell = PowerShellSubShell.create(server).subShell;
    const device = /Shadow Copy Volume Name: (\S+)/.exec(await cmd('vssadmin create shadow /for=C:'))![1];
    await shell.processLine(`Copy-Item -LiteralPath '${device}\\Compta\\clients.csv' C:\\copie.csv`);
    expect(await cmd('type C:\\copie.csv')).toContain('Dupain');
  });
});

describe('vssadmin', () => {
  it('keeps the previous content of a file readable through the device path, and forgets it once deleted', async () => {
    const { cmd } = await preparedServer();
    const device = /Shadow Copy Volume Name: (\S+)/.exec(await cmd('vssadmin create shadow /for=C:'))![1];
    await cmd('echo illisible> C:\\Compta\\clients.csv');
    await cmd(`copy /y ${device}\\Compta\\clients.csv C:\\Compta\\clients.csv`);
    expect(await cmd('type C:\\Compta\\clients.csv')).toContain('Dupain');
    expect(await cmd(`del ${device}\\Compta\\clients.csv`)).toMatch(/write protected/);
    await cmd('vssadmin delete shadows /all /quiet');
    expect(await cmd('vssadmin list shadows')).toMatch(/No items found that satisfy the query\./);
  });

  it('creates a shadow copy on a server edition only', async () => {
    const client = new WindowsPC('windows-pc', 'PC');
    client.getUserManager().setCurrentUser('Administrator');
    expect(String(await client.executeCmdCommand('vssadmin create shadow /for=C:'))).toMatch(/Error: Invalid command\./);
  });
});

describe('the copy leaves the machine', () => {
  it('smbclient fetches the whole tree with a credentials file, over the wire', async () => {
    const { server, cmd } = await preparedServer();
    const vault = new LinuxServer('linux-server', 'VAULT');
    new Cable('c').connect(server.getPort('eth0') ?? server.getPorts()[0], vault.getPort('eth0')!);
    const mask = new SubnetMask('255.255.255.0');
    server.configureInterface(server.getPorts()[0].getName(), new IPAddress('10.0.0.1'), mask);
    vault.configureInterface('eth0', new IPAddress('10.0.0.2'), mask);
    await cmd('wbadmin start backup -backupTarget:D: -include:C:\\Compta -quiet');
    await cmd('net user sauvegarde Une-copie-loin-du-feu-3 /add');
    await cmd('icacls D:\\WindowsImageBackup /grant sauvegarde:(OI)(CI)RX');
    await cmd('net share Copies=D:\\WindowsImageBackup /grant:sauvegarde,READ');
    await vault.executeCommand("printf 'username = sauvegarde\\npassword = Une-copie-loin-du-feu-3\\n' > /tmp/id");
    const fetched = await vault.executeCommand("mkdir -p /srv/c && cd /srv/c && smbclient //10.0.0.1/Copies -A /tmp/id -c 'recurse; prompt; mget *'");
    expect(fetched).toMatch(/^getting file \\SRV\\Backup .*\.vhdx of size \d+ as SRV\/Backup .*\.vhdx \(/m);
    expect(await vault.executeCommand('find /srv/c -name "*.vhdx" | wc -l')).toMatch(/^1\s*$/);
    expect(await vault.executeCommand("smbclient //10.0.0.1/Copies -A /tmp/id -c 'mget *'")).toBe('NT_STATUS_NO_SUCH_FILE listing \\*');
    expect(await vault.executeCommand("smbclient //10.0.0.1/Copies -A /tmp/absent -c ls")).toContain('ERROR: Unable to open credentials file!');
  });

  it('the numbering of the event records goes on after a reopening', async () => {
    const server = new WindowsServer('SRV');
    for (let made = 0; made < 30; made++) server.eventLog.writeEventLog('Security', 'essai', 4688, 'Information', 'x');
    const next = server.eventLog.recordNumbering().Security;
    const saved = exportTopology('p', new Map([[server.getId(), server]]) as never, []);
    EquipmentRegistry.resetInstance();
    const { deviceInstances } = await importTopology(JSON.parse(JSON.stringify(saved)));
    expect(([...deviceInstances.values()][0] as unknown as WindowsServer).eventLog.recordNumbering().Security).toBeGreaterThanOrEqual(next);
  });

  it('a file of D: survives an export of the topology', async () => {
    const server = new WindowsServer('SRV');
    await server.executeCmdCommand('mkdir D:\\Copies');
    await server.executeCmdCommand('echo garde> D:\\Copies\\essai.txt');
    const saved = exportTopology('p', new Map([[server.getId(), server]]) as never, []);
    EquipmentRegistry.resetInstance();
    const { deviceInstances } = await importTopology(JSON.parse(JSON.stringify(saved)));
    const back = [...deviceInstances.values()][0] as unknown as WindowsServer;
    expect(String(await back.executeCmdCommand('type D:\\Copies\\essai.txt'))).toContain('garde');
  });
});
