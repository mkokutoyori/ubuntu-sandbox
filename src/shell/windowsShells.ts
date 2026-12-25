import { ShellFactory } from './ShellFactory';
import { registerPlatformShells } from './platformShells';
import { WindowsCmdShell } from './adapters/WindowsCmdShell';
import { WindowsPowerShellShell } from './adapters/WindowsPowerShellShell';
import type { WindowsShellSession } from '@/network/devices/windows/shell/WindowsShellSession';

function windowsSessionsOf(request: unknown): { forkFrom: WindowsShellSession | null } {
  const extras = (request as { extras?: { forkFrom?: WindowsShellSession | null } }).extras;
  return { forkFrom: extras?.forkFrom ?? null };
}

registerPlatformShells(() => {
  ShellFactory.register('cmd', (a) => new WindowsCmdShell({
    device: a.device, user: a.user, context: a.context,
    parent: a.parent ?? null, ...windowsSessionsOf(a),
  }));
  ShellFactory.register('powershell', (a) => new WindowsPowerShellShell({
    device: a.device, user: a.user, context: a.context,
    parent: a.parent ?? null, ...windowsSessionsOf(a),
  }));
});
