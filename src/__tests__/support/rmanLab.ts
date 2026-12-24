import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { strayTerminatorOffset } from '@/database/oracle/commands/SQLPlusSession';

export interface RmanLab {
  readonly prod: LinuxServer;
  readonly dr: LinuxServer;
  readonly router: CiscoRouter;
  readonly firewall: FortiGate;
  readonly prodIp: string;
  readonly drIp: string;
  sh(device: LinuxServer, command: string): string;
  sql(device: LinuxServer, statement: string): string;
  rman(device: LinuxServer, script: string): string;
}

export const RMAN_LAB_PROD_IP = '10.10.10.10';
export const RMAN_LAB_DR_IP   = '10.10.20.20';
export const RMAN_LAB_SECOND_DR_IP = '10.10.40.40';

async function run(device: { executeCommand(c: string): Promise<string> }, lines: string[]): Promise<string> {
  let out = '';
  for (const line of lines) out = await device.executeCommand(line);
  return out;
}

export async function buildRmanLab(): Promise<RmanLab> {
  const prod     = new LinuxServer('linux-server', 'ORA-PROD', -300, 0);
  const dr       = new LinuxServer('linux-server', 'ORA-DR', 300, 0);
  const router   = new CiscoRouter('R-CORE');
  const firewall = new FortiGate('firewall-fortinet', 'FGT-DC', 0, 0);

  new Cable('lan-prod').connect(prod.getPort('eth0')!, router.getPort('GigabitEthernet0/0')!);
  new Cable('transit').connect(router.getPort('GigabitEthernet0/1')!, firewall.getPort('port1')!);
  new Cable('lan-dr').connect(firewall.getPort('port2')!, dr.getPort('eth0')!);

  router.getPort('GigabitEthernet0/0')!
    .configureIP(new IPAddress('10.10.10.1'), new SubnetMask('255.255.255.0'));
  router.getPort('GigabitEthernet0/1')!
    .configureIP(new IPAddress('10.10.30.1'), new SubnetMask('255.255.255.0'));
  await run(router, [
    'enable', 'configure terminal',
    'ip route 10.10.20.0 255.255.255.0 10.10.30.2',
    'end',
  ]);

  await run(firewall, [
    'config system interface',
    'edit port1', 'set mode static', 'set ip 10.10.30.2 255.255.255.0',
    'set allowaccess ping', 'next',
    'edit port2', 'set mode static', 'set ip 10.10.20.1 255.255.255.0',
    'set allowaccess ping', 'next', 'end',
    'config router static',
    'edit 1', 'set dst 10.10.10.0 255.255.255.0', 'set gateway 10.10.30.1',
    'set device "port1"', 'next', 'end',
    'config firewall policy',
    'edit 1',
    'set srcintf "port1"', 'set dstintf "port2"',
    'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"',
    'next',
    'edit 2',
    'set srcintf "port2"', 'set dstintf "port1"',
    'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"',
    'next', 'end',
  ]);

  const sh = (device: LinuxServer, command: string): string =>
    device.executeShellCommandSync(command);

  sh(prod, `ip addr add ${RMAN_LAB_PROD_IP}/24 dev eth0`);
  sh(prod, 'ip link set eth0 up');
  sh(prod, 'ip route add default via 10.10.10.1');
  sh(dr, `ip addr add ${RMAN_LAB_DR_IP}/24 dev eth0`);
  sh(dr, 'ip link set eth0 up');
  sh(dr, 'ip route add default via 10.10.20.1');

  SqlPlusSubShell.create(prod, ['/', 'as', 'sysdba']).subShell.dispose();
  SqlPlusSubShell.create(dr, ['/', 'as', 'sysdba']).subShell.dispose();

  const sql = (device: LinuxServer, statement: string): string => {
    const session = SqlPlusSubShell.create(device, ['/', 'as', 'sysdba']).subShell;
    const lines: string[] = [];
    for (let rest = statement.trim(); rest !== ''; ) {
      const offset = strayTerminatorOffset(rest);
      lines.push(offset === null ? rest : rest.slice(0, offset + 1));
      rest = offset === null ? '' : rest.slice(offset + 1).trim();
    }
    const out = lines.map(line => session.processLine(line).output.join('\n')).join('\n').trim();
    session.dispose();
    return out;
  };

  const rman = (device: LinuxServer, script: string): string =>
    sh(device, `echo "${script}" | rman`);

  return {
    prod, dr, router, firewall,
    prodIp: RMAN_LAB_PROD_IP, drIp: RMAN_LAB_DR_IP,
    sh, sql, rman,
  };
}

export function addStandbyRedoLogs(lab: RmanLab): void {
  for (const device of [lab.prod, lab.dr]) {
    lab.sql(device, "ALTER DATABASE ADD STANDBY LOGFILE GROUP 11 ('/u01/app/oracle/oradata/ORCL/srl11.log') SIZE 50M;");
  }
}

export function prepareBrokers(lab: RmanLab, standbyName = 'ORCL_STB'): void {
  lab.sql(lab.dr, `ALTER SYSTEM SET db_unique_name='${standbyName}' SCOPE=SPFILE;`);
  lab.sql(lab.dr, 'ALTER SYSTEM SET dg_broker_start=TRUE SCOPE=SPFILE;');
  lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
}

export async function addSecondStandby(lab: RmanLab): Promise<LinuxServer> {
  const second = new LinuxServer('linux-server', 'ORA-DR2', 300, 200);
  new Cable('lan-dr2').connect(lab.firewall.getPort('port3')!, second.getPort('eth0')!);
  await run(lab.firewall, [
    'config system interface',
    'edit port3', 'set mode static', 'set ip 10.10.40.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall policy',
    'edit 3', 'set srcintf "any"', 'set dstintf "port3"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'next',
    'edit 4', 'set srcintf "port3"', 'set dstintf "any"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end',
  ]);
  await run(lab.router, ['enable', 'configure terminal', 'ip route 10.10.40.0 255.255.255.0 10.10.30.2', 'end']);
  lab.sh(second, `ip addr add ${RMAN_LAB_SECOND_DR_IP}/24 dev eth0`);
  lab.sh(second, 'ip link set eth0 up');
  lab.sh(second, 'ip route add default via 10.10.40.1');
  SqlPlusSubShell.create(second, ['/', 'as', 'sysdba']).subShell.dispose();
  lab.sql(second, "ALTER SYSTEM SET db_unique_name='ORCL_STB2' SCOPE=SPFILE;");
  lab.sql(second, 'ALTER SYSTEM SET dg_broker_start=TRUE SCOPE=SPFILE;');
  lab.sql(second, 'SHUTDOWN IMMEDIATE;');
  lab.sql(second, 'STARTUP NOMOUNT;');
  lab.sh(lab.prod, `rman target / <<'EOF'\nCONNECT AUXILIARY sys/oracle@${RMAN_LAB_SECOND_DR_IP}:1521/ORCL;\nDUPLICATE TARGET DATABASE FOR STANDBY FROM ACTIVE DATABASE DORECOVER NOFILENAMECHECK;\nEOF`);
  lab.sql(second, "ALTER DATABASE ADD STANDBY LOGFILE GROUP 11 ('/u01/app/oracle/oradata/ORCL/srl11.log') SIZE 50M;");
  return second;
}
