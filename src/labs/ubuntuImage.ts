import type { Equipment } from '@/network';
import type { LabWorkbench } from './LabWorkbench';

const DEMONSTRATION_ACCOUNTS = ['alice', 'bob', 'carl', 'dave'] as const;

export async function asShippedByUbuntu(bench: LabWorkbench, machine: Equipment, server: boolean): Promise<void> {
  await bench.shell(machine, 'sudo apt purge -y auditd', ...DEMONSTRATION_ACCOUNTS.map((account) => `sudo userdel -r ${account} 2>/dev/null`));
  if (server) await bench.shell(machine, 'sudo systemctl disable --now oracle-ohasd freeradius', 'sudo rm -rf /u01');
}
