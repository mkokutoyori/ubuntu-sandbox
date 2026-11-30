/**
 * Probe — `mac address-table notification mac-move` and
 * `show mac address-table notification mac-move` (Catalyst 9600 reference:
 * "MAC Move Notification: Enabled"). The command is a real one the engine
 * cannot yet act on (no MAC-notification trap MIB source), so it is stored
 * and rendered, as TODO.md records; the MAC-flap syslog the engine already
 * emits is unconditional. Discriminated with `git stash push -q -- src/network`:
 * 3 of 3 cases fall on the base (the command was refused).
 */
import { describe, it, expect } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';

async function cli(sw: CiscoSwitch, ...lines: string[]): Promise<void> {
  for (const line of lines) await sw.executeCommand(line);
}

describe('mac-move notification', () => {
  it('is disabled by default', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
    await cli(sw, 'enable');
    expect(await sw.executeCommand('show mac address-table notification mac-move')).toBe('MAC Move Notification: Disabled');
  });

  it('is enabled by the global command and rendered in running-config', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
    await cli(sw, 'enable', 'configure terminal', 'mac address-table notification mac-move', 'end');
    expect(await sw.executeCommand('show mac address-table notification mac-move')).toBe('MAC Move Notification: Enabled');
    expect(await sw.executeCommand('show running-config')).toContain('mac address-table notification mac-move');
  });

  it('the no form disables it again', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
    await cli(sw, 'enable', 'configure terminal', 'mac address-table notification mac-move', 'no mac address-table notification mac-move', 'end');
    expect(await sw.executeCommand('show mac address-table notification mac-move')).toBe('MAC Move Notification: Disabled');
  });
});
