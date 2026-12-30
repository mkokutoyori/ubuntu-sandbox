/**
 * On an ASA `sh` is `show`, although `shun` starts with the same two letters. The authority is the ASA command reference itself, whose captured
 * sessions type `ciscoasa# sh run route` and `sh nat detail` in privileged EXEC (i-to-r, packet-tracer) and
 * `ciscoasa(config-if)# sh int eth1/5` in interface configuration, where `shutdown` starts with them too (s, show interface).
 * Before the fix `sh conn` and, in config-if, `sh int ip br` answered `ERROR: % Ambiguous command:  "sh"`: 3 of the 4 cases fall on 53e9b430e.
 * The help case passes either way (witness: `sh?` still lists every command that starts with these letters).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDevice, resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetCounters } from '@/network/core/types';

interface Cli {
  executeCommand(command: string): Promise<string>;
  cliHelp(inputBeforeQuestion: string): string;
  cliTabComplete(input: string): string | null;
}

let asa: Cli;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  asa = createDevice('firewall-cisco', 0, 0) as unknown as Cli;
  await asa.executeCommand('enable');
});

describe('sh on an ASA', () => {
  it('is show in privileged EXEC', async () => {
    expect(await asa.executeCommand('sh conn')).toBe(await asa.executeCommand('show conn'));
    expect(await asa.executeCommand('sh run hostname')).toBe(await asa.executeCommand('show running-config hostname'));
  });

  it('is show in interface configuration too, and shuts nothing down', async () => {
    await asa.executeCommand('configure terminal');
    await asa.executeCommand('interface GigabitEthernet0/0');
    await asa.executeCommand('no shutdown');
    const spelledOut = await asa.executeCommand('show int ip brief');
    expect(spelledOut).toContain('GigabitEthernet0/0');
    expect(await asa.executeCommand('sh int ip br')).toBe(spelledOut);
  });

  it('completes to show, and shu to shun', () => {
    expect(asa.cliTabComplete('sh')).toBe('show ');
    expect(asa.cliTabComplete('sh vers')).toBe('show version ');
    expect(asa.cliTabComplete('shu')).toBe('shun ');
  });

  it('does not hide shun from the help', () => {
    const offered = asa.cliHelp('sh').split('\n').map((line) => line.trim().split(/\s+/)[0]);
    expect(offered).toEqual(expect.arrayContaining(['show', 'shun']));
  });
});
