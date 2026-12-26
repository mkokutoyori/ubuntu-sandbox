/*
 * A shadow copy goes through the export of a topology. Measured on 1a411edb8: `vssadmin create shadow /for=C:`, export, import, and
 * `vssadmin list shadows` answered `No items found that satisfy the query.`; the maximum storage came back to 10%.
 * The JSON holds only what differs from the live volume. Every case falls there except the two witnesses: `a machine without a shadow copy
 * writes nothing about it` and `a shadow copy that was deleted leaves nothing`, which pin the unchanged bytes of the other exports.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { resetCounters } from '@/network/core/types';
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

const FIRST = '\\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy1';

const run = (server: WindowsServer) => async (line: string): Promise<string> => String(await server.executeCmdCommand(line));

function savedText(server: WindowsServer): string {
  return JSON.stringify(exportTopology('p', new Map([[server.getId(), server]]) as never, []));
}

async function reopened(text: string): Promise<WindowsServer> {
  EquipmentRegistry.resetInstance();
  const { deviceInstances, warnings } = await importTopology(JSON.parse(text));
  expect(warnings).toEqual([]);
  return [...deviceInstances.values()][0] as unknown as WindowsServer;
}

async function photographed(): Promise<WindowsServer> {
  const server = new WindowsServer('SRV');
  const cmd = run(server);
  await cmd('mkdir C:\\Compta');
  await cmd('mkdir C:\\Compta\\Ancien');
  await cmd('echo 1;Dupain;1250> C:\\Compta\\clients.csv');
  await cmd('echo stable> C:\\Compta\\tarifs.txt');
  await cmd('echo vieux> C:\\Compta\\Ancien\\bilan.txt');
  server.getFileSystem().createFile('C:\\Compta\\accents.txt', 'été \u00e9\u20ac \udc80 fin');
  await cmd('icacls C:\\Compta /inheritance:r /grant Administrators:(OI)(CI)F');
  await cmd('vssadmin create shadow /for=C:');
  return server;
}

async function copied(server: WindowsServer, name: string, device = FIRST): Promise<string> {
  const shell = PowerShellSubShell.create(server).subShell;
  await shell.processLine(`Copy-Item -LiteralPath '${device}\\Compta\\${name}' C:\\rendu.txt`);
  return run(server)('type C:\\rendu.txt');
}

describe('a shadow copy goes through an export', () => {
  it('the same listing comes back: ids, set, volume, date and type', async () => {
    const server = await photographed();
    const listing = await run(server)('vssadmin list shadows');
    expect(listing).toContain(FIRST);
    expect(await run(await reopened(savedText(server)))('vssadmin list shadows')).toBe(listing);
  });

  it('a file rewritten since is read as it was', async () => {
    const server = await photographed();
    await run(server)('echo abime> C:\\Compta\\clients.csv');
    const back = await reopened(savedText(server));
    expect(await run(back)('type C:\\Compta\\clients.csv')).toContain('abime');
    expect(await copied(back, 'clients.csv')).toContain('1;Dupain;1250');
  });

  it('a folder deleted since is still there, with its files and its rights', async () => {
    const server = await photographed();
    const rights = JSON.stringify(server.shadowCopies.copies()[0].root.children.get('compta')!.acl);
    await run(server)('rmdir /s /q C:\\Compta');
    const back = await reopened(savedText(server));
    expect(await run(back)('dir C:\\Compta')).toMatch(/File Not Found/i);
    expect(await copied(back, 'Ancien\\bilan.txt')).toContain('vieux');
    expect(JSON.stringify(back.shadowCopies.copies()[0].root.children.get('compta')!.acl)).toBe(rights);
    expect(back.shadowCopies.copies()[0].root.children.get('compta')!.children.get('accents.txt')!.content).toBe('été \u00e9\u20ac \udc80 fin');
  });

  it('a file added since is not in it', async () => {
    const server = await photographed();
    await run(server)('mkdir C:\\Compta\\Neuf');
    await run(server)('echo neuf> C:\\Compta\\Neuf\\plan.txt');
    const back = await reopened(savedText(server));
    expect(await run(back)('type C:\\Compta\\Neuf\\plan.txt')).toContain('neuf');
    const frozen = back.shadowCopies.copies()[0].root.children.get('compta')!;
    expect([...frozen.children.keys()].sort()).toEqual(['accents.txt', 'ancien', 'clients.csv', 'tarifs.txt']);
  });

  it('each photograph keeps its own state, and the next one takes the next number', async () => {
    const server = await photographed();
    await run(server)('echo deux> C:\\Compta\\clients.csv');
    await run(server)('vssadmin create shadow /for=C:');
    await run(server)('echo trois> C:\\Compta\\clients.csv');
    const back = await reopened(savedText(server));
    expect(await copied(back, 'clients.csv')).toContain('1;Dupain;1250');
    expect(await copied(back, 'clients.csv', FIRST.replace(/1$/, '2'))).toContain('deux');
    expect(await run(back)('vssadmin create shadow /for=C:')).toContain('HarddiskVolumeShadowCopy3');
  });

  it('the maximum storage is kept, and only the differences are written', async () => {
    const server = await photographed();
    const before = server.shadowCopies;
    await run(server)('echo abime> C:\\Compta\\clients.csv');
    await run(server)('vssadmin resize shadowstorage /for=C: /on=C: /maxsize=2GB');
    expect(before.saved()!.copies[0].held.map(({ path }) => path)).toContain('Compta\\clients.csv');
    expect(before.saved()!.copies[0].held.map(({ path }) => path)).not.toContain('Compta\\tarifs.txt');
    const back = await reopened(savedText(server));
    expect(await run(back)('vssadmin list shadowstorage')).toMatch(/Maximum Shadow Copy Storage space: 2\.0+ GB/);
  });

  it('a second export writes the same photograph again', async () => {
    const server = await photographed();
    await run(server)('del C:\\Compta\\clients.csv');
    const again = await reopened(savedText(await reopened(savedText(server))));
    expect(await copied(again, 'clients.csv')).toContain('1;Dupain;1250');
  });
});

describe('witnesses', () => {
  it('a machine without a shadow copy writes nothing about it', () => {
    expect(savedText(new WindowsServer('SRV'))).not.toContain('ShadowCop');
  });

  it('a shadow copy that was deleted leaves nothing', async () => {
    const server = await photographed();
    await run(server)('vssadmin delete shadows /all /quiet');
    expect(savedText(server)).not.toContain('ShadowCop');
  });
});
