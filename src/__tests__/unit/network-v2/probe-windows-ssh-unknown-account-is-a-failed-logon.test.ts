/**
 * A password offered to a Windows sshd for an account that does not exist, or
 * that sshd_config refuses, still reaches LogonUserExExW: the Security log
 * keeps a 4625 for the decoy account NOUSER, never the name that was typed.
 *
 * AUTHORITY: PowerShell/openssh-portable v9.5.0.0, auth.c (getpwnamallow
 * answers NULL, fakepw names the account "NOUSER") and auth-passwd.c
 * (auth_password calls windows_password_auth(pw->pw_name, password) before it
 * looks at authctxt->valid).
 *
 * MEASURED BEFORE THE FIX (git stash of src/network): the first two cases
 * fall, no 4625 was written. The last two pass either way: a wrong password of
 * a real account (WITNESS) and a public key offered for an unknown account,
 * which asks Windows for no logon.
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
  [client, server].forEach((device, index) => {
    new Cable(`c${index}`).connect(device.getPorts()[0] as never, sw.getPorts()[index]);
    device.getPorts()[0].configureIP(new IPAddress(`10.98.0.${10 + index * 10}`), new SubnetMask('255.255.255.0'));
  });
  client.powerOn();
  server.powerOn();
  server.setCurrentUser('Administrator');
  await server.executeCommand('net user erin Passw0rd! /add');
  await server.executeCommand('net start sshd');
  return { client, server };
}

const password = (user: string, secret: string) =>
  `sshpass -p ${secret} ssh -o PubkeyAuthentication=no -o StrictHostKeyChecking=no ${user}@10.98.0.20 whoami`;

const failures = async (server: WindowsPC): Promise<string[]> =>
  [...String(await server.executeCmdCommand('wevtutil qe Security /q:"*[System[EventID=4625]]" /f:xml')).matchAll(/<Data Name='TargetUserName'>([^<]*)<[\s\S]*?<Data Name='SubStatus'>([^<]*)</g)]
    .map(([, account, subStatus]) => `${account} ${subStatus.toLowerCase()}`);

describe('a Windows sshd asks Windows about every password it is given', () => {
  it('an unknown account is a failed logon of NOUSER', async () => {
    const { client, server } = await lab();
    await client.executeCommand(password('nobody-here', 'guess'));
    expect(await failures(server)).toEqual(['NOUSER 0xc0000064']);
  });

  it('an account that DenyUsers refuses is a failed logon of NOUSER, right password or not', async () => {
    const { client, server } = await lab();
    await server.executeCommand('echo DenyUsers erin> C:\\ProgramData\\ssh\\sshd_config');
    await server.executeCommand('net stop sshd');
    await server.executeCommand('net start sshd');
    await client.executeCommand(password('erin', 'Passw0rd!'));
    expect(await failures(server)).toEqual(['NOUSER 0xc0000064']);
  });

  it('WITNESS: a wrong password of a real account names that account', async () => {
    const { client, server } = await lab();
    await client.executeCommand(password('erin', 'guess'));
    expect(await failures(server)).toEqual(['erin 0xc000006a']);
  });

  it('a key offered for an unknown account asks for no logon', async () => {
    const { client, server } = await lab();
    await client.executeCommand("ssh-keygen -q -t ed25519 -N '' -f ~/id");
    await client.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no -i ~/id nobody-here@10.98.0.20 whoami');
    expect(await failures(server)).toEqual([]);
  });
});
