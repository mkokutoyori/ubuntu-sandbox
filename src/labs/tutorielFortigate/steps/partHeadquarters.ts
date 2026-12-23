import type { TutorialStep } from '@/labs/tutorial/engine';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';
import { fortios, host, ios } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|Invalid input|not found))[\s\S]*$/i;
const RECEIVED = /received, 0% packet loss/;
const LOST = /100% packet loss/;
const SETTLE_MS = 3_000;
const SESSION_MS = 150_000;
const OUTSIDE_V6 = '2001:db8:cafe::50';
const PUBLIC_V6 = '2001:db8:70:20::10';
const OUTSIDE = '198.51.100.50';

const hq = (id: string, lines: readonly string[] | string, expects: readonly RegExp[] = [ACCEPTED], extra: StepExtra = {}): TutorialStep =>
  fortios(id, typeof lines === 'string' ? lines : lines.join('\n'), expects, extra, 'FGT-SRG');
const desk = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep => host(id, 'PC-SRG', input, expects, extra);
const outside = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep => host(id, 'EXTERNE', input, expects, extra);
const monitor = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep => host(id, 'SRV-SUP', input, expects, extra);

const addressed = (iface: string, address: string, mask: string, access: string): readonly string[] =>
  [`edit "${iface}"`, 'set mode static', `set ip ${address} ${mask}`, `set allowaccess ${access}`, 'next'];

const webFrom = (address: string): string => `curl -s -m 5 "http://${address}/"; echo "[code=$?]"`;

export const IPV6_STEPS: readonly TutorialStep[] = [
  hq('ch27-base', ['config system global', 'set hostname FGT-SRG', 'end', 'config system interface',
    ...addressed('wan1', '198.18.10.2', '255.255.255.252', 'ping'), ...addressed('wan2', '198.18.20.2', '255.255.255.252', 'ping'),
    ...addressed('port1', '10.70.10.1', '255.255.255.0', 'ping https ssh snmp'), ...addressed('port2', '203.0.113.1', '255.255.255.128', 'ping'), 'end']),
  hq('ch27-lien', ['config system interface', 'edit "wan1"', 'config ipv6', 'set ip6-address 2001:db8:f1::2/64', 'set ip6-allowaccess ping', 'end', 'next', 'end',
    'execute ping6 2001:db8:f1::1'], [/bytes from 2001:db8:f1::1/], { advanceMs: SETTLE_MS }),
  desk('ch27-poste-avant', 'ip -6 addr show dev eth0', [/inet6 fe80::/], { forbids: [/2001:db8:70:10:/] }),
  hq('ch27-annonce', ['config system interface', 'edit "port1"', 'config ipv6', 'set ip6-address 2001:db8:70:10::1/64', 'set ip6-allowaccess ping', 'set ip6-send-adv enable',
    'config ip6-prefix-list', 'edit 2001:db8:70:10::/64', 'next', 'end', 'end', 'next', 'end'], [ACCEPTED], { advanceMs: SETTLE_MS }),
  desk('ch27-poste-apres', 'ip -6 addr show dev eth0\nip -6 route', [/inet6 2001:db8:70:10:/, /default via fe80::/],
    { capture: { PC_V6: /inet6 (2001:db8:70:10:[0-9a-f:]+)\/64/ }, advanceMs: SETTLE_MS }),
  hq('ch27-voisins', 'diagnose ipv6 neighbor-cache list', [ACCEPTED]),
  hq('ch27-route', ['config router static6', 'edit 1', 'set gateway 2001:db8:f1::1', 'set device "wan1"', 'next', 'end', 'get router info6 routing-table'], [/S\*\s+::\/0 \[10\/0\] via 2001:db8:f1::1, wan1/]),
  desk('ch27-ferme', `ping -c 2 ${OUTSIDE_V6}`, [LOST]),
  hq('ch27-politique', ['config firewall address6', 'edit "LAN-SIEGE-V6"', 'set ip6 2001:db8:70:10::/64', 'next', 'end',
    'config firewall policy', 'edit 1', 'set name "Siege-vers-Internet-v6"', 'set srcintf "port1"', 'set dstintf "wan1"', 'set srcaddr6 "LAN-SIEGE-V6"', 'set dstaddr6 "all"',
    'set service "HTTP" "HTTPS" "DNS" "PING6"', 'set schedule "always"', 'set action accept', 'set logtraffic all', 'next', 'end']),
  desk('ch27-sortie', `ping -c 2 ${OUTSIDE_V6}\ncurl -s -m 5 "http://[${OUTSIDE_V6}]/"`, [RECEIVED, /Un site sur Internet/]),
  outside('ch27-vu-de-dehors', 'tail -n 1 /var/log/nginx/access.log', [/^2001:db8:70:10:/m]),
  outside('ch27-entree-refusee', 'ping -c 2 $PC_V6', [LOST]),
  hq('ch27-journal', ['execute log filter reset', 'execute log filter category traffic', 'execute log display'], [/srcip=2001:db8:70:10:\S+ .*policyname="Siege-vers-Internet-v6" service="HTTP"/]),
  hq('ch27-dmz', ['config system interface', 'edit "port2"', 'config ipv6', 'set ip6-address 2001:db8:70:20::1/64', 'set ip6-allowaccess ping', 'end', 'next', 'end']),
  host('ch27-serveur', 'SRV-PUB', `ip -6 addr add ${PUBLIC_V6}/64 dev eth0\nip -6 route add default via 2001:db8:70:20::1\nping -c 2 2001:db8:70:20::1`, [RECEIVED], { advanceMs: SETTLE_MS }),
  hq('ch27-publier', ['config firewall address6', 'edit "SRV-PUBLIC-V6"', `set ip6 ${PUBLIC_V6}/128`, 'next', 'end',
    'config firewall policy', 'edit 2', 'set name "Internet-vers-Public-v6"', 'set srcintf "wan1"', 'set dstintf "port2"', 'set srcaddr6 "all"', 'set dstaddr6 "SRV-PUBLIC-V6"',
    'set service "HTTP" "HTTPS"', 'set schedule "always"', 'set action accept', 'set logtraffic all', 'next', 'end']),
  outside('ch27-publie', `curl -s -m 5 "http://[${PUBLIC_V6}]/"\nnc -w 2 -z ${PUBLIC_V6} 22; echo "[code=$?]"`, [/site public/, /\[code=1\]/]),
];

