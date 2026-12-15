import type { Equipment } from '@/network';
import type { LabWorkbench } from './LabWorkbench';

export async function createOracleOsUser(bench: LabWorkbench, server: Equipment): Promise<void> {
  await bench.shell(
    server,
    'sudo groupadd -g 54321 oinstall',
    'sudo groupadd -g 54322 dba',
    'sudo useradd -u 54321 -g oinstall -G dba -m -s /bin/bash oracle',
  );
}

export async function configureBackupServer(bench: LabWorkbench, server: Equipment, exportPath: string, clients: readonly string[]): Promise<void> {
  await bench.shell(
    server,
    `sudo mkdir -p ${exportPath}`,
    `sudo chown -R oracle:oinstall ${exportPath}`,
    `sudo chmod 775 ${exportPath}`,
  );
  await bench.writeFile(server, '/etc/exports', `${exportPath} ${clients.join(' ')}`);
  await bench.shell(server, 'sudo systemctl start rpcbind', 'sudo systemctl enable --now nfs-kernel-server', 'sudo exportfs -ra');
}

export async function declareBackupShare(bench: LabWorkbench, db: Equipment, server: string, exportPath: string, mountPoint: string): Promise<void> {
  await bench.shell(db, `sudo mkdir -p ${mountPoint}`, `echo "${server}:${exportPath} ${mountPoint} nfs defaults 0 0" | sudo tee -a /etc/fstab`);
}

export async function giveHomeToOracle(bench: LabWorkbench, db: Equipment): Promise<void> {
  await bench.shell(db, 'su - oracle -c \'echo "SELECT instance_name FROM v\\$instance;" | sqlplus -s / as sysdba\'', 'sudo mkdir -p /home/oracle/logs', 'sudo chown -R oracle:oinstall /home/oracle');
}
