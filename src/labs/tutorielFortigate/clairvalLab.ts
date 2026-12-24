import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { EICAR_SIGNATURE } from '@/network/devices/firewall/inspection/ContentInspector';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinux, configureWindows } from '../ecommerceLumiere/hosts';
import { publishWebSite } from '../ecommerceLumiere/services';
import type { CampusLab } from './campus';

export const CLAIRVAL_PROJECT = 'FortiGate de zero a heros - Agence de Clairval';
export const CLAIRVAL_DEVICES = [
  'FGT-CLV', 'R-OPC', 'SITES', 'SW-CLV', 'PC-GUICHET', 'PC-CONSEIL', 'PC-VISITEUR', 'SRV-AD', 'SW-DMZ', 'SRV-RDV', 'SRV-DOC',
] as const;

export const CLAIRVAL = {
  wan: { fortigate: '203.0.113.18', gateway: '203.0.113.17', mask: '255.255.255.252' },
  publicBlock: { network: '192.0.2.8', mask: '255.255.255.248' },
  internet: { gateway: '198.51.100.1', news: '198.51.100.20', bank: '198.51.100.30', prefix: 24 },
  tellers: { gateway: '10.60.10.1', host: '10.60.10.10' },
  advisers: { gateway: '10.60.40.1', host: '10.60.40.10' },
  visitors: { gateway: '10.60.20.1', host: '10.60.20.10' },
  servers: { gateway: '10.60.30.1', directory: '10.60.30.10' },
  dmz: { gateway: '172.16.60.1', booking: '172.16.60.10', documents: '172.16.60.20' },
  prefix: 24,
  domain: { dnsName: 'clairval.lan', base: 'DC=clairval,DC=lan', unit: 'OU=Agence,DC=clairval,DC=lan' },
  administratorPassword: 'Annuaire#Clairval2026',
} as const;

const NEWS_SITE = 'actualites.example.com';
const BANK_SITE = 'banque.example.net';
const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;

