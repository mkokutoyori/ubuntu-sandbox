import type { WindowsPC } from '@/network/devices/WindowsPC';
import { OPENSSH_SERVER_CAPABILITY } from '@/network/devices/windows/openSshCapabilities';
import type { LabWorkbench } from './LabWorkbench';

export async function installOpenSshServer(bench: LabWorkbench, machine: WindowsPC): Promise<void> {
  const usual = machine.getUserManager().currentUser;
  machine.setCurrentUser('Administrator');
  await bench.powershell(machine,
    `Add-WindowsCapability -Online -Name ${OPENSSH_SERVER_CAPABILITY}`,
    'Set-Service sshd -StartupType Automatic',
    'Start-Service sshd');
  machine.setCurrentUser(usual);
}
