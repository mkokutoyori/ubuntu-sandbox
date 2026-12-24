/**
 * `interface range` on a Cisco router. Before the fix the command did not
 * exist there at all: `interface range ?` answered the caret.
 *
 * Authority: official_docs/cisco/mp-cr-book.pdf, `encapsulation dot1q`
 * (the range creates the subinterfaces, and each one gets
 * vlan-id + subinterface number - first subinterface number);
 * ios-xe-17.15 Catalyst 9600 command reference, `interface range`
 * (accepted types) and its examples (prompt `(config-if-range)#`).
 *
 * Discriminated on the previous commit: 10 of the 11 cases fall.
 * The one that passes either way is the witness on the same router
 * (`interface GigabitEthernet 0/1` opens one interface and touches one).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { restoreProductionDefaults } from '../../support/productionDefaults';

let router: CiscoRouter;

async function type(...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await router.executeCommand(line);
  return last;
}

function block(name: string): string[] {
  const lines = router.getRunningConfig().split('\n');
  const start = lines.indexOf(`interface ${name}`);
  return start < 0 ? [] : lines.slice(start + 1, lines.indexOf('!', start)).map((l) => l.trim());
}

beforeEach(async () => {
  restoreProductionDefaults();
  router = createDevice('router-cisco', 0, 0) as unknown as CiscoRouter;
  await type('enable', 'configure terminal');
});

describe('interface range on a Cisco router', () => {
  it('witness: a single interface keeps its own prompt and touches one port', async () => {
    expect(await type('interface GigabitEthernet 0/1')).toBe('');
    expect(router.getPrompt()).toMatch(/\(config-if\)#$/);
    await type('description ONE');
    expect(block('GigabitEthernet0/1')).toContain('description ONE');
    expect(block('GigabitEthernet0/0')).not.toContain('description ONE');
  });

  it('applies every command to every member and to nobody else', async () => {
    expect(await type('interface range gigabitEthernet 0/0 - 1')).toBe('');
    expect(router.getPrompt()).toMatch(/\(config-if-range\)#$/);
    await type('description LAN', 'no shutdown');
    for (const name of ['GigabitEthernet0/0', 'GigabitEthernet0/1']) {
      expect(block(name)).toContain('description LAN');
      expect(router.getPort(name)!.getIsUp()).toBe(true);
    }
    expect(block('GigabitEthernet0/2')).not.toContain('description LAN');
    expect(router.getPort('GigabitEthernet0/2')!.getIsUp()).toBe(false);
  });

  it('accepts a list, and a refusal is written once', async () => {
    expect(await type('interface range gi0/0 , gi0/2')).toBe('');
    const refusal = await type('zorglub');
    expect(refusal.match(/Invalid input/g)).toHaveLength(1);
    await type('description ENDS');
    expect(block('GigabitEthernet0/2')).toContain('description ENDS');
    expect(block('GigabitEthernet0/1')).not.toContain('description ENDS');
  });

  it('creates the subinterfaces and numbers their VLAN one by one', async () => {
    await type('interface range gi0/0.11 - gi0/0.13', 'encapsulation dot1q 101');
    expect(block('GigabitEthernet0/0.11')).toContain('encapsulation dot1q 101');
    expect(block('GigabitEthernet0/0.12')).toContain('encapsulation dot1q 102');
    expect(block('GigabitEthernet0/0.13')).toContain('encapsulation dot1q 103');
  });

  it('orders loopbacks by number, whatever the order they were created in', async () => {
    await type('interface loopback 3', 'interface loopback 1', 'interface loopback 7', 'exit');
    expect(await type('interface range loopback 1 - 3')).toBe('');
    await type('description LO');
    expect(block('Loopback1')).toContain('description LO');
    expect(block('Loopback3')).toContain('description LO');
    expect(block('Loopback7')).not.toContain('description LO');
  });

  it('another interface, or another mode, leaves the range', async () => {
    await type('interface range gi0/0 - 1');
    expect(router.getPrompt()).toMatch(/\(config-if-range\)#$/);
    await type('int gi0/2');
    expect(router.getPrompt()).toMatch(/\(config-if\)#$/);
    await type('description ALONE');
    expect(block('GigabitEthernet0/0')).not.toContain('description ALONE');
    expect(block('GigabitEthernet0/2')).toContain('description ALONE');
    await type('interface range gi0/0 - 1', 'router ospf 1');
    expect(router.getPrompt()).toMatch(/\(config-router\)#$/);
    await type('exit');
    expect(router.getPrompt()).toMatch(/\(config\)#$/);
  });

  it('refuses an unknown or a reversed bound without entering the mode', async () => {
    expect(await type('interface range gi0/0 - 9')).toBe('% Invalid interface range.');
    expect(await type('interface range gi0/2 - 0')).toBe('% No valid interfaces in range.');
    expect(router.getPrompt()).toMatch(/\(config\)#$/);
  });

  it('a type alone is incomplete, and ? does not announce <cr> for it', async () => {
    expect(await type('interface range')).toBe('% Incomplete command.');
    expect(await type('interface range GigabitEthernet')).toBe('% Incomplete command.');
    expect(router.cliHelp('interface range GigabitEthernet ')).toContain('Interfaces in the range');
    expect(router.cliHelp('interface range GigabitEthernet ')).not.toContain('<cr>');
    expect(router.cliHelp('interface range GigabitEthernet 0/0 - 1 ')).toContain('<cr>');
  });

  it('? and Tab offer range and its types', () => {
    expect(router.cliHelp('interface ')).toMatch(/^ {2}range +interface range command$/m);
    expect(router.cliHelp('interface range ')).toMatch(/GigabitEthernet/);
    expect(router.cliHelp('interface range ')).not.toMatch(/BVI/);
    expect(router.cliTabComplete('interface ra')).toBe('interface range ');
    expect(router.cliTabComplete('interface range Gi')).toBe('interface range GigabitEthernet ');
  });
});

describe('the range prompt on a Catalyst', () => {
  let device: CiscoSwitch;
  beforeEach(async () => {
    device = createDevice('switch-cisco', 0, 0) as unknown as CiscoSwitch;
    for (const line of ['enable', 'configure terminal']) await device.executeCommand(line);
  });

  it('is (config-if-range)# in a range and (config-if)# outside', async () => {
    await device.executeCommand('interface range fa0/1 - 3');
    expect(device.getPrompt()).toMatch(/\(config-if-range\)#$/);
    await device.executeCommand('interface fa0/1');
    expect(device.getPrompt()).toMatch(/\(config-if\)#$/);
  });

  it('a command typed in the range that opens another mode stays there', async () => {
    await device.executeCommand('interface range fa0/1 - 3');
    await device.executeCommand('vlan 30');
    expect(device.getPrompt()).toMatch(/\(config-vlan\)#$/);
  });
});