async function configureOperator(bench: LabWorkbench, router: Equipment): Promise<void> {
  await bench.shell(
    router,
    'enable', 'configure terminal', 'hostname R-OPC',
    'interface GigabitEthernet0/0', `ip address ${CLAIRVAL.wan.gateway} ${CLAIRVAL.wan.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', `ip address ${CLAIRVAL.internet.gateway} 255.255.255.0`, 'no shutdown', 'exit',
    `ip route ${CLAIRVAL.publicBlock.network} ${CLAIRVAL.publicBlock.mask} ${CLAIRVAL.wan.fortigate}`,
    'end',
  );
}

function siteBlock(name: string, address: string): string {
  return [
    'server {',
    `    listen ${address}:80;`,
    `    listen ${address}:443 ssl;`,
    `    server_name ${name};`,
    `    root /var/www/${name};`,
    '    index index.html;',
    `    ssl_certificate /etc/ssl/certs/${name}.crt;`,
    `    ssl_certificate_key /etc/ssl/private/${name}.key;`,
    '}',
  ].join('\n');
}

async function publishInternetSites(bench: LabWorkbench, server: Equipment): Promise<string> {
  await bench.shell(
    server,
    `sudo ip addr add ${CLAIRVAL.internet.bank}/${CLAIRVAL.internet.prefix} dev eth0`,
    'sudo apt install -y nginx',
    'sudo mkdir -p /etc/ssl/ca',
    'sudo openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout /etc/ssl/ca/ca.key -out /etc/ssl/ca/ca.crt -subj "/CN=Autorite Publique de Test"',
  );
  for (const [name, address, title] of [
    [NEWS_SITE, CLAIRVAL.internet.news, 'Le Journal du Port'], [BANK_SITE, CLAIRVAL.internet.bank, 'Banque en ligne - espace client'],
  ] as const) {
    await bench.shell(server, `sudo mkdir -p /var/www/${name}`);
    await bench.writeFile(server, `/var/www/${name}/index.html`, `<html><body><h1>${title}</h1></body></html>`);
    await bench.writeFile(server, `/etc/ssl/ca/${name}.ext`, `subjectAltName=DNS:${name}`);
    await bench.shell(
      server,
      `sudo openssl req -newkey rsa:2048 -nodes -keyout /etc/ssl/private/${name}.key -out /etc/ssl/ca/${name}.csr -subj "/CN=${name}"`,
      `sudo openssl x509 -req -in /etc/ssl/ca/${name}.csr -CA /etc/ssl/ca/ca.crt -CAkey /etc/ssl/ca/ca.key -CAcreateserial -days 825 -extfile /etc/ssl/ca/${name}.ext -out /etc/ssl/certs/${name}.crt`,
    );
    await bench.writeFile(server, `/etc/nginx/sites-available/${name}.conf`, siteBlock(name, address));
    await bench.shell(server, `sudo ln -s /etc/nginx/sites-available/${name}.conf /etc/nginx/sites-enabled/${name}.conf`);
  }
  await bench.shell(
    server,
    `printf '%s' '${EICAR_SIGNATURE}' | sudo tee /var/www/${NEWS_SITE}/facture.txt >/dev/null`,
    'sudo rm -f /etc/nginx/sites-enabled/default', 'sudo nginx -t', 'sudo systemctl enable nginx', 'sudo systemctl restart nginx',
  );
  return bench.shell(server, 'sudo cat /etc/ssl/ca/ca.crt');
}

async function configureWorkstation(
  bench: LabWorkbench, device: Equipment, address: string, gateway: string, hostname: string, publicAuthority: string,
): Promise<void> {
  await configureLinux(bench, device, address, CLAIRVAL.prefix, gateway, [gateway], hostname);
  await bench.writeFile(device, '/usr/local/share/ca-certificates/autorite-publique.crt', publicAuthority);
  await bench.shell(
    device, 'sudo update-ca-certificates',
    `printf '${CLAIRVAL.internet.news} ${NEWS_SITE}\\n${CLAIRVAL.internet.bank} ${BANK_SITE}\\n' | sudo tee -a /etc/hosts >/dev/null`,
  );
}

async function buildDirectory(bench: LabWorkbench, server: Equipment): Promise<void> {
  const { base, unit, dnsName } = CLAIRVAL.domain;
  await bench.powershell(
    server,
    'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools',
    `Set-LocalUser -Name Administrator -Password ${secure(CLAIRVAL.administratorPassword)}`,
    `Install-ADDSForest -DomainName "${dnsName}" -SafeModeAdministratorPassword ${secure(CLAIRVAL.administratorPassword)} -InstallDns -NoRebootOnCompletion -Force`,
    `New-ADOrganizationalUnit -Name "Agence" -Path "${base}"`,
    `New-ADGroup -Name "GG-Guichet" -GroupScope Global -Path "${unit}"`,
    `New-ADGroup -Name "GG-Conseil" -GroupScope Global -Path "${unit}"`,
    `New-ADUser -Name "Rosalie Menard" -SamAccountName rosalie.menard -Path "${unit}" -AccountPassword ${secure('Guichet#2026')} -Enabled $true`,
    `New-ADUser -Name "Hugo Delmas" -SamAccountName hugo.delmas -Path "${unit}" -AccountPassword ${secure('Conseil#2026')} -Enabled $true`,
    `New-ADUser -Name "svc-fortigate" -SamAccountName svc-fortigate -Path "CN=Users,${base}" -AccountPassword ${secure('Lecture#2026')} -Enabled $true`,
    'Add-ADGroupMember -Identity "GG-Guichet" -Members rosalie.menard',
    'Add-ADGroupMember -Identity "GG-Conseil" -Members hugo.delmas',
  );
}

export async function buildClairvalLab(): Promise<CampusLab> {
  await loadDevicePlatform('firewall-fortinet');
  await loadDevicePlatform('windows-server');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const sites = place('linux-server', 'SITES', 760, 60);
  const operator = place('router-cisco', 'R-OPC', 580, 60);
  const fgt = place('firewall-fortinet', 'FGT-CLV', 400, 160);
  const access = place('switch-cisco', 'SW-CLV', 400, 320);
  const teller = place('linux-pc', 'PC-GUICHET', 120, 460);
  const adviser = place('linux-pc', 'PC-CONSEIL', 280, 460);
  const visitor = place('linux-pc', 'PC-VISITEUR', 440, 460);
  const directory = place('windows-server', 'SRV-AD', 600, 460);
  const dmz = place('switch-generic', 'SW-DMZ', 640, 200);
  const booking = place('linux-server', 'SRV-RDV', 800, 180);
  const documents = place('linux-server', 'SRV-DOC', 800, 300);

  bench.connect(sites, 'eth0', operator, 'GigabitEthernet0/1');
  bench.connect(operator, 'GigabitEthernet0/0', fgt, 'wan1');
  bench.connect(fgt, 'port1', access, 'FastEthernet0/1');
  bench.connect(access, 'FastEthernet0/2', teller, 'eth0');
  bench.connect(access, 'FastEthernet0/3', adviser, 'eth0');
  bench.connect(access, 'FastEthernet0/4', visitor, 'eth0');
  bench.connect(access, 'FastEthernet0/5', directory, 'eth0');
  bench.connect(fgt, 'port2', dmz, 'eth0');
  bench.connect(dmz, 'eth1', booking, 'eth0');
  bench.connect(dmz, 'eth2', documents, 'eth0');

  await configureOperator(bench, operator);
  await bench.shell(access, 'enable', 'configure terminal', 'hostname SW-CLV', 'end');
  await configureLinux(bench, sites, CLAIRVAL.internet.news, CLAIRVAL.internet.prefix, CLAIRVAL.internet.gateway, [], 'sites');
  const publicAuthority = await publishInternetSites(bench, sites);
  await configureWorkstation(bench, teller, CLAIRVAL.tellers.host, CLAIRVAL.tellers.gateway, 'pc-guichet', publicAuthority);
  await configureWorkstation(bench, adviser, CLAIRVAL.advisers.host, CLAIRVAL.advisers.gateway, 'pc-conseil', publicAuthority);
  await configureWorkstation(bench, visitor, CLAIRVAL.visitors.host, CLAIRVAL.visitors.gateway, 'pc-visiteur', publicAuthority);
  await configureLinux(bench, booking, CLAIRVAL.dmz.booking, CLAIRVAL.prefix, CLAIRVAL.dmz.gateway, [], 'srv-rdv');
  await configureLinux(bench, documents, CLAIRVAL.dmz.documents, CLAIRVAL.prefix, CLAIRVAL.dmz.gateway, [], 'srv-doc');
  await publishWebSite(bench, booking, 'Agence de Clairval - prise de rendez-vous');
  await publishWebSite(bench, documents, 'Agence de Clairval - espace documentaire');
  await configureWindows(bench, directory, CLAIRVAL.servers.directory, CLAIRVAL.prefix, CLAIRVAL.servers.gateway, ['127.0.0.1'], 'SRV-AD');
  await buildDirectory(bench, directory);
  return { bench, devices };
}
