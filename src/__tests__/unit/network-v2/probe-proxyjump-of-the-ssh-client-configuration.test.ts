/*
 * ProxyJump written in ~/.ssh/config, for ssh, scp, the interactive terminal and the Windows client. Measured before: only -J and
 * -o ProxyJump= were read, a hop was dialled with its bare name (no HostName, User or keys of its own), the terminal kept a second
 * reader of the file, and a -N -L tunnel lost its bastion as soon as the command returned.
 * Authority: OpenSSH 8.9p1, ssh.c (the implicit ProxyCommand of ProxyJump, "jumphost loop via %s") and readconf.c (parse_jump,
 * "none"); authfile.c, sshkey_load_public (a private key without its .pub still offers its public half).
 * Before the change 6 of the 8 cases fail. Passing either way: the laboratory (witness: the target is only reachable through the
 * bastion) and `-o ProxyJump=none` (it asserts a failure).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

const CONFIG = [
  'Host rebond', '    HostName 10.94.0.30', '    User alice', '    StrictHostKeyChecking accept-new', '',
  'Host coffre', '    HostName 10.95.0.40', '    User alice', '    ProxyJump rebond', '    StrictHostKeyChecking accept-new', '',
  'Host boucle', '    HostName 10.94.0.30', '    User alice', '    ProxyJump alice@10.94.0.30',
];

async function lab() {
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const win = new WindowsPC('windows-pc', 'WIN1', 0, 0);
  const bastion = new LinuxServer('linux-server', 'BASTION', 0, 0);
  const target = new LinuxServer('linux-server', 'COFFRE', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'SW');
  const mask = new SubnetMask('255.255.255.0');
  for (const host of [pc, win, bastion, target]) host.powerOn();
  for (const [index, [host, address]] of ([[pc, '10.94.0.10'], [win, '10.94.0.20'], [bastion, '10.94.0.30']] as const).entries()) {
    new Cable(`c${index}`).connect(host.getPorts()[0], sw.getPorts()[index]);
    host.getPorts()[0].configureIP(new IPAddress(address), mask);
  }
  new Cable('cx').connect(bastion.getPorts()[1], target.getPorts()[0]);
  bastion.getPorts()[1].configureIP(new IPAddress('10.95.0.30'), mask);
  target.getPorts()[0].configureIP(new IPAddress('10.95.0.40'), mask);
  await pc.executeCommand('ssh-keygen -q -t ed25519 -N "" -f /home/user/.ssh/id_ed25519');
  const publicKey = (await pc.executeCommand('cat /home/user/.ssh/id_ed25519.pub')).trim();
  for (const host of [bastion, target]) {
    await host.executeCommand('useradd -m -s /bin/bash alice');
    await host.executeCommand('install -d -m 700 -o alice -g alice /home/alice/.ssh');
    await host.executeCommand(`sh -c 'echo "${publicKey}" > /home/alice/.ssh/authorized_keys; chown alice:alice /home/alice/.ssh/authorized_keys; chmod 600 /home/alice/.ssh/authorized_keys'`);
  }
  await target.executeCommand(`sh -c 'echo secret > /home/alice/registre.txt; chown alice:alice /home/alice/registre.txt'`);
  await pc.executeCommand(`printf '%s\\n' ${CONFIG.map((line) => `'${line}'`).join(' ')} > /home/user/.ssh/config`);
  await pc.executeCommand('chmod 600 /home/user/.ssh/config');
  return { pc, win, bastion, target };
}

describe('ProxyJump written in ~/.ssh/config', () => {
  it('the laboratory only lets the bastion reach the target', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand('ssh rebond hostname')).toMatch(/BASTION/);
    expect(await pc.executeCommand('ssh -J none coffre hostname; echo rc=$?')).toMatch(/rc=255/);
  });

  it('ssh goes through the host the configuration names, itself an alias', async () => {
    const { pc } = await lab();
    const out = await pc.executeCommand("ssh coffre 'hostname; echo $SSH_CONNECTION'");
    expect(out).toMatch(/^COFFRE$/m);
    expect(out).toMatch(/^10\.95\.0\.30 \d+ 10\.95\.0\.40 22$/m);
  });

  it('scp follows it too', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand('scp -q coffre:registre.txt . && cat registre.txt')).toMatch(/^secret$/m);
  });

  it('-o ProxyJump=none on the command line wins over the file', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand('ssh -o ProxyJump=none coffre hostname')).not.toMatch(/COFFRE/);
  });

  it('a host that jumps through itself is refused in the words of ssh.c', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand('ssh boucle hostname; echo rc=$?')).toBe('jumphost loop via 10.94.0.30\nrc=255');
  });

  it('the interactive terminal follows it as well', async () => {
    const { pc } = await lab();
    const term = new LinuxTerminalSession('t1', pc);
    const type = async (line: string): Promise<string> => {
      const before = term.lines.length;
      term.setInput(line);
      term.setInputBuf(line);
      term.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      for (let i = 0; i < 40; i++) await new Promise<void>((resolve) => { setTimeout(resolve, 10); });
      return term.lines.slice(before).map((text) => text.text).join('\n');
    };
    await type('ssh coffre');
    expect(await type('hostname')).toMatch(/^COFFRE$/m);
  });

  it('a Windows client reads it from its own profile', async () => {
    const { pc, win } = await lab();
    for (const [name, text] of [
      ['config', await pc.executeCommand('cat /home/user/.ssh/config')],
      ['id_ed25519', await pc.executeCommand('cat /home/user/.ssh/id_ed25519')],
    ] as const) {
      win.getFileSystem().mkdirp('C:\\Users\\User\\.ssh');
      win.getFileSystem().createFile(`C:\\Users\\User\\.ssh\\${name}`, `${text}\n`);
    }
    expect(await win.executeCommand('ssh coffre hostname')).toMatch(/COFFRE/);
  });

  it('a tunnel opened through the jump outlives the command that opened it', async () => {
    const { pc } = await lab();
    await pc.executeCommand('ssh -f -N -L 2222:10.95.0.40:22 coffre');
    expect(await pc.executeCommand('ssh -o StrictHostKeyChecking=accept-new -p 2222 alice@127.0.0.1 hostname')).toMatch(/COFFRE/);
  });
});
