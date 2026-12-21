/**
 * Get-ChildItem — Mode column formatting.
 *
 * Bug captured in debug-output/ps-filesystem_results_debug.txt:
 *
 *     PS> 1..5 | ForEach-Object { New-Item ... }
 *     ...
 *     Mode    LastWriteTime        Length  Name
 *     ------  -------------------  ------  ------------
 *     ------  5/14/2026   9:14 AM       5  bulk-1.txt
 *
 * In real PowerShell new files have the archive bit set, so Mode should
 * be `-a---`, not `-----`. Same for files modified via Set-Content.
 * Directories should render as `d----`. PowerShell 7.6 writes five
 * characters (FileSystemProvider.cs `ModeWithoutHardLink`, v7.6.0); the
 * six-character `-a----` of Windows PowerShell 5.1 that this test first
 * pinned is not the PowerShell of the project. Migrated to use the
 * interpreter via PowerShellSubShell.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

function createShell(): PowerShellSubShell {
  const pc = new WindowsPC('windows-pc', 'WIN-MODE');
  pc.setCurrentUser('Administrator');
  return PowerShellSubShell.create(pc).subShell;
}

async function run(sh: PowerShellSubShell, line: string): Promise<string> {
  const r = await sh.processLine(line);
  return r.output.join('\n');
}

describe('Get-ChildItem — Mode column', () => {
  it('newly created file has archive bit set (-a---)', async () => {
    const sh = createShell();
    await run(sh, 'New-Item -Path C:\\modeTest -ItemType Directory -Force');
    await run(sh, 'New-Item -Path C:\\modeTest\\hello.txt -ItemType File -Value "hi"');
    const out = await run(sh, 'Get-ChildItem C:\\modeTest');
    expect(out).toMatch(/^-a---\s+.*hello\.txt/m);
  });

  it('file created via Set-Content has archive bit set', async () => {
    const sh = createShell();
    await run(sh, 'New-Item -Path C:\\modeTest2 -ItemType Directory -Force');
    await run(sh, 'Set-Content -Path C:\\modeTest2\\note.txt -Value "x"');
    const out = await run(sh, 'Get-ChildItem C:\\modeTest2');
    expect(out).toMatch(/^-a---\s+.*note\.txt/m);
  });

  it('directory renders as d----', async () => {
    const sh = createShell();
    await run(sh, 'New-Item -Path C:\\modeTest3 -ItemType Directory -Force');
    await run(sh, 'New-Item -Path C:\\modeTest3\\sub -ItemType Directory');
    const out = await run(sh, 'Get-ChildItem C:\\modeTest3');
    expect(out).toMatch(/^d----\s+.*sub/m);
  });

  it('Mode column never has `-----` for plain files (regression guard)', async () => {
    const sh = createShell();
    await run(sh, 'New-Item -Path C:\\modeTest4 -ItemType Directory -Force');
    await run(sh, '1..3 | ForEach-Object { New-Item -Path "C:\\modeTest4\\f$_.txt" -ItemType File -Value "row $_" }');
    const out = await run(sh, 'Get-ChildItem C:\\modeTest4');
    const lines = out.split('\n').filter((l) => l.includes('.txt'));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l).toMatch(/^-a---\s/);
    }
  });
});
