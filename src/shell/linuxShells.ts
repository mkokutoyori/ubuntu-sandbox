import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { LinuxBashShell } from './adapters/LinuxBashShell';
import { registerPlatformShells } from './platformShells';
import { ShellFactory } from './ShellFactory';

registerPlatformShells(() => {
  ShellFactory.register('bash', (a) => {
    const extras = (a as { extras?: {
      preexistingSession?: LinuxShellSession | null;
      ownsSession?: boolean;
      sshConnection?: string;
      sshClient?: string;
    } }).extras;
    return new LinuxBashShell({
      device: a.device, user: a.user, context: a.context,
      parent: a.parent ?? null,
      connection: a.connection,
      preexistingSession: extras?.preexistingSession ?? null,
      ownsSession: extras?.ownsSession ?? false,
      sshConnection: extras?.sshConnection,
      sshClient: extras?.sshClient,
    });
  });
});