const neighbor = (address: string, ...settings: readonly string[]): readonly string[] => [`edit "${address}"`, ...settings, 'next'];
const NORTH = '198.18.10.1';
const SOUTH = '198.18.20.1';

export const BGP_STEPS: readonly TutorialStep[] = [
  desk('ch28-ferme', `ping -c 2 ${OUTSIDE}`, [LOST]),
  hq('ch28-bgp', ['config router bgp', 'set as 64500', 'set router-id 198.18.10.2', 'set keepalive-timer 10', 'set holdtime-timer 30', 'config neighbor',
    ...neighbor(NORTH, 'set remote-as 64501', 'set description "Operateur-Nord"'), ...neighbor(SOUTH, 'set remote-as 64502', 'set description "Operateur-Sud"'), 'end', 'end']),
  hq('ch28-voisins', 'get router info bgp summary', [/198\.18\.10\.1 .* 1$/m, /198\.18\.20\.1 .* 1$/m], { advanceMs: SESSION_MS }),
  hq('ch28-chemins', 'get router info bgp network', [/\*> 198\.51\.100\.0\/24 +198\.18\.10\.1/, /^\* +198\.18\.20\.1/m]),
  hq('ch28-routes', 'get router info routing-table bgp', [/B +198\.51\.100\.0\/24 \[20\/0\] via 198\.18\.10\.1, wan1/]),
  hq('ch28-politiques', ['config firewall ippool', 'edit "SORTIE-SIEGE"', 'set startip 203.0.113.200', 'set endip 203.0.113.200', 'next', 'end',
    'config firewall address', 'edit "LAN-SIEGE"', 'set subnet 10.70.10.0 255.255.255.0', 'next', 'edit "SRV-PUBLIC"', 'set subnet 203.0.113.10 255.255.255.255', 'next', 'end',
    'config firewall policy',
    'edit 10', 'set name "Siege-vers-Internet"', 'set srcintf "port1"', 'set dstintf "wan1" "wan2"', 'set srcaddr "LAN-SIEGE"', 'set dstaddr "all"', 'set service "HTTP" "HTTPS" "DNS" "PING"',
    'set schedule "always"', 'set action accept', 'set nat enable', 'set ippool enable', 'set poolname "SORTIE-SIEGE"', 'set logtraffic all', 'next',
    'edit 11', 'set name "Internet-vers-Public"', 'set srcintf "wan1" "wan2"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "SRV-PUBLIC"', 'set service "HTTP" "HTTPS"',
    'set schedule "always"', 'set action accept', 'set logtraffic all', 'next', 'end']),
  desk('ch28-sans-retour', webFrom(OUTSIDE), [/\[code=28\]/]),
  ios('ch28-operateur-avant', 'show ip bgp', [/198\.51\.100\.0\/24/], { forbids: [/203\.0\.113\.0/] }, 'R-OPN'),
  hq('ch28-reseau', ['config router bgp', 'config network', 'edit 1', 'set prefix 203.0.113.0 255.255.255.0', 'next', 'end', 'end', `get router info bgp neighbors ${NORTH} advertised-routes`], [/No prefix for neighbor/]),
  hq('ch28-trou-noir', ['config router static', 'edit 1', 'set dst 203.0.113.0 255.255.255.0', 'set blackhole enable', 'set distance 254', 'next', 'end',
    `get router info bgp neighbors ${NORTH} advertised-routes`], [/\*> 203\.0\.113\.0\/24/], { advanceMs: SETTLE_MS }),
  desk('ch28-retour', webFrom(OUTSIDE), [/Un site sur Internet/]),
  outside('ch28-publie', 'tail -n 1 /var/log/nginx/access.log\ncurl -s -m 5 http://203.0.113.10/', [/^203\.0\.113\.200 /m, /site public/]),
  hq('ch28-transit', `get router info bgp neighbors ${SOUTH} advertised-routes`, [/198\.51\.100\.0\/24 .*64500 64501/]),
  ios('ch28-transit-vu', 'show ip bgp', [/198\.18\.20\.2 .*64500 64501 i/], {}, 'R-OPS'),
  hq('ch28-filtre', ['config router prefix-list', 'edit "NOS-PREFIXES"', 'config rule', 'edit 1', 'set prefix 203.0.113.0 255.255.255.0', 'unset ge', 'unset le', 'next', 'end', 'next', 'end',
    'config router bgp', 'config neighbor', ...neighbor(NORTH, 'set prefix-list-out "NOS-PREFIXES"'), ...neighbor(SOUTH, 'set prefix-list-out "NOS-PREFIXES"'), 'end', 'end']),
  hq('ch28-filtre-vu', `get router info bgp neighbors ${SOUTH} advertised-routes`, [/203\.0\.113\.0\/24/], { advanceMs: SESSION_MS, forbids: [/198\.51\.100\.0\/24/] }),
  hq('ch28-preference', ['config router route-map',
    'edit "PREFERE"', 'config rule', 'edit 1', 'set set-local-preference 200', 'next', 'end', 'next',
    'edit "ALLONGE"', 'config rule', 'edit 1', 'set set-aspath "64500 64500 64500"', 'next', 'end', 'next', 'end',
    'config router bgp', 'config neighbor', ...neighbor(SOUTH, 'set route-map-in "PREFERE"'), ...neighbor(NORTH, 'set route-map-out "ALLONGE"'), 'end', 'end']),
  hq('ch28-preference-vue', 'get router info bgp network\nget router info routing-table bgp', [/\*> 198\.51\.100\.0\/24 +198\.18\.20\.1 +0 +200/, /via 198\.18\.20\.1, wan2/], { advanceMs: SESSION_MS }),
  ios('ch28-operateur-apres', 'show ip bgp', [/\*> +203\.0\.113\.0\/24 +198\.51\.100\.2 .*64502 64500 i/, /64500 64500 64500 64500 i/], {}, 'R-OPN'),
  hq('ch28-panne', ['config system interface', 'edit "wan2"', 'set status down', 'next', 'end', 'get router info routing-table bgp'], [/via 198\.18\.10\.1, wan1/], { advanceMs: SETTLE_MS }),
  desk('ch28-panne-trafic', webFrom(OUTSIDE), [/Un site sur Internet/]),
  hq('ch28-journal', ['execute log filter reset', 'execute log filter category event', 'execute log filter field logid 0103020300', 'execute log display'], [/neighbor 198\.18\.20\.1 Down Interface Flap/]),
  hq('ch28-reparation', ['config system interface', 'edit "wan2"', 'set status up', 'next', 'end']),
  hq('ch28-retablie', 'get router info routing-table bgp', [/via 198\.18\.20\.1, wan2/], { advanceMs: SESSION_MS }),
];

