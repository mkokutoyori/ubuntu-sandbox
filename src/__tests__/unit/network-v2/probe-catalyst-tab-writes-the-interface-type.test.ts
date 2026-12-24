/**
 * Sur un Catalyst, `interface Fa` suivi de Tab n'ecrivait rien d'utile : l'ancien
 * moteur proposait les ports reels, le nouveau le type, et leur reunion melangeait
 * les deux. Un mot-cle l'emporte sur la valeur qui le prolonge ; les ports reviennent
 * une fois le type et le debut du numero ecrits.
 *
 * Discrimination : 5 cas sur 7 tombent sur 57fbfd022. Passent des deux cotes :
 * - « the real ports come back » (temoin du laboratoire) ;
 * - « neighbouring keywords are kept » (non-regression : ip et ipv6).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { CiscoTerminalSession } from '@/terminal/sessions/CiscoTerminalSession';

describe('Tab writes the interface type, and what it writes can be completed', () => {
  let device: CiscoSwitch;

  beforeEach(async () => {
    device = new CiscoSwitch('switch-cisco', 'SW1', 8);
    await device.executeCommand('enable');
    await device.executeCommand('configure terminal');
  });

  it('one candidate, the type, for every abbreviation', () => {
    for (const typed of ['interface F', 'interface Fa', 'int fast', 'interface FastEthernet']) {
      expect(device.cliTabCandidates(typed), typed).toEqual(['interface FastEthernet']);
      expect(device.cliTabComplete(typed), typed).toBe('interface FastEthernet ');
    }
  });

  it('the same after interface range, whose announced types execute', async () => {
    expect(device.cliTabComplete('interface range Fa')).toBe('interface range FastEthernet ');
    expect(device.cliHelp('interface range ')).not.toMatch(/Vlan|Loopback|Port-channel/);
    expect(device.cliHelp('interface range fa0/1 - 2 ')).not.toContain('FastEthernet');
    expect(await device.executeCommand('interface range FastEthernet')).toBe('% Incomplete command.');
    expect(await device.executeCommand('interface range FastEthernet 0/1 - 3')).toBe('');
  });

  it('the line Tab began is accepted once the number is typed after the space', async () => {
    expect(await device.executeCommand('interface FastEthernet 0/3')).toBe('');
    expect(device.getPrompt()).toBe('SW1(config-if)#');
    expect(await device.executeCommand('interface FastEthernet 0/99')).toBe('% Invalid interface name "FastEthernet 0/99"');
    expect(await device.executeCommand('interface FastEthernet')).toBe('% Incomplete command.');
  });

  it('an abbreviation is any prefix that names one type only', async () => {
    expect(await device.executeCommand('interface f0/2')).toBe('');
    const router = new CiscoRouter('R1');
    for (const line of ['enable', 'configure terminal']) await router.executeCommand(line);
    expect(await router.executeCommand('interface gigabite0/1')).toBe('');
    expect(router.getPrompt()).toBe('R1(config-if)#');
  });

  it('Tab in the terminal writes the type', async () => {
    const session = new CiscoTerminalSession('t1', device);
    await session.init?.();
    await expect.poll(() => session.isBooting, { timeout: 10_000 }).toBe(false);
    const press = (key: string): void => { session.handleKey({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false }); };
    press('Enter');
    for (const line of ['enable', 'configure terminal']) {
      session.setInput(line);
      press('Enter');
      await expect.poll(() => session.getPrompt()).toMatch(line === 'enable' ? /#$/ : /\(config\)#$/);
    }
    session.setInput('interface Fa');
    press('Tab');
    expect(session.input).toBe('interface FastEthernet ');
  }, 20_000);

  it('the real ports come back once the number has begun', () => {
    expect(device.cliTabCandidates('interface FastEthernet0/')).toContain('interface FastEthernet0/8');
  });

  it('neighbouring keywords are kept: ip does not hide ipv6', () => {
    expect(device.cliTabCandidates('do show ip')).toEqual(expect.arrayContaining(['do show ip', 'do show ipv6']));
  });
});
