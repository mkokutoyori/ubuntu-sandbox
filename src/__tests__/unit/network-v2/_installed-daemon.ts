import type { LinuxCommandExecutor } from '@/network/devices/linux/LinuxCommandExecutor';

export function installDaemon(exec: LinuxCommandExecutor, name: string): void {
  const path = `/usr/bin/${name}`;
  exec.vfs.writeFile(path, '\x7fELF', 0, 0, 0o022);
  exec.vfs.chmod(path, 0o755);
}
