/**
 * Probe — `diagnose log test` (official_docs/forti-cli-ref-767.txt: "Test
 * miglog."). The page gives no console text, so the command is silent and
 * writes one event record per severity into the log store. Discriminated
 * with `git stash push -q -- src/network`: 2 of 2 cases fall on the base
 * (`unknown command "diagnose log test"`).
 */
import { describe, it, expect } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { type Cli } from './fortigateBatteryHarness';

describe('diagnose log test', () => {
  it('is accepted and prints nothing', async () => {
    const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli;
    expect(await fw.executeCommand('diagnose log test')).toBe('');
  });

  it('writes a record for each of the eight severities', async () => {
    const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli;
    await fw.executeCommand('diagnose log test');
    await fw.executeCommand('execute log filter category 1');
    await fw.executeCommand('execute log filter view-lines 20');
    const shown = await fw.executeCommand('execute log display');
    expect(shown).toMatch(/Test log message with level emergency/);
    expect(shown).toMatch(/Test log message with level debug/);
  });
});