const inside = (vdom: string, ...lines: readonly string[]): readonly string[] => ['config vdom', `edit ${vdom}`, ...lines, 'end'];
const globally = (...lines: readonly string[]): readonly string[] => ['config global', ...lines, 'end'];
const SUBSIDIARY_LOGIN = "sshpass -p 'Filiale-2026!' ssh -o StrictHostKeyChecking=accept-new admin.filiale@10.80.10.1";

export const VDOM_STEPS: readonly TutorialStep[] = [
  hq('ch29-activer', ['config system global', 'set vdom-mode multi-vdom', 'end', 'get system status | grep irtual'], [/Virtual domain configuration: (enable|multiple)/]),
  hq('ch29-creer', inside('FILIALE'), [/new entry 'FILIALE' added/]),
  hq('ch29-ports', globally('config system interface', 'edit "port3"', 'set vdom "FILIALE"', 'set mode static', 'set ip 10.80.10.1 255.255.255.0', 'set allowaccess ping ssh', 'next', 'end')),
  host('ch29-sans-politique', 'PC-FILIALE', `ping -c 2 10.80.10.1\nping -c 2 ${OUTSIDE}`, [RECEIVED, LOST], { advanceMs: SETTLE_MS }),
  hq('ch29-lien', globally('config system vdom-link', 'edit "VL-FIL"', 'next', 'end', 'config system interface',
    'edit "VL-FIL0"', 'set vdom "root"', 'set ip 10.255.0.1 255.255.255.252', 'set allowaccess ping', 'next',
    'edit "VL-FIL1"', 'set vdom "FILIALE"', 'set ip 10.255.0.2 255.255.255.252', 'set allowaccess ping', 'next', 'end')),
  hq('ch29-filiale', inside('FILIALE', 'config router static', 'edit 1', 'set gateway 10.255.0.1', 'set device "VL-FIL1"', 'next', 'end',
    'config firewall policy', 'edit 1', 'set name "Filiale-vers-Siege"', 'set srcintf "port3"', 'set dstintf "VL-FIL1"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "HTTP" "HTTPS" "DNS" "PING"', 'set schedule "always"', 'set action accept', 'set logtraffic all', 'next', 'end')),
  hq('ch29-racine', inside('root', 'config router static', 'edit 2', 'set dst 10.80.10.0 255.255.255.0', 'set gateway 10.255.0.2', 'set device "VL-FIL0"', 'next', 'end',
    'config firewall address', 'edit "NET-FILIALE"', 'set subnet 10.80.10.0 255.255.255.0', 'next', 'end',
    'config firewall policy', 'edit 20', 'set name "Filiale-vers-Internet"', 'set srcintf "VL-FIL0"', 'set dstintf "wan1" "wan2"', 'set srcaddr "NET-FILIALE"', 'set dstaddr "all"',
    'set service "HTTP" "HTTPS" "DNS" "PING"', 'set schedule "always"', 'set action accept', 'set nat enable', 'set ippool enable', 'set poolname "SORTIE-SIEGE"', 'set logtraffic all', 'next', 'end')),
  host('ch29-sortie', 'PC-FILIALE', `${webFrom(OUTSIDE)}\nping -c 2 10.70.10.10`, [/Un site sur Internet/, LOST], { advanceMs: SETTLE_MS }),
  hq('ch29-routes', 'sudo FILIALE get router info routing-table static\nsudo root get router info routing-table static', [/via 10\.255\.0\.1, VL-FIL1/, /10\.80\.10\.0\/24 \[10\/0\] via 10\.255\.0\.2, VL-FIL0/]),
  hq('ch29-journaux', inside('FILIALE', 'execute log filter reset', 'execute log filter category traffic', 'execute log display'), [/vd="FILIALE"[^\n]*policyname="Filiale-vers-Siege"/], { advanceMs: 70_000 }),
  hq('ch29-limites', globally('config system vdom-property', 'edit "FILIALE"', 'set session 200', 'set firewall-policy 20', 'next', 'end', 'show system vdom-property'), [/set session 200/]),
  hq('ch29-administrateur', globally('config system admin', 'edit "admin.filiale"', 'set accprofile "prof_admin"', 'set vdom "FILIALE"', 'set password Filiale-2026!', 'next', 'end')),
  host('ch29-delegation', 'PC-FILIALE', `${SUBSIDIARY_LOGIN} "show firewall policy"`, [/Filiale-vers-Siege/], { forbids: [/Siege-vers-Internet/] }),
  hq('ch29-suppression', ['config vdom', 'delete FILIALE', 'end'], [/The entry is used by other/]),
];

