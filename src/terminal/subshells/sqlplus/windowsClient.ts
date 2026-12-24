import type { Equipment } from '@/network';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { completeWindowsPath } from '@/network/devices/windows/PathCompletion';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';

export function isOracleClientOnly(device: Equipment): boolean {
  return device.getOSType() === 'windows';
}

export function windowsClientIdentity(device: WindowsPC): OsSecurityContext {
  const hostname = device.getHostname();
  return {
    osUser: device.getUserManager().currentUser,
    osGroup: 'Users',
    isDbaGroup: false,
    hostname,
    terminal: hostname,
    program: 'sqlplus.exe',
  };
}

export function windowsClientPaths(device: WindowsPC): (prefix: string) => readonly string[] {
  return (prefix) => completeWindowsPath(device.getFileSystem(), {
    token: prefix,
    cwd: device.getCwd(),
    home: device.getEnvVars().get('USERPROFILE') ?? null,
    directoriesOnly: false,
    style: 'cmd',
  });
}

export function bindWindowsClient(device: WindowsPC, session: SQLPlusSession): void {
  session.setFileIO({
    resolve: (path) => path,
    read: (path) => device.readOracleClientPath(path),
    write: (path, content) => device.writeOracleClientPath(path, content),
  });
}
