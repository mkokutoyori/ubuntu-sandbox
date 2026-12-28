/*
 * Probe — a network device whose console is opened for the first time shows its boot text, then gives the line back. Measured in Chromium on 6a73db6a4:
 * one line every 12 ms, 570 ms on a Cisco router before a key was accepted, 860 ms on a processor four times slower. The text now scrolls in six frames.
 * The rehearsal of a terminal (the page opens one on a device built ahead, in its idle time) leaves nothing behind.
 *
 * On 6a73db6a4 the two scrolling cases fall, and the rehearsal one with them (no such function). The text case passes on both sides: it is the witness
 * that no line of the boot is lost on the way.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/network/devices/platforms/allPlatforms';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import type { DeviceType } from '@/network/core/types';
import type { ICLIDevice } from '@/network';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import { getTerminalManager } from '@/terminal/sessions/TerminalManager';
import { lazyTerminalManager } from '@/terminal/lazyTerminalManager';
import { rehearseDevice } from '@/store/factoryTwin';
import type { CLITerminalSession } from '@/terminal/sessions/CLITerminalSession';

const READY_MS = 150;

function openConsole(type: DeviceType): { session: CLITerminalSession; boot: string } {
  const device = createDevice(type, 0, 0);
  const boot = (device as unknown as ICLIDevice).getBootSequence();
  const manager = getTerminalManager();
  return { session: manager.getSession(manager.openTerminal(device)!) as CLITerminalSession, boot };
}

describe('a first terminal is ready at once', () => {
  afterEach(() => { vi.useRealTimers(); });

  it.each(['router-cisco', 'router-huawei'] as const)('%s gives the line back within 150 ms', async (type) => {
    vi.useFakeTimers();
    const { session } = openConsole(type);
    expect(session.inputMode.type).toBe('booting');
    await vi.advanceTimersByTimeAsync(READY_MS);
    expect(session.inputMode.type).not.toBe('booting');
  });

  it('shows every line of the boot, in order', async () => {
    vi.useFakeTimers();
    const { session, boot } = openConsole('router-cisco');
    await vi.advanceTimersByTimeAsync(5_000);
    const shown = session.lines.map((line) => line.text);
    expect(boot.split('\n').length).toBeGreaterThan(30);
    expect(shown.slice(0, boot.split('\n').length)).toEqual(boot.split('\n'));
  });

  it('rehearses a terminal without leaving a session, a device or a log behind', async () => {
    const useTerminal = await lazyTerminalManager.rehearsalFor('linux-pc');
    const sessions = getTerminalManager().getAllSessions().size;
    const logs = Logger.getLogs().length;
    const devices = EquipmentRegistry.getInstance().getAll().length;
    let opened = 0;
    rehearseDevice('linux-pc', (device) => { useTerminal(device); opened++; });
    expect(opened).toBe(1);
    expect(getTerminalManager().getAllSessions().size).toBe(sessions);
    expect(Logger.getLogs().length).toBe(logs);
    expect(EquipmentRegistry.getInstance().getAll().length).toBe(devices);
  });
});