const SNMP_USER = '-v3 -l authPriv -u superviseur -a SHA-256 -A Brumevent-Auth-26 -x AES-256 -X Brumevent-Priv-26';

export const MONITORING_STEPS: readonly TutorialStep[] = [
  hq('ch30-snmp', globally('config system snmp sysinfo', 'set status enable', 'set description "Pare-feu du siege"', 'set location "Port-Aurel, salle B"', 'set contact-info "securite@brumevent.example"', 'end',
    'config system snmp user', 'edit "superviseur"', 'set security-level auth-priv', 'set auth-proto sha256', 'set auth-pwd Brumevent-Auth-26', 'set priv-proto aes256', 'set priv-pwd Brumevent-Priv-26',
    'set queries enable', 'set notify-hosts 10.70.10.20', 'next', 'end')),
  monitor('ch30-interroger', `snmpget ${SNMP_USER} 10.70.10.1 1.3.6.1.2.1.1.5.0 1.3.6.1.4.1.12356.101.4.1.3.0 1.3.6.1.4.1.12356.101.4.1.4.0`, [/STRING: "FGT-SRG"/, /12356\.101\.4\.1\.4\.0 = Gauge32: \d+/]),
  monitor('ch30-interfaces', `snmpwalk ${SNMP_USER} 10.70.10.1 1.3.6.1.2.1.31.1.1.1.1`, [/"wan1"/, /"port1"/], { head: 4, tail: 4 }),
  monitor('ch30-mauvais-secret', `snmpget ${SNMP_USER.replace('Brumevent-Auth-26', 'mauvais-secret')} 10.70.10.1 1.3.6.1.2.1.1.5.0\nsnmpget -v2c -c public -r 0 10.70.10.1 1.3.6.1.2.1.1.5.0`, [/Authentication failure/, /Timeout/]),
  monitor('ch30-collecteur', `cat > /etc/rsyslog.d/10-fortigate.conf <<'FIN'
module(load="imudp")
input(type="imudp" port="514")
local7.*  /var/log/fortigate.log
FIN
systemctl restart rsyslog
systemctl is-active rsyslog`, [/^active$/m]),
  hq('ch30-syslog', globally('config log syslogd setting', 'set status enable', 'set server "10.70.10.20"', 'set facility local7', 'end', 'config log syslogd filter', 'set severity information', 'set forward-traffic enable', 'end')),
  monitor('ch30-messagerie', 'useradd -m securite\npostconf -e "myhostname = srv-sup.brumevent.example" "mydestination = brumevent.example, localhost"\nsystemctl restart postfix\nsystemctl is-active postfix', [/^active$/m]),
  hq('ch30-courriel', globally('config system email-server', 'set server "10.70.10.20"', 'set port 25', 'set security none', 'end')),
  hq('ch30-automatisme', globally(
    'config system automation-trigger', 'edit "ECHEC-CONNEXION"', 'set event-type event-log', 'set logid 32002', 'next', 'end',
    'config system automation-action', 'edit "PREVENIR-SECURITE"', 'set action-type email', 'set email-to "securite@brumevent.example"', 'set email-from "fgt-srg@brumevent.example"',
    'set email-subject "Connexion refusee sur FGT-SRG"', 'set message "%%log%%"', 'next', 'end',
    'config system automation-stitch', 'edit "ALERTE-CONNEXION"', 'set trigger "ECHEC-CONNEXION"', 'config actions', 'edit 1', 'set action "PREVENIR-SECURITE"', 'set required enable', 'next', 'end', 'next', 'end')),
  desk('ch30-intrus', "sshpass -p 'azerty' ssh -o StrictHostKeyChecking=accept-new admin@10.70.10.1 'get system status'", [/Permission denied/], { advanceMs: SETTLE_MS }),
  monitor('ch30-alerte', 'cat /var/mail/securite', [/Subject: Connexion refusee sur FGT-SRG/, /logdesc="Admin login failed"/], { advanceMs: SETTLE_MS }),
  monitor('ch30-trace', 'grep "Admin login failed" /var/log/fortigate.log', [/devname="FGT-SRG"/]),
  hq('ch30-bilan', globally('diagnose test application autod 3'), [/stitch: ALERTE-CONNEXION\s+local hit: 1[\s\S]*?done: 1/], { head: 0, tail: 0, shows: [/stitch: ALERTE-CONNEXION/, /local hit: 1/, /done: 1/] }),
];

