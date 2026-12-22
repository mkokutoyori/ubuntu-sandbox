import type { ElevatedLaunch, WindowsPC } from '@/network/devices/WindowsPC';
import type { WindowsShellSession } from '@/network/devices/windows/shell/WindowsShellSession';
import type { IShell } from '@/shell/IShell';
import { ShellFactory } from '@/shell/ShellFactory';
import { installDefaultShells } from '@/shell/registerDefaults';

export interface OpenedElevatedLaunch {
  readonly output: readonly string[];
  readonly childShell?: IShell;
}

const CONSOLE_SHELLS: Readonly<Record<string, 'cmd' | 'powershell'>> = {
  'cmd.exe': 'cmd', 'powershell.exe': 'powershell', 'pwsh.exe': 'powershell',
};

function firstCommandOf(kind: 'cmd' | 'powershell', given: string): { readonly keepsWindow: boolean; readonly command: string } {
  if (given === '') return { keepsWindow: true, command: '' };
  if (kind === 'cmd') return { keepsWindow: !/^\/c\b/i.test(given), command: given.replace(/^\/[ck]\s*/i, '') };
  const command = /(?:^|\s)-(?:command|c)\s+(.*)$/is.exec(given)?.[1] ?? '';
  return { keepsWindow: /(?:^|\s)-noexit\b/i.test(given) || (command === '' && !/(?:^|\s)-(?:file|f|encodedcommand|e|ec)\s/i.test(given)), command };
}

function openShell(device: WindowsPC, kind: 'cmd' | 'powershell', session: WindowsShellSession): IShell {
  installDefaultShells();
  return device.runInSessionSync(session, () => ShellFactory.create(kind, {
    device, user: session.user, cwd: session.cwd, extras: { forkFrom: session },
  }));
}

export async function openElevatedLaunch(device: WindowsPC, launch: ElevatedLaunch): Promise<OpenedElevatedLaunch> {
  const kind = CONSOLE_SHELLS[launch.program.toLowerCase()];
  const given = launch.commandArguments.trim();
  if (kind === undefined && given === '') return { output: [] };
  const session = device.openElevatedSession(launch.account);
  try {
    if (kind === undefined) {
      await device.executeCommandInSession(`${launch.program} ${given}`, session);
      return { output: [] };
    }
    const first = firstCommandOf(kind, given);
    if (!first.keepsWindow && first.command === '') {
      await device.executeCommandInSession(`${launch.program} ${given}`, session);
      return { output: [] };
    }
    const childShell = openShell(device, kind, session);
    childShell.activate();
    const output = first.command === '' ? [] : (await childShell.processLine(first.command)).output;
    if (first.keepsWindow) return { output, childShell };
    childShell.deactivate();
    childShell.dispose();
    return { output: [] };
  } finally {
    device.closeShellSession(session);
  }
}
