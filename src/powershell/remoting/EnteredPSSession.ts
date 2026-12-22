import type { WinRmRunspace } from '@/network/devices/windows/server/winrm/WinRmClient';

export interface EnteredPSSession {
  readonly computerName: string;
  readonly user: string;
  readonly runspace: WinRmRunspace;
  readonly keepOpen: boolean;
}
