import type { TutorialStep } from '@/labs/tutorial/engine';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';
import { fortios as onFortigate, host, ios } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|not found|MUST be set))[\s\S]*$/i;
const RECEIVED = /received, 0% packet loss/;
const LOST = /100% packet loss/;
const NEWS = 'actualites.example.com';
const BANK = 'banque.example.net';

const clv = (id: string, lines: readonly string[] | string, expects: readonly RegExp[] = [ACCEPTED], extra: StepExtra = {}): TutorialStep =>
  onFortigate(id, typeof lines === 'string' ? lines : lines.join('\n'), expects, extra, 'FGT-CLV');
const sw = (id: string, lines: readonly string[], expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  ios(id, lines.join('\n'), expects, extra, 'SW-CLV');
const teller = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep => host(id, 'PC-GUICHET', input, expects, extra);
const adviser = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep => host(id, 'PC-CONSEIL', input, expects, extra);
const visitor = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep => host(id, 'PC-VISITEUR', input, expects, extra);

const vlan = (name: string, id: number, address: string): readonly string[] =>
  [`edit "${name}"`, 'set vdom "root"', 'set interface "port1"', `set vlanid ${id}`, `set ip ${address} 255.255.255.0`, 'set allowaccess ping', 'next'];
const access = (port: string, id: number): readonly string[] =>
  [`interface ${port}`, 'switchport mode access', `switchport access vlan ${id}`, 'exit'];

export const VLAN_STEPS: readonly TutorialStep[] = [
  sw('ch20-switch-avant', ['enable', 'show vlan brief'], [/1\s+default\s+active/]),
  sw('ch20-switch-vlans', ['configure terminal', 'vlan 10', 'name GUICHET', 'exit', 'vlan 20', 'name VISITEURS', 'exit', 'vlan 30', 'name SERVEURS', 'exit', 'vlan 40', 'name CONSEIL', 'exit'], [ACCEPTED]),
  sw('ch20-switch-acces', [...access('FastEthernet0/2', 10), ...access('FastEthernet0/3', 40), ...access('FastEthernet0/4', 20), ...access('FastEthernet0/5', 30)], [ACCEPTED]),
  sw('ch20-switch-trunk', ['interface FastEthernet0/1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk allowed vlan 10,20,30,40', 'end', 'write memory'], [ACCEPTED]),
  sw('ch20-switch-verif', ['show vlan brief', 'show interfaces trunk'], [/10\s+GUICHET\s+active\s+Fa0\/2/, /Fa0\/1\s+on\s+802\.1q\s+trunking/]),
  clv('ch20-base', [
    'config system global', 'set hostname FGT-CLV', 'end',
    'config system interface',
    'edit "port1"', 'set ip 0.0.0.0 0.0.0.0', 'unset allowaccess', 'next',
    'edit "wan1"', 'set mode static', 'set ip 203.0.113.18 255.255.255.252', 'set allowaccess ping', 'next',
    'edit "port2"', 'set alias "DMZ"', 'set mode static', 'set ip 172.16.60.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config router static', 'edit 1', 'set gateway 203.0.113.17', 'set device "wan1"', 'next', 'end',
  ]),
  clv('ch20-vlans', ['config system interface', ...vlan('VLAN-GUICHET', 10, '10.60.10.1'), ...vlan('VLAN-VISITEURS', 20, '10.60.20.1'),
    ...vlan('VLAN-SERVEURS', 30, '10.60.30.1'), ...vlan('VLAN-CONSEIL', 40, '10.60.40.1'), 'end']),
  clv('ch20-routes', 'get router info routing-table connected', [/10\.60\.10\.0\/24 is directly connected, VLAN-GUICHET/]),
  teller('ch20-ping-passerelle', 'ping -c 2 10.60.10.1', [RECEIVED]),
  teller('ch20-ping-refuse', 'ping -c 2 10.60.40.10', [LOST]),
  clv('ch20-zone', ['config system zone', 'edit "AGENTS"', 'set intrazone deny', 'set interface "VLAN-GUICHET" "VLAN-CONSEIL"', 'next', 'end', 'show system zone'], [/set interface "VLAN-GUICHET" "VLAN-CONSEIL"/]),
  clv('ch20-politiques', [
    'config firewall policy',
    'edit 1', 'set name "Agents-vers-Internet"', 'set srcintf "AGENTS"', 'set dstintf "wan1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"',
    'set schedule "always"', 'set action accept', 'set nat enable', 'set logtraffic all', 'next',
    'edit 2', 'set name "Visiteurs-vers-Internet"', 'set srcintf "VLAN-VISITEURS"', 'set dstintf "wan1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "HTTP" "HTTPS"',
    'set schedule "always"', 'set action accept', 'set nat enable', 'set logtraffic all', 'next', 'end',
  ]),
  teller('ch20-guichet-sort', `curl -sS -m 5 http://${NEWS}/`, [/Le Journal du Port/]),
  adviser('ch20-conseil-sort', `curl -sS -m 5 http://${NEWS}/`, [/Le Journal du Port/]),
  visitor('ch20-visiteur-sort', `curl -sS -m 5 http://${NEWS}/\nping -c 2 10.60.30.10`, [/Le Journal du Port/, LOST]),
  teller('ch20-intrazone-refuse', 'ping -c 2 10.60.40.10', [LOST]),
  clv('ch20-intrazone-allow', ['config system zone', 'edit "AGENTS"', 'set intrazone allow', 'next', 'end']),
  teller('ch20-intrazone-passe', 'ping -c 2 10.60.40.10', [RECEIVED]),
  clv('ch20-intrazone-session', ['diagnose sys session filter clear', 'diagnose sys session filter dst 10.60.40.10', 'diagnose sys session list'], [/policy_id=0 /], { head: 0, tail: 17 }),
  clv('ch20-intrazone-deny', ['config system zone', 'edit "AGENTS"', 'set intrazone deny', 'next', 'end', 'diagnose sys session clear']),
  teller('ch20-intrazone-referme', 'ping -c 2 10.60.40.10', [LOST]),
];

const DIRECTORY = 'DC=clairval,DC=lan';
const group = (name: string, directoryGroup: string): readonly string[] =>
  [`edit "${name}"`, 'set member "AD-CLAIRVAL"', 'config match', 'edit 1', 'set server-name "AD-CLAIRVAL"', `set group-name "CN=${directoryGroup},OU=Agence,${DIRECTORY}"`, 'next', 'end', 'next'];
const login = (gateway: string, user: string, password: string): string =>
  `curl -sS -m 5 --data-urlencode "username=${user}" --data-urlencode "password=${password}" http://${gateway}:1000/fgtauth`;

export const USER_STEPS: readonly TutorialStep[] = [
  clv('ch21-local', ['config user local', 'edit "stagiaire"', 'set type password', 'set passwd "Accueil#2026"', 'next', 'end',
    'config user group', 'edit "GRP-Stagiaires"', 'set member "stagiaire"', 'next', 'end', 'show user group GRP-Stagiaires'], [/set member "stagiaire"/]),
  clv('ch21-ldap', ['config user ldap', 'edit "AD-CLAIRVAL"', 'set server "10.60.30.10"', 'set cnid "sAMAccountName"', `set dn "${DIRECTORY}"`, 'set type regular',
    `set username "CN=svc-fortigate,CN=Users,${DIRECTORY}"`, 'set password "Lecture#2026"', 'next', 'end']),
  clv('ch21-test-ok', 'diagnose test authserver ldap AD-CLAIRVAL rosalie.menard Guichet#2026', [/succeeded!/, /CN=GG-Guichet,OU=Agence/]),
  clv('ch21-test-ko', 'diagnose test authserver ldap AD-CLAIRVAL rosalie.menard Printemps2026', [/failed!/]),
  clv('ch21-ldaps', ['config user ldap', 'edit "AD-CLAIRVAL"', 'set secure ldaps', 'next', 'end', 'diagnose test authserver ldap AD-CLAIRVAL rosalie.menard Guichet#2026'],
    [/port is set to default 636\./, /succeeded!/]),
  clv('ch21-groupes', ['config user group', ...group('GRP-Guichet', 'GG-Guichet'), ...group('GRP-Conseil', 'GG-Conseil'), 'end']),
  clv('ch21-politique', ['config firewall policy', 'edit 1', 'set groups "GRP-Guichet"', 'next', 'end', 'config user setting', 'set auth-timeout 480', 'end', 'show firewall policy 1'], [/set groups "GRP-Guichet"/]),
  teller('ch21-redirection', `curl -sS -m 5 -i http://${NEWS}/`, [/303 See Other/, /Location: http:\/\/10\.60\.10\.1:1000\/fgtauth/]),
  teller('ch21-mauvais', login('10.60.10.1', 'rosalie.menard', 'Printemps2026'), [/Authentication failed/]),
  teller('ch21-bon', `${login('10.60.10.1', 'rosalie.menard', 'Guichet#2026')}\ncurl -sS -m 5 http://${NEWS}/`, [/Welcome, rosalie\.menard/, /Le Journal du Port/]),
  adviser('ch21-hors-groupe', `${login('10.60.40.1', 'hugo.delmas', 'Conseil#2026')}\ncurl -sS -m 5 http://${NEWS}/; echo "[code=$?]"`, [/Welcome, hugo\.delmas/], { forbids: [/Le Journal du Port/] }),
  clv('ch21-liste', 'diagnose firewall auth list', [/10\.60\.10\.10, rosalie\.menard/, /group_name: GRP-Guichet/, /10\.60\.40\.10, hugo\.delmas/]),
  clv('ch21-politique-deux', ['config firewall policy', 'edit 1', 'set groups "GRP-Guichet" "GRP-Conseil" "GRP-Stagiaires"', 'next', 'end']),
  adviser('ch21-conseil', `${login('10.60.40.1', 'hugo.delmas', 'Conseil#2026')}\ncurl -sS -m 5 http://${NEWS}/`, [/Welcome, hugo\.delmas/, /Le Journal du Port/]),
  clv('ch21-journal-auth', ['execute log filter reset', 'execute log filter category 1', 'execute log filter field subtype user', 'execute log display'],
    [/logid="0102043009"[^\n]*user="rosalie\.menard"[^\n]*status="failure"/, /logid="0102043008"[^\n]*user="rosalie\.menard"[^\n]*status="success"/]),
  teller('ch21-guichet-encore', `curl -sS -m 5 http://${NEWS}/`, [/Le Journal du Port/]),
  clv('ch21-journal-trafic', ['execute log filter reset', 'execute log filter category 0', 'execute log filter field user "rosalie.menard"', 'execute log display'], [/user="rosalie\.menard"[^\n]*action="close"/], { advanceMs: 130_000, head: 4, tail: 1 }),
];

export const NAT_STEPS: readonly TutorialStep[] = [
  host('ch22-avant', 'SITES', 'tail -n 1 /var/log/nginx/access.log', [/^203\.0\.113\.18 /m]),
  clv('ch22-pool', ['config firewall ippool', 'edit "SORTIE-AGENTS"', 'set type overload', 'set startip 192.0.2.10', 'set endip 192.0.2.11', 'next', 'end',
    'config firewall policy', 'edit 1', 'set ippool enable', 'set poolname "SORTIE-AGENTS"', 'next', 'end', 'show firewall ippool'], [/set startip 192\.0\.2\.10/]),
  teller('ch22-sortie', `curl -sS -m 5 http://${NEWS}/`, [/Le Journal du Port/]),
  host('ch22-apres', 'SITES', 'tail -n 1 /var/log/nginx/access.log', [/^192\.0\.2\.10 /m]),
  clv('ch22-vips', [
    'config firewall vip',
    'edit "VIP-RDV"', 'set extip 192.0.2.9', 'set mappedip "172.16.60.10"', 'set extintf "any"', 'set portforward enable', 'set protocol tcp', 'set extport 80', 'set mappedport 80', 'next',
    'edit "VIP-DOC"', 'set extip 192.0.2.9', 'set mappedip "172.16.60.20"', 'set extintf "any"', 'set portforward enable', 'set protocol tcp', 'set extport 8080', 'set mappedport 80', 'next', 'end',
    'config firewall vipgrp', 'edit "SERVICES-PUBLIES"', 'set interface "any"', 'set member "VIP-RDV" "VIP-DOC"', 'next', 'end',
    'show firewall vipgrp',
  ], [/set member "VIP-RDV" "VIP-DOC"/]),
  clv('ch22-politique', ['config firewall policy', 'edit 10', 'set name "Internet-vers-DMZ"', 'set srcintf "wan1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "SERVICES-PUBLIES"',
    'set service "HTTP"', 'set schedule "always"', 'set action accept', 'set logtraffic all', 'next', 'end']),
  host('ch22-publie', 'SITES', 'curl -sS -m 5 http://192.0.2.9/\ncurl -sS -m 5 http://192.0.2.9:8080/', [/prise de rendez-vous/, /espace documentaire/]),
  teller('ch22-epingle-refus', 'curl -sS -m 5 http://192.0.2.9/; echo "[code=$?]"', [/\[code=28\]/]),
  clv('ch22-epingle', ['config firewall policy', 'edit 11', 'set name "Agents-vers-site-public"', 'set srcintf "AGENTS"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "VIP-RDV"',
    'set service "HTTP"', 'set schedule "always"', 'set action accept', 'set logtraffic all', 'next', 'end']),
  teller('ch22-epingle-passe', 'curl -sS -m 5 http://192.0.2.9/', [/prise de rendez-vous/]),
  clv('ch22-session', ['diagnose sys session filter clear', 'diagnose sys session filter src 10.60.10.10', 'diagnose sys session filter dst 192.0.2.9', 'diagnose sys session list'], [/act=dnat 10\.60\.10\.10:\d+->192\.0\.2\.9:80\(172\.16\.60\.10:80\)/]),
];

const issuerOf = (site: string): string => `curl -sSv -m 5 https://${site}/ 2>&1 | grep -E "subject:|issuer:|problem|<h1>"`;

export const SSL_STEPS: readonly TutorialStep[] = [
  teller('ch23-login', login('10.60.10.1', 'rosalie.menard', 'Guichet#2026'), [/Welcome, rosalie\.menard/]),
  clv('ch23-antivirus', ['config antivirus profile', 'edit "AV-Clairval"', 'set feature-set proxy', 'config http', 'set av-scan block', 'end', 'next', 'end',
    'config firewall policy', 'edit 1', 'set utm-status enable', 'set inspection-mode proxy', 'set av-profile "AV-Clairval"', 'set ssl-ssh-profile "certificate-inspection"', 'next', 'end']),
  teller('ch23-http-bloque', `curl -sS -m 5 http://${NEWS}/facture.txt`, [/High Security Alert/]),
  teller('ch23-https-passe', `curl -sS -m 5 https://${NEWS}/facture.txt`, [/EICAR-STANDARD-ANTIVIRUS-TEST-FILE/]),
  teller('ch23-emetteur-avant', issuerOf(NEWS), [/issuer: CN=Autorite Publique de Test/]),
  host('ch23-tftp-sites', 'SITES', 'apt install -y tftpd-hpa\ncp /etc/ssl/ca/ca.crt /srv/tftp/autorite-publique.cer', [/Setting up tftpd-hpa/]),
  clv('ch23-importer-ca', ['execute vpn certificate ca import tftp autorite-publique.cer 198.51.100.20', 'show vpn certificate ca'], [/edit "CA_Cert_1"/, /BEGIN CERTIFICATE/], { head: 6, tail: 4 }),
  clv('ch23-profil', ['config firewall ssl-ssh-profile', 'edit "INSPECTION-Clairval"', 'set comment "Dechiffrement du web des agents"', 'set caname "Fortinet_CA_SSL"',
    'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end',
    'config firewall policy', 'edit 1', 'set ssl-ssh-profile "INSPECTION-Clairval"', 'next', 'end']),
  teller('ch23-alerte', `curl -sS -m 5 https://${NEWS}/`, [/SSL certificate problem/]),
  teller('ch23-tftp-guichet', "apt install -y tftpd-hpa\nsed -i 's/--secure/--secure --create/' /etc/default/tftpd-hpa\nsystemctl restart tftpd-hpa\nchmod 777 /srv/tftp", [/Setting up tftpd-hpa/], { head: 0, tail: 2 }),
  clv('ch23-exporter', 'execute vpn certificate local export tftp Fortinet_CA_SSL cer fortinet-ca.cer 10.60.10.10'),
  teller('ch23-installer', 'openssl x509 -in /srv/tftp/fortinet-ca.cer -noout -subject\ncp /srv/tftp/fortinet-ca.cer /usr/local/share/ca-certificates/fortinet-ca.crt\nupdate-ca-certificates',
    [/CN = FortiGate CA/, /1 added/]),
  teller('ch23-emetteur-apres', issuerOf(NEWS), [/issuer: .*CN=FortiGate CA/, /Le Journal du Port/]),
  teller('ch23-https-bloque', `curl -sS -m 5 https://${NEWS}/facture.txt`, [/High Security Alert/], { forbids: [/EICAR-STANDARD-ANTIVIRUS-TEST-FILE/] }),
  clv('ch23-journal', ['execute log filter reset', 'execute log filter category 2', 'execute log display'], [/service="HTTPS"[^\n]*virus="EICAR_TEST_FILE"/]),
  teller('ch23-banque-avant', issuerOf(BANK), [/issuer: .*CN=FortiGate CA/]),
  clv('ch23-exemption', ['config firewall address', 'edit "BANQUE-EN-LIGNE"', 'set subnet 198.51.100.30 255.255.255.255', 'next', 'end',
    'config firewall ssl-ssh-profile', 'edit "INSPECTION-Clairval"', 'config ssl-exempt', 'edit 1', 'set type address', 'set address "BANQUE-EN-LIGNE"', 'next', 'end', 'next', 'end',
    'show firewall ssl-ssh-profile INSPECTION-Clairval'], [/set address "BANQUE-EN-LIGNE"/]),
  teller('ch23-banque-apres', issuerOf(BANK), [/issuer: CN=Autorite Publique de Test/, /espace client/]),
  teller('ch23-temoin', issuerOf(NEWS), [/issuer: .*CN=FortiGate CA/]),
];

const sshBanner = (port: number): string => `nc -w 2 198.51.100.20 ${port} | head -n 1; echo "[fin]"`;

export const IPS_STEPS: readonly TutorialStep[] = [
  clv('ch24-signature', ['config ips custom', 'edit "Clairval.Lecture.Passwd"',
    `set signature 'F-SBID( --name "Clairval.Lecture.Passwd"; --protocol tcp; --service HTTP; --flow from_client; --pattern "/etc/passwd"; --context uri; --no_case; --severity high; )'`,
    'set action block', 'next', 'end']),
  clv('ch24-capteur', ['config ips sensor', 'edit "IPS-Publication"', 'set comment "Protege les serveurs publies"', 'config entries', 'edit 1', 'set severity high critical', 'set status enable', 'set action block', 'next', 'end', 'next', 'end',
    'show ips sensor IPS-Publication'], [/set severity high critical/]),
  clv('ch24-politique-ips', ['config firewall policy', 'edit 10', 'set utm-status enable', 'set inspection-mode flow', 'set ips-sensor "IPS-Publication"', 'next', 'end']),
  host('ch24-attaque', 'SITES', 'curl -sS -m 5 "http://192.0.2.9/lire?fichier=../../etc/passwd"; echo "[code=$?]"', [/\[code=28\]/]),
  host('ch24-temoin', 'SITES', 'curl -sS -m 5 http://192.0.2.9/', [/prise de rendez-vous/]),
  clv('ch24-journal-ips', ['execute log filter reset', 'execute log filter category 4', 'execute log display'], [/attack="Clairval\.Lecture\.Passwd"/, /action="dropped"/]),
  host('ch24-ssh-cache', 'SITES', 'printf "Port 22\\nPort 8443\\n" >> /etc/ssh/sshd_config\nsystemctl restart ssh\nss -ltn | grep -E ":(22|8443) "', [/:8443/]),
  teller('ch24-ssh-passe', sshBanner(8443), [/^SSH-2\.0-OpenSSH/m]),
  clv('ch24-applications', ['config application list', 'edit "APPLIS-Agents"', 'set comment "Pas de SSH depuis les postes"', 'config entries', 'edit 1', 'set application 16060', 'set action block', 'next', 'end', 'next', 'end',
    'config firewall policy', 'edit 1', 'set application-list "APPLIS-Agents"', 'next', 'end', 'show application list APPLIS-Agents'], [/set application 16060/]),
  teller('ch24-ssh-bloque', `${sshBanner(22)}\n${sshBanner(8443)}`, [/^\[fin\]$/m], { forbids: [/SSH-2\.0/] }),
  teller('ch24-web-temoin', `curl -sS -m 5 https://${NEWS}/`, [/Le Journal du Port/]),
  clv('ch24-journal-app', ['execute log filter reset', 'execute log filter category 10', 'execute log display'], [/dstport=8443[^\n]*app="SSH"/]),
  clv('ch24-services', ['config firewall policy', 'edit 1', 'set service "HTTP" "HTTPS"', 'next', 'end', 'show firewall policy 1'], [/set service "HTTP" "HTTPS"/]),
];

export const CLAIRVAL_TP_STEPS: readonly TutorialStep[] = [
  teller('tp5-login-guichet', login('10.60.10.1', 'rosalie.menard', 'Guichet#2026'), [/Welcome, rosalie\.menard/]),
  adviser('tp5-login-conseil', login('10.60.40.1', 'hugo.delmas', 'Conseil#2026'), [/Welcome, hugo\.delmas/]),
  clv('tp5-documents', ['config firewall address', 'edit "SRV-DOC"', 'set subnet 172.16.60.20 255.255.255.255', 'next', 'end', 'config firewall policy', 'edit 20', 'set name "Guichet-vers-Documents"', 'set srcintf "AGENTS"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "SRV-DOC"',
    'set service "HTTP"', 'set groups "GRP-Guichet"', 'set schedule "always"', 'set action accept', 'set logtraffic all', 'next', 'end']),
  teller('tp5-guichet', 'curl -sS -m 5 http://172.16.60.20/', [/espace documentaire/]),
  adviser('tp5-conseil', 'curl -sS -m 5 http://172.16.60.20/; echo "[code=$?]"', [/\[code=/], { forbids: [/espace documentaire/] }),
  visitor('tp5-visiteur', 'curl -sS -m 5 http://172.16.60.20/; echo "[code=$?]"', [/\[code=28\]/]),
  clv('tp5-visiteurs-filtre', ['config firewall policy', 'edit 2', 'set utm-status enable', 'set inspection-mode proxy', 'set av-profile "AV-Clairval"', 'set application-list "APPLIS-Agents"', 'set ssl-ssh-profile "certificate-inspection"', 'next', 'end']),
  visitor('tp5-visiteur-virus', `curl -sS -m 5 http://${NEWS}/facture.txt`, [/High Security Alert/]),
  visitor('tp5-visiteur-certificat', issuerOf(NEWS), [/issuer: CN=Autorite Publique de Test/]),
  clv('tp5-bilan', ['show firewall policy'], [/edit 20/, /set groups "GRP-Guichet" "GRP-Conseil"/]),
];
