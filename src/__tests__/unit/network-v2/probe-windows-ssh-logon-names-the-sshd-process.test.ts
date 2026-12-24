/**
 * A logon that sshd asks Windows for is attributed to the sshd process that
 * asked: the "Caller Process ID" of the 4624/4625 is the PID that `tasklist`
 * shows for sshd.exe, not 0x0.
 *
 * AUTHORITY: Win32-OpenSSH (contrib/win32/win32compat/win32_usertoken_utils.c)
 * calls LogonUserExExW for a password and LsaLogonUser S4U for a key, from the
 * sshd process itself; the LSA records the calling process in the ProcessId and
 * ProcessName fields of the Security-Auditing schema. A real Win32-OpenSSH
 * authenticates in a per-connection child of the service process; the
 * simulator has one sshd.exe process, the service, and attributes the logon to
 * it, which is the closest process the machine has.
 *
 * MEASURED BEFORE THE FIX (git stash of src/network): 4 of the 5 cases fall,
 * every logon carried ProcessId 0x0 next to ProcessName sshd.exe, while
 * `tasklist` showed sshd.exe at PID 1088.
 * Passes either way: the WITNESS (a wrong password does produce a 4625 named
 * after sshd.exe, so the bench is sound).
 */
import { acceptNewHostKeys } from '@/__tests__/support/acceptNewHostKeys';
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  resetCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

async function lab() {
  const client = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const server = acceptNewHostKeys(new WindowsPC('windows-pc', 'WSRV'));
  const sw = new GenericSwitch('switch-generic', 'SW');
  const mask = new SubnetMask('255.255.255.0');
  [client, server].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0] as never, sw.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`10.98.0.${10 + index * 10}`), mask);
  });
  client.powerOn();
  server.powerOn();
  server.setCurrentUser('Administrator');
  await server.executeCommand('net user erin Passw0rd! /add');
  await client.executeCommand("ssh-keygen -q -t ed25519 -N '' -f ~/id");
  const publicKey = (await client.executeCommand('cut -d" " -f1,2 ~/id.pub')).trim();
  await server.executeCommand('mkdir C:\\Users\\erin\\.ssh');
  await server.executeCommand(`echo ${publicKey}> C:\\Users\\erin\\.ssh\\authorized_keys`);
  await server.executeCommand('net start sshd');
  return { client, server };
}

const password = (secret: string) =>
  `sshpass -p ${secret} ssh -o PubkeyAuthentication=no -o StrictHostKeyChecking=no erin@10.98.0.20 whoami`;
const KEY = 'ssh -o BatchMode=yes -o StrictHostKeyChecking=no -i ~/id erin@10.98.0.20 whoami';

const newestEvent = async (server: WindowsPC, id: number): Promise<string> =>
  String(await server.executeCmdCommand(`wevtutil qe Security /q:"*[System[EventID=${id}]]" /rd:true /c:1 /f:xml`));

const data = (xml: string, name: string): string =>
  new RegExp(`<Data Name='${name}'>([^<]*)</Data>`).exec(xml)?.[1] ?? '';

async function sshdPidHex(server: WindowsPC): Promise<string> {
  const row = String(await server.executeCmdCommand('tasklist /FI "IMAGENAME eq sshd.exe" /FO CSV /NH'));
  const pid = Number(/^"sshd\.exe","(\d+)"/m.exec(row)?.[1]);
  expect(pid).toBeGreaterThan(0);
  return `0x${pid.toString(16)}`;
}

describe('a logon sshd asks for names the sshd process', () => {
  it('WITNESS: a wrong password produces a 4625 whose process is sshd.exe', async () => {
    const { client, server } = await lab();
    await client.executeCommand(password('wrong'));
    const xml = await newestEvent(server, 4625);
    expect(data(xml, 'TargetUserName')).toBe('erin');
    expect(data(xml, 'ProcessName')).toBe('C:\\Windows\\System32\\OpenSSH\\sshd.exe');
  }, 120_000);

  it('the 4625 of a wrong password carries the PID tasklist shows for sshd.exe', async () => {
    const { client, server } = await lab();
    await client.executeCommand(password('wrong'));
    expect(data(await newestEvent(server, 4625), 'ProcessId')).toBe(await sshdPidHex(server));
  }, 120_000);

  it('the 4624 of a password logon carries the same PID', async () => {
    const { client, server } = await lab();
    await client.executeCommand(password('Passw0rd!'));
    expect(data(await newestEvent(server, 4624), 'ProcessId')).toBe(await sshdPidHex(server));
  }, 120_000);

  it('the S4U 4624 of a key logon carries the same PID', async () => {
    const { client, server } = await lab();
    await client.executeCommand(KEY);
    const xml = await newestEvent(server, 4624);
    expect(data(xml, 'LogonProcessName')).toBe('sshd');
    expect(data(xml, 'ProcessId')).toBe(await sshdPidHex(server));
  }, 120_000);

  it('the rendered message says the same PID as Get-WinEvent shows it', async () => {
    const { client, server } = await lab();
    await client.executeCommand(password('wrong'));
    const text = String(await server.executeCmdCommand('wevtutil qe Security /q:"*[System[EventID=4625]]" /rd:true /c:1 /f:text'));
    expect(text).toContain(`Caller Process ID:\t${await sshdPidHex(server)}`);
  }, 120_000);
});
