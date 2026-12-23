/**
 * Un mot de passe tape vite perdait des lettres : le formulaire ne publiait sa
 * valeur qu'a la trame suivante, et React remettait entre-temps l'ancienne dans le
 * champ. Et une ligne validee dans une session ssh ouverte depuis un routeur etait
 * affichee derriere l'invite du routeur, sa sortie gardant ses echappements bruts.
 *
 * `stelnet <hote>` tape en vue systeme etait range comme une ligne de configuration ;
 * l'exemple de la reference Huawei (EDOC1100278054, stelnet) le tape apres system-view.
 *
 * Discrimination : les 3 cas tombent sur 32beffdbf. Le dernier porte aussi son temoin :
 * `stelnet server enable` reste une ligne de configuration.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';
import { Cable } from '@/network/hardware/Cable';
import { CiscoTerminalSession } from '@/terminal/sessions/CiscoTerminalSession';
import { HuaweiTerminalSession } from '@/terminal/sessions/HuaweiTerminalSession';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const ENTER: KeyEvent = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };

describe('a password form and a remote prompt behave like the terminal they stand in', () => {
  beforeEach(() => restoreProductionDefaults());

  it('every key of a password is published at once, so a fast typist loses none', () => {
    const session = new LinuxTerminalSession('t1', createDevice('linux-pc', 0, 0) as LinuxMachine);
    let published = 0;
    session.subscribe(() => { published++; });
    session.setPasswordBuf('a');
    expect(published).toBe(1);
    session.setPasswordBuf('ad');
    expect(published).toBe(2);
    expect(session.getPasswordBuf()).toBe('ad');
  });

  it('a router carrying an ssh session echoes the prompt of the remote shell, in its colours', async () => {
    const pc = createDevice('linux-pc', 0, 0) as LinuxMachine;
    const router = new CiscoRouter('R1', 0, 0);
    new Cable('c').connect(router.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
    for (const line of [
      'sudo ip addr add 10.0.0.2/24 dev eth0',
      "sudo sh -c \"printf 'KexAlgorithms +diffie-hellman-group14-sha1\\nHostKeyAlgorithms +ssh-rsa\\n' >> /etc/ssh/sshd_config\"",
      'sudo systemctl restart ssh',
    ]) await pc.executeCommand(line);
    for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'end']) {
      await router.executeCommand(line);
    }
    const session = new CiscoTerminalSession('t2', router);
    await session.init?.();
    await expect.poll(() => session.isBooting, { timeout: 10_000 }).toBe(false);
    const enter = (line: string): void => { session.setInput(line); session.handleKey(ENTER); };
    session.handleKey(ENTER);
    enter('ssh -l alice 10.0.0.2');
    await expect.poll(() => session.inputMode.type, { timeout: 10_000 }).toBe('password');
    session.setPasswordBuf('alice');
    session.handleKey(ENTER);
    await expect.poll(() => session.getPrompt(), { timeout: 10_000 }).toBe('alice@PC1:~$ ');
    enter('ls -d /etc');
    const echoed = session.lines.filter((line) => line.promptText !== undefined).at(-1);
    expect(echoed?.promptText).toBe('alice@PC1:~$ ');
    expect(echoed?.promptSegments?.[0]).toMatchObject({ text: 'alice@PC1', style: { color: '#8ae234', bold: true } });
    await expect.poll(() => session.lines.at(-1)?.segments?.find((segment) => segment.text === '/etc')?.style?.color, { timeout: 10_000 }).toBe('#729fcf');
  }, 40_000);

  it('stelnet opens a session from the system view, and stelnet server stays configuration', async () => {
    const pc = createDevice('linux-pc', 0, 0) as LinuxMachine;
    const router = createDevice('router-huawei', 0, 0) as HuaweiRouter;
    new Cable('c').connect(router.getPort('GE0/0/0')!, pc.getPort('eth0')!);
    await pc.executeCommand('sudo ip addr add 10.0.0.2/24 dev eth0');
    for (const line of ['system-view', 'interface GE0/0/0', 'ip address 10.0.0.1 255.255.255.0', 'undo shutdown', 'return']) {
      await router.executeCommand(line);
    }
    const session = new HuaweiTerminalSession('t3', router);
    await session.init?.();
    await expect.poll(() => session.isBooting, { timeout: 10_000 }).toBe(false);
    const enter = (line: string): void => { session.setInput(line); session.handleKey(ENTER); };
    session.handleKey(ENTER);
    enter('system-view');
    await expect.poll(() => session.getPrompt()).toMatch(/^\[/);
    enter('stelnet server enable');
    await expect.poll(() => router.executeCommand('display current-configuration | include stelnet')).toContain('stelnet server enable');
    enter('stelnet 10.0.0.2');
    await expect.poll(() => session.inputMode.type, { timeout: 10_000 }).toBe('interactive-text');
    session.setInputBuf('alice');
    session.handleKey(ENTER);
    await expect.poll(() => session.inputMode.type, { timeout: 10_000 }).toBe('password');
    session.setPasswordBuf('alice');
    session.handleKey(ENTER);
    await expect.poll(() => session.getPrompt(), { timeout: 10_000 }).toBe('alice@PC1:~$ ');
  }, 40_000);
});
