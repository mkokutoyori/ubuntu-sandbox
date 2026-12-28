/** @vitest-environment jsdom */
/*
 * Guard — the page prepares, right after its first screen, everything a first gesture needs: the platform of EVERY device of the palette, the terminal
 * of each of them, the window it opens in, the opening of a topology, and Oracle. Speed goes before memory here (CLAUDE.md, rule 15): commit 163674b1b
 * had taken the preparation away to save memory, and the first click then paid for the download and the start of the platform (measured on d05f5e575,
 * processor four times slower, 20 Mb/s: 3,4 s for a Linux PC, 0,75 s more for its terminal; 5,5 s in development, 3 000 modules asked at the click).
 * On d05f5e575, run against useSavedTopologiesPreparation (the hook this one replaces), the three cases fall: with no saved topology it asked for nothing.
 */
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_CATALOG, DEVICE_CATEGORIES } from '@/network/core/deviceCatalog';
import { LAZY_PLATFORMS_FLAG } from '@/lazyPlatforms';
import { useWorkspacePreparation } from '@/components/network/useWorkspacePreparation';

const asked = vi.hoisted(() => ({ platforms: [] as string[], terminals: [] as string[], rehearsed: [] as string[], opened: [] as string[], others: [] as string[] }));

vi.mock('@/network/devices/platformLoaders', () => ({ loadDevicePlatform: async (type: string) => { asked.platforms.push(type); if (type === 'windows-pc') throw new Error('cut'); } }));
vi.mock('@/terminal/lazyTerminalManager', () => ({ lazyTerminalManager: { prepareFor: async (type: string) => { asked.terminals.push(type); }, rehearsalFor: async (type: string) => () => { asked.opened.push(type); } } }));
vi.mock('@/components/network/loadTerminalModal', () => ({ loadTerminalModal: async () => { asked.others.push('window'); } }));
vi.mock('@/store/loadTopologySerializer', () => ({ loadTopologySerializer: async () => { asked.others.push('serializer'); return { rehearseDevice: (type: string, use: (device: unknown) => void) => { asked.rehearsed.push(type); use(type); } }; } }));
vi.mock('@/adapters/oracle/OraclePlatform', () => ({ loadOraclePlatform: async () => { asked.others.push('oracle'); } }));

const offered = DEVICE_CATEGORIES.flatMap(({ devices }) => devices.map(({ type }) => type));

describe('the workspace is prepared before the first gesture', () => {
  beforeEach(() => { for (const list of Object.values(asked)) list.length = 0; });
  afterEach(() => { localStorage.clear(); });

  it('asks for the platform and the terminal of every device of the palette, the one that fails holding back no other', async () => {
    renderHook(() => useWorkspacePreparation());
    await vi.waitFor(() => expect(asked.others).toContain('oracle'), { timeout: 20_000 });
    expect(offered.length).toBeGreaterThan(10);
    expect([...asked.platforms].sort()).toEqual([...offered].sort());
    expect(offered.filter((type) => DEVICE_CATALOG[type].hasTerminal && !asked.terminals.includes(type))).toEqual([]);
    expect(asked.others).toEqual(expect.arrayContaining(['window', 'serializer']));
  });

  it('starts with the Linux machine, builds one and opens its terminal ahead, so that the first click finds a warm engine', async () => {
    renderHook(() => useWorkspacePreparation());
    await vi.waitFor(() => expect(asked.others).toContain('oracle'), { timeout: 20_000 });
    expect(asked.platforms[0]).toBe('linux-pc');
    expect(asked.rehearsed).toContain('linux-pc');
    expect(asked.opened).toEqual(asked.rehearsed);
  });

  it('prepares nothing in strict lazy mode, nor once the page is left', async () => {
    localStorage.setItem(LAZY_PLATFORMS_FLAG, '1');
    renderHook(() => useWorkspacePreparation());
    localStorage.clear();
    const { unmount } = renderHook(() => useWorkspacePreparation());
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(asked.platforms).toEqual([]);
    renderHook(() => useWorkspacePreparation());
    await vi.waitFor(() => expect(asked.platforms).toContain('linux-pc'));
  });
});