export const HEADQUARTERS_TP_STEPS: readonly TutorialStep[] = [
  hq('tp6-alerte-bgp', globally(
    'config system automation-trigger', 'edit "OPERATEUR-PERDU"', 'set event-type event-log', 'set logid 20300', 'next', 'end',
    'config system automation-action', 'edit "PREVENIR-RESEAU"', 'set action-type email', 'set email-to "securite@brumevent.example"', 'set email-from "fgt-srg@brumevent.example"',
    'set email-subject "Etat des operateurs"', 'set message "%%log.msg%%"', 'next', 'end',
    'config system automation-stitch', 'edit "ALERTE-OPERATEUR"', 'set trigger "OPERATEUR-PERDU"', 'config actions', 'edit 1', 'set action "PREVENIR-RESEAU"', 'set required enable', 'next', 'end', 'next', 'end')),
  hq('tp6-maintenance', inside('root', 'config router bgp', 'config neighbor', `edit "${SOUTH}"`, 'set shutdown enable', 'next', 'end', 'end', 'get router info routing-table bgp'), [/via 198\.18\.10\.1, wan1/], { advanceMs: SETTLE_MS }),
  desk('tp6-siege', webFrom(OUTSIDE), [/Un site sur Internet/]),
  host('tp6-filiale', 'PC-FILIALE', webFrom(OUTSIDE), [/Un site sur Internet/]),
  outside('tp6-public', 'curl -s -m 5 http://203.0.113.10/', [/site public/]),
  monitor('tp6-courriel', 'tail -n 8 /var/mail/securite', [/neighbor 198\.18\.20\.1 Down/]),
  hq('tp6-fin-maintenance', inside('root', 'config router bgp', 'config neighbor', `edit "${SOUTH}"`, 'set shutdown disable', 'next', 'end', 'end')),
  hq('tp6-retour', inside('root', 'get router info bgp summary', 'get router info routing-table bgp'), [/via 198\.18\.20\.1, wan2/], { advanceMs: SESSION_MS }),
  host('tp6-debordement', 'PC-FILIALE', `${SUBSIDIARY_LOGIN} "config global"\n${SUBSIDIARY_LOGIN} "show firewall policy" | grep name`, [/Filiale-vers-Siege/], { forbids: [/Siege-vers-Internet/] }),
  monitor('tp6-preuve', 'grep -c "admin.filiale" /var/log/fortigate.log\ngrep "admin.filiale" /var/log/fortigate.log | tail -n 1', [/Administrator admin\.filiale/]),
];
