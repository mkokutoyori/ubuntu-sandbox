import type { TutorialStep } from '@/labs/tutorial/engine';
import { NO_REPLY, REPLIES } from '@/labs/tutorial/pingResults';
import { dotted, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { MUSEUM } from '../plan';
import { ENABLE_SECRET, NO_LOSS, REFUSED, SAVED, configure } from './shared';

const { admin, fibre, operator, reserve, servers, transit } = MUSEUM;
const SWITCH = admin.welcome;
const ROUTER = transit.router;
export const DOMAIN = 'musee-orvalle.lan';
export const ADMINISTRATOR = { name: 'adminreseau', secret: 'Ressort-1902' } as const;
const NIGHT_GUARD = { name: 'firmin', secret: 'Lanterne-5', view: 'RONDE' } as const;

const ENTERED_CONFIGURATION = /^Enter configuration commands, one per line\./m;
const settle = (id: string, device: string, lines: string, expects: readonly RegExp[] = [ENTERED_CONFIGURATION], extra: Parameters<typeof configure>[4] = {}): TutorialStep =>
  configure(id, device, lines, expects, extra);

const REMOTE_ACCESS = [
  `ip domain-name ${DOMAIN}`, 'crypto key generate rsa modulus 2048', 'ip ssh version 2', 'ip ssh time-out 60', 'ip ssh authentication-retries 3',
  `username ${ADMINISTRATOR.name} privilege 15 secret ${ADMINISTRATOR.secret}`,
];
const GUARDED_LINES = (last: number): string[] => [
  'ip access-list standard ADMINISTRATEURS', `permit ${admin.network} 0.0.0.255`, 'deny any log', 'exit',
  `line vty 0 ${last}`, 'login local', 'transport input ssh', 'exec-timeout 10 0', 'access-class ADMINISTRATEURS in',
];

const SECURE_SHELL: readonly TutorialStep[] = [
  configure('ch18-telnet-ouvrir', 'SW-ACCUEIL', 'line vty 0 4\npassword orvalle\nlogin\ntransport input telnet'),
  linux('ch18-ecoute', 'PC-RESEAU', 'tcpdump -i eth0 -w telnet.pcap tcp port 23 &', [/^tcpdump: listening on eth0/m]),
  linux('ch18-telnet', 'PC-RESEAU', `telnet ${SWITCH}`, [/User Access Verification/, /^SW-ACCUEIL#show clock$/m, /UTC Mon Jan/], { typed: `orvalle\nenable\n${ENABLE_SECRET}\nshow clock\nexit` }),
  linux('ch18-lecture', 'PC-RESEAU', `kill %1; sleep 1\ntcpdump -n -A -r telnet.pcap | grep -a -o -E "Verification|orvalle|enable|${ENABLE_SECRET}|show clock"`, [/^orvalle$/m, new RegExp(`^${ENABLE_SECRET}$`, 'm')]),
  ios('ch18-image', 'SW-ACCUEIL', 'show ip ssh', [/^SSH (?:Enabled|Disabled) - version 1\.99$/m], { ...REFUSED, head: 3, tail: 0 }),
  ios('ch18-sans-domaine', 'SW-ACCUEIL', 'configure terminal\ncrypto key generate rsa modulus 2048\nend', [/^% Please define a domain-name first\.$/m]),
  configure('ch18-cles', 'SW-ACCUEIL', REMOTE_ACCESS.join('\n'), [/^The name for the keys will be: SW-ACCUEIL\.musee-orvalle\.lan$/m, /^\[OK\]/m]),
  configure('ch18-lignes', 'SW-ACCUEIL', 'line vty 0 15\nlogin local\ntransport input ssh\nexec-timeout 10 0\nexit\nline vty 0 4\nno password'),
  ios('ch18-verif', 'SW-ACCUEIL', 'show ip ssh\nshow running-config | section line vty', [/^SSH Enabled - version 2\.0$/m, /^line vty 0 4$/m, /^line vty 5 15$/m], { ...REFUSED, forbids: [/transport input (?:all|telnet)/, / password /] }),
  linux('ch18-telnet-ferme', 'PC-RESEAU', `nc -vz ${SWITCH} 23`, [/Connection refused/]),
  linux('ch18-ssh-refus', 'PC-RESEAU', `ssh ${ADMINISTRATOR.name}@${SWITCH}`, [/^Unable to negotiate with .* no matching key exchange method found\. Their offer: diffie-hellman-group1-sha1$/m]),
  linux('ch18-ssh-config', 'PC-RESEAU', [
    'mkdir -p ~/.ssh', "cat > ~/.ssh/config <<'FIN'", 'Host 10.1.99.* 10.1.100.* 10.2.0.*', `    User ${ADMINISTRATOR.name}`,
    '    KexAlgorithms +diffie-hellman-group14-sha1,diffie-hellman-group1-sha1', '    HostKeyAlgorithms +ssh-rsa', '    Ciphers +aes256-cbc',
    '    StrictHostKeyChecking accept-new', 'FIN', 'chmod 600 ~/.ssh/config', 'ls -l ~/.ssh/config',
  ].join('\n'), [/^-rw------- 1 root root /m]),
  linux('ch18-ssh', 'PC-RESEAU', `ssh ${SWITCH}`, [/^SW-ACCUEIL#show privilege$/m, /^Current privilege level is 15$/m, /adminreseau/], { typed: `${ADMINISTRATOR.secret}\nshow privilege\nshow users\nexit` }),
  linux('ch18-ssh-ecoute', 'PC-RESEAU', 'tcpdump -i eth0 -w ssh.pcap tcp port 22 &', [/^tcpdump: listening on eth0/m]),
  linux('ch18-ssh-commande', 'PC-RESEAU', `ssh ${SWITCH} show clock`, [/UTC Mon Jan/], { typed: ADMINISTRATOR.secret }),
  linux('ch18-ssh-lecture', 'PC-RESEAU', `kill %1; sleep 1\ntcpdump -n -A -r ssh.pcap | grep -a -c -E "${ADMINISTRATOR.secret}|show clock"`, [/^0$/m]),
  configure('ch18-liste', 'SW-ACCUEIL', GUARDED_LINES(15).join('\n')),
  linux('ch18-intrus-dehors', 'SRV-MUSEE', `ssh ${ADMINISTRATOR.name}@${SWITCH}`, [/port 22: Connection refused$/m]),
  linux('ch18-admin-dedans', 'PC-RESEAU', `nc -vz -w 2 ${SWITCH} 22`, [/succeeded/]),
  ios('ch18-liste-compteurs', 'SW-ACCUEIL', 'show access-lists\nshow logging | include IPACCESSLOG', [/^ +20 deny +any log \(\d+ match/m, new RegExp(`%SEC-6-IPACCESSLOGS: list ADMINISTRATEURS denied ${dotted(servers.server)} 1 packet`)], REFUSED),
  configure('ch18-routeur', 'R-ORVALLE', [...REMOTE_ACCESS, ...GUARDED_LINES(4)].join('\n')),
  linux('ch18-routeur-ssh', 'PC-RESEAU', `ssh ${ROUTER}`, [/^R-ORVALLE#show ip ssh$/m, /^SSH Enabled - version 2\.0$/m], { typed: `${ADMINISTRATOR.secret}\nshow ip ssh\nexit` }),
  configure('ch18-ex-coeur', 'SW-COEUR', [...REMOTE_ACCESS, ...GUARDED_LINES(15)].join('\n')),
  configure('ch18-ex-atelier', 'SW-ATELIER', [...REMOTE_ACCESS, ...GUARDED_LINES(15)].join('\n')),
  configure('ch18-ex-secours', 'R-SECOURS', [...REMOTE_ACCESS, ...GUARDED_LINES(4)].join('\n')),
  linux('ch18-ex-ronde', 'PC-RESEAU', `for ip in ${admin.gateway} ${SWITCH} ${admin.workshop} ${ROUTER} ${transit.backup}; do nc -vz -w 2 $ip 22; nc -vz -w 2 $ip 23; done`, [/succeeded/, /refused/]),
];

const WHO_MAY_DO_WHAT: readonly TutorialStep[] = [
  configure('ch19-niveau', 'R-ORVALLE', `username ${NIGHT_GUARD.name} privilege 5 secret ${NIGHT_GUARD.secret}\nprivilege exec level 5 show logging\nprivilege exec level 5 clear counters`),
  linux('ch19-niveau-essai', 'PC-RESEAU', `ssh ${NIGHT_GUARD.name}@${ROUTER}`, [/^Current privilege level is 5$/m, /% Invalid input detected/], { typed: `${NIGHT_GUARD.secret}\nshow privilege\nshow ip interface brief\nconfigure terminal\nshow running-config\nexit`, shows: [/./] }),
  configure('ch19-aaa', 'R-ORVALLE', 'aaa new-model\naaa authentication login default local\naaa authorization exec default local'),
  configure('ch19-vue', 'R-ORVALLE', [
    `parser view ${NIGHT_GUARD.view}`, 'secret Ronde-de-Nuit-7', 'commands exec include show ip interface brief', 'commands exec include show interfaces',
    'commands exec include all show logging', 'commands exec include ping', 'exit',
    `no username ${NIGHT_GUARD.name}`, `username ${NIGHT_GUARD.name} view ${NIGHT_GUARD.view} secret ${NIGHT_GUARD.secret}`,
    'no privilege exec level 5 show logging', 'no privilege exec level 5 clear counters',
  ].join('\n')),
  linux('ch19-vue-essai', 'PC-RESEAU', `ssh ${NIGHT_GUARD.name}@${ROUTER}`, [/^Current view is 'RONDE'$/m, /^GigabitEthernet0\/0 /m, /% Invalid input detected/], { typed: `${NIGHT_GUARD.secret}\nshow parser view\nshow ip interface brief\nshow running-config\nexit` }),
  ios('ch19-vue-lecture', 'R-ORVALLE', `show running-config | section parser view\nshow running-config | include ^username`, [/^parser view RONDE$/m, /^username firmin view RONDE secret 5 /m], REFUSED),
  configure('ch19-type9', 'R-ORVALLE', `username ${ADMINISTRATOR.name} privilege 15 algorithm-type scrypt secret ${ADMINISTRATOR.secret}\nenable algorithm-type scrypt secret ${ENABLE_SECRET}`),
  ios('ch19-type9-lecture', 'R-ORVALLE', 'show running-config | include secret', [/^enable secret 9 \$9\$/m, /^username adminreseau privilege 15 secret 9 \$9\$/m], REFUSED),
  linux('ch19-admin-toujours', 'PC-RESEAU', `ssh ${ROUTER} show privilege`, [/^Current privilege level is 15$/m], { typed: ADMINISTRATOR.secret }),
  configure('ch19-longueur', 'R-ORVALLE', 'security passwords min-length 10'),
  ios('ch19-trop-court', 'R-ORVALLE', 'configure terminal\nusername nour secret 1234\nend', [/too short/i]),
  configure('ch19-ex', 'R-SECOURS', [
    'security passwords min-length 10', `username ${ADMINISTRATOR.name} privilege 15 algorithm-type scrypt secret ${ADMINISTRATOR.secret}`, `enable algorithm-type scrypt secret ${ENABLE_SECRET}`,
    'aaa new-model', 'aaa authentication login default local', 'aaa authorization exec default local',
    `parser view ${NIGHT_GUARD.view}`, 'secret Ronde-de-Nuit-7', 'commands exec include show ip interface brief', 'commands exec include show standby', 'exit',
    `username ${NIGHT_GUARD.name} view ${NIGHT_GUARD.view} secret ${NIGHT_GUARD.secret}`,
  ].join('\n')),
  linux('ch19-ex-essai', 'PC-RESEAU', `ssh ${NIGHT_GUARD.name}@${transit.backup}`, [/Standby router is|State is/, /% Invalid input detected/], { typed: `${NIGHT_GUARD.secret}\nshow standby\nshow interfaces\nexit` }),
];

const RADIUS_KEY = 'Cle-Partagee-Orvalle';
const DIRECTOR = { name: 'adele', secret: 'Oiseau-Chanteur-1' } as const;
const RADIUS_CLIENTS = [
  "cat >> /etc/freeradius/3.0/clients.conf <<'FIN'", '', 'client reseau-orvalle {', `    ipaddr = ${transit.network}/29`, `    secret = ${RADIUS_KEY}`, '}', 'FIN', 'tail -n 4 /etc/freeradius/3.0/clients.conf',
].join('\n');
const RADIUS_USERS = [
  "cat >> /etc/freeradius/3.0/users <<'FIN'", '', `${ADMINISTRATOR.name} Cleartext-Password := "Ressort-Central-2027"`, '    Service-Type = NAS-Prompt-User,', '    Cisco-AVPair = "shell:priv-lvl=15"', '',
  `${DIRECTOR.name} Cleartext-Password := "${DIRECTOR.secret}"`, '    Service-Type = NAS-Prompt-User,', '    Cisco-AVPair = "shell:priv-lvl=1"', 'FIN', 'grep -c ^adele /etc/freeradius/3.0/users',
].join('\n');
const RADIUS_CLIENT = [
  'radius server SRV-MUSEE', `address ipv4 ${servers.server} auth-port 1812 acct-port 1813`, `key ${RADIUS_KEY}`, 'exit', 'radius-server dead-criteria time 5 tries 2', 'radius-server deadtime 5',
  'aaa group server radius MUSEE', 'server name SRV-MUSEE', 'exit', 'ip radius source-interface GigabitEthernet0/1',
  'aaa authentication login default group MUSEE local', 'aaa authorization exec default group MUSEE local', 'aaa accounting exec default start-stop group MUSEE',
].join('\n');

const ONE_BOOK_OF_ACCOUNTS: readonly TutorialStep[] = [
  linux('ch20-paquet', 'SRV-MUSEE', 'dpkg -l freeradius | tail -n 1\nsystemctl is-active freeradius', [/^ii {2}freeradius /m]),
  linux('ch20-clients', 'SRV-MUSEE', RADIUS_CLIENTS, [/^client reseau-orvalle \{$/m]),
  linux('ch20-users', 'SRV-MUSEE', RADIUS_USERS, [/^1$/m]),
  linux('ch20-demarrer', 'SRV-MUSEE', 'freeradius -C && echo configuration correcte\nsystemctl enable --now freeradius\nsystemctl restart freeradius\nsystemctl is-active freeradius\nss -lun | grep 181', [/^configuration correcte$/m, /^active$/m, /:1812 /]),
  linux('ch20-radtest', 'SRV-MUSEE', `radtest ${DIRECTOR.name} ${DIRECTOR.secret} 127.0.0.1 0 testing123`, [/Received Access-Accept/, /shell:priv-lvl=1"/]),
  configure('ch20-routeur', 'R-ORVALLE', RADIUS_CLIENT),
  ios('ch20-test-aaa', 'R-ORVALLE', `test aaa group MUSEE ${DIRECTOR.name} ${DIRECTOR.secret} new-code`, [/successfully authenticated/i]),
  linux('ch20-adele', 'PC-RESEAU', `ssh ${DIRECTOR.name}@${ROUTER}`, [/^R-ORVALLE>show privilege$/m, /^Current privilege level is 1$/m], { typed: `${DIRECTOR.secret}\nshow privilege\nexit` }),
  linux('ch20-admin', 'PC-RESEAU', `ssh ${ROUTER} show privilege`, [/^Current privilege level is 15$/m], { typed: 'Ressort-Central-2027' }),
  linux('ch20-ancien', 'PC-RESEAU', `ssh ${ROUTER} show privilege`, [/Permission denied/], { typed: `${ADMINISTRATOR.secret}\n${ADMINISTRATOR.secret}\n${ADMINISTRATOR.secret}` }),
  ios('ch20-serveurs', 'R-ORVALLE', 'show aaa servers', [/RADIUS: id \d+, priority 1, host 10\.1\.50\.20/, /State: current UP/], REFUSED),
  linux('ch20-compta', 'SRV-MUSEE', 'ls /var/log/freeradius/radacct/\ncat /var/log/freeradius/radacct/*/detail-* | grep -E "User-Name|Acct-Status-Type|Calling-Station-Id|Acct-Session-Time"', [/User-Name = "adele"/, /Acct-Status-Type = Stop/]),
  linux('ch20-panne', 'SRV-MUSEE', 'systemctl stop freeradius\nsystemctl is-active freeradius', [/^inactive$/m]),
  linux('ch20-secours', 'PC-RESEAU', `ssh ${ROUTER} show privilege`, [/^Current privilege level is 15$/m], { typed: ADMINISTRATOR.secret }),
  ios('ch20-panne-journal', 'R-ORVALLE', 'show logging | include RADIUS\nshow aaa servers | include State', [/RADIUS_(?:DEAD|ALLDEADSERVER)/], REFUSED),
  linux('ch20-retour', 'SRV-MUSEE', 'systemctl start freeradius\nsystemctl is-active freeradius', [/^active$/m]),
  configure('ch20-ex', 'R-SECOURS', RADIUS_CLIENT),
  linux('ch20-ex-essai', 'PC-RESEAU', `ssh ${DIRECTOR.name}@${transit.backup}`, [/^Current privilege level is 1$/m], { typed: `${DIRECTOR.secret}\nshow privilege\nexit`, advanceMs: 120_000 }),
];

const TIME = [
  "sed -i 's/^pool /#pool /' /etc/chrony/chrony.conf", "cat >> /etc/chrony/chrony.conf <<'FIN'", '', 'allow 10.0.0.0/8', 'local stratum 8', 'FIN',
  'systemctl restart chrony', 'chronyc tracking | head -n 3', 'ss -lun | grep :123',
].join('\n');
const CLOCK = ['clock timezone CET 1 0', 'clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00', 'service timestamps log datetime msec localtime show-timezone', 'service timestamps debug datetime msec localtime show-timezone'];
const NTP_KEY = ['ntp authentication-key 1 md5 Echappement', 'ntp authenticate', 'ntp trusted-key 1', `ntp server ${servers.server} key 1`];

const CLOCKS: readonly TutorialStep[] = [
  ios('ch21-heures', 'R-ORVALLE', 'show clock detail\nshow ntp status', [/No time source|hardware calendar/i, /Clock is unsynchronized/], { ...REFUSED, head: 5, tail: 0 }),
  ios('ch21-derive', 'SW-ACCUEIL', 'clock set 07:40:00 4 January 2027\nshow clock', [/07:40:0\d\.\d+ UTC Mon Jan 4 2027/], REFUSED),
  linux('ch21-serveur', 'SRV-MUSEE', TIME, [/^Stratum +: 8$/m, /:123/]),
  configure('ch21-fuseau', 'R-ORVALLE', CLOCK.join('\n')),
  configure('ch21-client', 'R-ORVALLE', `ntp server ${servers.server}`),
  ios('ch21-associations', 'R-ORVALLE', 'show ntp associations\nshow ntp status\nshow clock detail', [/^\*~10\.1\.50\.20 /m, /^Clock is synchronized, stratum 9, reference is 10\.1\.50\.20/m, /Time source is NTP/], { ...REFUSED, advanceMs: 600_000 }),
  linux('ch21-cles', 'SRV-MUSEE', "echo '1 MD5 Echappement' >> /etc/chrony/chrony.keys\ngrep ^keyfile /etc/chrony/chrony.conf\nsystemctl restart chrony", [/^keyfile \/etc\/chrony\/chrony\.keys$/m]),
  configure('ch21-authentifier', 'R-ORVALLE', NTP_KEY.join('\n')),
  ios('ch21-authentifie', 'R-ORVALLE', 'show ntp associations detail | include configured|authenticated', [/authenticated/], { ...REFUSED, advanceMs: 600_000 }),
  configure('ch21-commutateur', 'SW-ACCUEIL', [...CLOCK, ...NTP_KEY].join('\n')),
  ios('ch21-commutateur-lu', 'SW-ACCUEIL', 'show clock\nshow ntp status', [/CET Mon Jan 4 2027/, /Clock is synchronized/], { ...REFUSED, advanceMs: 900_000, head: 4, tail: 0 }),
  linux('ch21-clients', 'SRV-MUSEE', 'chronyc clients', [/^10\.1\.100\.2 /m, /^10\.1\.99\.3 /m]),
  configure('ch21-ex-coeur', 'SW-COEUR', [...CLOCK, ...NTP_KEY].join('\n')),
  configure('ch21-ex-atelier', 'SW-ATELIER', [...CLOCK, ...NTP_KEY].join('\n')),
  configure('ch21-ex-secours', 'R-SECOURS', [...CLOCK, ...NTP_KEY].join('\n')),
  ios('ch21-ex-verif', 'SW-COEUR', 'show ntp status\nshow clock', [/^Clock is synchronized/m], { ...REFUSED, advanceMs: 900_000 }),
];

const LOG_SERVER = [
  "cat > /etc/rsyslog.d/10-reseau.conf <<'FIN'", 'module(load="imudp")', 'input(type="imudp" port="514" ruleset="reseau")', 'template(name="ParEquipement" type="string" string="/var/log/reseau/%fromhost-ip%.log")',
  'ruleset(name="reseau") {', '    action(type="omfile" dynaFile="ParEquipement")', '}', 'FIN', 'mkdir -p /var/log/reseau && chown syslog:adm /var/log/reseau', 'rsyslogd -N1', 'systemctl restart rsyslog', 'ss -lun | grep :514',
].join('\n');
const LOGGING = (source: string): string[] => ['logging buffered 16384 informational', `logging source-interface ${source}`, 'logging trap informational', `logging host ${servers.server}`];
const CONFIG_JOURNAL = ['archive', 'log config', 'logging enable', 'notify syslog contenttype plaintext', 'hidekeys', 'exit', 'exit'];
const QUIET_CONSOLE = 'logging console warnings';

const LOGS: readonly TutorialStep[] = [
  ios('ch22-memoire', 'SW-ACCUEIL', 'show logging', [/Log Buffer \(\d+ bytes\)/], { ...REFUSED, head: 18, tail: 4 }),
  linux('ch22-serveur', 'SRV-MUSEE', LOG_SERVER, [/0\.0\.0\.0:514/]),
  configure('ch22-routeur', 'R-ORVALLE', LOGGING('GigabitEthernet0/1').join('\n')),
  configure('ch22-commutateur', 'SW-ACCUEIL', LOGGING('Vlan99').join('\n')),
  configure('ch22-panne', 'SW-ACCUEIL', 'interface FastEthernet0/1\nshutdown\nno shutdown'),
  linux('ch22-recu', 'SRV-MUSEE', `ls /var/log/reseau\ntail -n 6 /var/log/reseau/${SWITCH}.log`, [new RegExp(`${dotted(SWITCH)}\\.log`), /%LINK-(?:3-UPDOWN|5-CHANGED): Interface FastEthernet0\/1/], { advanceMs: 5_000 }),
  configure('ch22-journal-config', 'R-ORVALLE', CONFIG_JOURNAL.join('\n')),
  linux('ch22-basile', 'PC-RESEAU', `ssh ${ROUTER}`, [/config-if\)#description Fibre des Reserves/], { typed: 'Ressort-Central-2027\nconfigure terminal\ninterface GigabitEthernet0/2\ndescription Fibre des Reserves - ne pas toucher\nend\nexit' }),
  ios('ch22-qui-a-fait', 'R-ORVALLE', 'show archive log config all', [/adminreseau@vty0.*description Fibre des Reserves/], REFUSED),
  linux('ch22-qui-a-fait-serveur', 'SRV-MUSEE', `grep CFGLOG /var/log/reseau/${ROUTER}.log`, [/%PARSER-5-CFGLOG_LOGGEDCMD: User:adminreseau .*description Fibre des Reserves/], { advanceMs: 5_000 }),
  settle('ch22-console', 'R-ORVALLE', QUIET_CONSOLE),
  settle('ch22-nat', 'R-ORVALLE', 'ip nat log translations syslog'),
  powershell('ch22-nour-sort', 'PC-BILLETTERIE', `Test-NetConnection ${operator.web} -Port 80 -InformationLevel Quiet`, [/^True$/m]),
  linux('ch22-nat-qui', 'SRV-MUSEE', `grep IPNAT /var/log/reseau/${ROUTER}.log | grep ':80 '`, [/%IPNAT-6-CREATED: tcp 10\.1\.10\.\d+:\d+ 203\.0\.113\.2:\d+ 198\.51\.100\.10:80/], { advanceMs: 5_000 }),
  ios('ch22-etat', 'R-ORVALLE', 'show logging | include Trap|Logging to|messages logged', [new RegExp(`Logging to ${dotted(servers.server)}`)], REFUSED),
  settle('ch22-ex-coeur', 'SW-COEUR', [QUIET_CONSOLE, ...LOGGING('Vlan99'), ...CONFIG_JOURNAL].join('\n')),
  settle('ch22-ex-atelier', 'SW-ATELIER', [QUIET_CONSOLE, ...LOGGING('Vlan99'), ...CONFIG_JOURNAL].join('\n')),
  settle('ch22-ex-secours', 'R-SECOURS', [QUIET_CONSOLE, ...LOGGING('GigabitEthernet0/1'), ...CONFIG_JOURNAL].join('\n')),
  settle('ch22-ex-accueil', 'SW-ACCUEIL', [QUIET_CONSOLE, ...CONFIG_JOURNAL].join('\n')),
  linux('ch22-ex-verif', 'SRV-MUSEE', 'ls /var/log/reseau', [/10\.1\.99\.1\.log/, /10\.1\.99\.4\.log/, /10\.1\.100\.3\.log/], { advanceMs: 5_000 }),
];

const WATCHMAN = { name: 'veilleur', auth: 'Pendule-Auth-27', priv: 'Pendule-Priv-27' } as const;
const AS_WATCHMAN = `-v3 -l authPriv -u ${WATCHMAN.name} -a SHA -A ${WATCHMAN.auth} -x AES -X ${WATCHMAN.priv}`;
const SNMP_AGENT = [
  `access-list 10 permit host ${servers.server}`, 'snmp-server view LECTURE iso included', 'snmp-server group SURVEILLANTS v3 priv read LECTURE access 10',
  `snmp-server user ${WATCHMAN.name} SURVEILLANTS v3 auth sha ${WATCHMAN.auth} priv aes 128 ${WATCHMAN.priv}`,
];
const SNMP_ALERTS = ['snmp-server enable traps snmp linkdown linkup', `snmp-server host ${servers.server} version 3 priv ${WATCHMAN.name}`];
const [IF_NAME, IF_STATUS, SYS_NAME] = ['1.3.6.1.2.1.2.2.1.2', '1.3.6.1.2.1.2.2.1.8', '1.3.6.1.2.1.1.5.0'];

const MONITORING: readonly TutorialStep[] = [
  linux('ch23-silence', 'SRV-MUSEE', `snmpget -v2c -c public ${ROUTER} ${SYS_NAME}`, [/^Timeout: No Response from 10\.1\.100\.2/m]),
  settle('ch23-agent', 'R-ORVALLE', [...SNMP_AGENT, 'snmp-server location Local technique, rez-de-chaussee', `snmp-server contact admin@${DOMAIN}`].join('\n')),
  ios('ch23-agent-lu', 'R-ORVALLE', 'show snmp user\nshow snmp group', [/^User name: veilleur$/m, /^Privacy Protocol: AES128$/m, /security model: ?v3 priv/], REFUSED),
  linux('ch23-get', 'SRV-MUSEE', `snmpget ${AS_WATCHMAN} ${ROUTER} ${SYS_NAME}`, [/STRING: "R-ORVALLE/]),
  linux('ch23-interfaces', 'SRV-MUSEE', `snmpwalk ${AS_WATCHMAN} ${ROUTER} ${IF_NAME}\nsnmpwalk ${AS_WATCHMAN} ${ROUTER} ${IF_STATUS}`, [/STRING: "GigabitEthernet0\/0"/, /INTEGER: 1$/m]),
  linux('ch23-faux', 'SRV-MUSEE', `snmpget ${AS_WATCHMAN.replace(WATCHMAN.auth, 'mauvais-secret')} ${ROUTER} ${SYS_NAME}`, [/^snmpget: Authentication failure/m]),
  linux('ch23-sans-chiffrer', 'SRV-MUSEE', `snmpget -v3 -l authNoPriv -u ${WATCHMAN.name} -a SHA -A ${WATCHMAN.auth} ${ROUTER} ${SYS_NAME}`, [/authorizationError/]),
  linux('ch23-ailleurs', 'PC-RESEAU', `snmpget ${AS_WATCHMAN} ${ROUTER} ${SYS_NAME}`, [/Timeout/]),
  settle('ch23-commutateur', 'SW-ACCUEIL', [...SNMP_AGENT, ...SNMP_ALERTS].join('\n')),
  ios('ch23-moteur', 'SW-ACCUEIL', 'show snmp engineID', [/^Local SNMP engineID: [0-9A-F]+$/m], { ...REFUSED, capture: { MOTEUR: /^Local SNMP engineID: ([0-9A-F]+)$/m } }),
  linux('ch23-recepteur', 'SRV-MUSEE', [
    "cat > /etc/snmp/snmptrapd.conf <<'FIN'", `createUser -e 0x$MOTEUR ${WATCHMAN.name} SHA ${WATCHMAN.auth} AES ${WATCHMAN.priv}`, `authUser log ${WATCHMAN.name} priv`, 'FIN',
    'systemctl enable --now snmptrapd', 'systemctl is-active snmptrapd',
  ].join('\n'), [/^active$/m]),
  settle('ch23-debranche', 'SW-ACCUEIL', 'interface FastEthernet0/1\nshutdown'),
  linux('ch23-alerte', 'SRV-MUSEE', 'grep snmptrapd /var/log/syslog | tail -n 2', [/Trap .*6\.3\.1\.1\.5\.3,/], { advanceMs: 3_000 }),
  settle('ch23-rebranche', 'SW-ACCUEIL', 'interface FastEthernet0/1\nno shutdown'),
  settle('ch23-ex-coeur', 'SW-COEUR', SNMP_AGENT.join('\n')),
  settle('ch23-ex-atelier', 'SW-ATELIER', SNMP_AGENT.join('\n')),
  settle('ch23-ex-secours', 'R-SECOURS', SNMP_AGENT.join('\n')),
  linux('ch23-ex-tournee', 'SRV-MUSEE', `for ip in ${admin.gateway} ${SWITCH} ${admin.workshop} ${ROUTER} ${transit.backup}; do snmpget ${AS_WATCHMAN} $ip ${SYS_NAME}; done`, [/(?:.*STRING: "[A-Z-]+.*\n?){5}/]),
];

const RADIUS_ADMIN_SECRET = 'Ressort-Central-2027';
const SAFETY_NET: readonly TutorialStep[] = [
  settle('ch24-archive', 'R-ORVALLE', 'archive\npath flash:orvalle\nmaximum 5\nwrite-memory\nexit'),
  ios('ch24-premiere', 'R-ORVALLE', 'write memory\nshow archive', [/^\[OK\]$/m, /flash:orvalle-1/], REFUSED),
  settle('ch24-basile', 'R-ORVALLE', 'interface GigabitEthernet0/2\ndescription Prise libre\nip ospf cost 500\nexit\nip route 198.51.100.0 255.255.255.0 10.0.0.2'),
  ios('ch24-differences', 'R-ORVALLE', 'show archive config differences flash:orvalle-1 system:running-config', [/^\+ *description Prise libre$/m, /^\+ *ip route 198\.51\.100\.0/m], REFUSED),
  ios('ch24-remplacer', 'R-ORVALLE', 'configure replace flash:orvalle-1 force', [/Rollback Done/i], REFUSED),
  ios('ch24-remplace', 'R-ORVALLE', 'show running-config interface GigabitEthernet0/2\nshow ip route static', [/description Fibre des Reserves/], { forbids: [/Prise libre/, /ip ospf cost/, /198\.51\.100\.0/], shows: [/^S/], head: 9, tail: 2 }),
  settle('ch24-scp', 'R-ORVALLE', 'ip scp server enable'),
  linux('ch24-copie', 'PC-RESEAU', `mkdir -p sauvegardes\nscp -O ${ROUTER}:running-config sauvegardes/r-orvalle.cfg`, [/running-config +100%/], { typed: RADIUS_ADMIN_SECRET }),
  linux('ch24-copie-lue', 'PC-RESEAU', 'ls -l sauvegardes\ngrep hostname sauvegardes/r-orvalle.cfg', [/^hostname R-ORVALLE$/m]),
  ios('ch24-minuteur', 'R-ORVALLE', 'reload in 5', [/^Reload scheduled in 5 minutes by console$/m], { typed: '\n' }),
  settle('ch24-scie', 'R-ORVALLE', 'interface GigabitEthernet0/1\nshutdown'),
  linux('ch24-coupe', 'PC-RESEAU', `ping -c 2 ${ROUTER}`, [/, 100% packet loss/]),
  linux('ch24-attendre', 'PC-RESEAU', `ping -c 2 ${ROUTER}`, [NO_LOSS], { advanceMs: 420_000 }),
  ios('ch24-reparti', 'R-ORVALLE', 'enable\nshow version | include uptime|returned\nshow running-config interface GigabitEthernet0/1', [/^System returned to ROM by reload/m, /^ ip address 10\.1\.100\.2 /m], { typed: ENABLE_SECRET, forbids: [/^ shutdown$/m] }),
  linux('ch24-cles', 'PC-RESEAU', `ssh ${ROUTER} show clock`, [/CET Mon Jan/], { typed: RADIUS_ADMIN_SECRET }),
  ios('ch24-oublie', 'R-ORVALLE', 'show running-config | include scp\nconfigure terminal\nip scp server enable\nend\nwrite memory', [SAVED], REFUSED),
  ios('ch24-minuteur-annule', 'R-ORVALLE', 'reload in 5\nshow reload\nreload cancel\nshow reload', [/^Reload scheduled in \d+ minutes?/m, /SHUTDOWN ABORTED/, /^No reload is scheduled\.$/m], { ...REFUSED, typed: '\n' }),
  settle('ch24-ex-accueil', 'SW-ACCUEIL', 'archive\npath flash:accueil\nmaximum 5\nwrite-memory\nexit\nip scp server enable'),
  ios('ch24-ex-sauver', 'SW-ACCUEIL', 'write memory\nshow archive', [/flash:accueil-1/], REFUSED),
  linux('ch24-ex-copie', 'PC-RESEAU', `scp -O ${SWITCH}:running-config sauvegardes/sw-accueil.cfg\ngrep hostname sauvegardes/*.cfg`, [/sw-accueil\.cfg:hostname SW-ACCUEIL$/m], { typed: ADMINISTRATOR.secret }),
];

const METHOD: readonly TutorialStep[] = [
  settle('ch25-panne-un', 'SW-ACCUEIL', 'interface FastEthernet0/1\nswitchport access vlan 40'),
  powershell('ch25-un-symptome', 'PC-BILLETTERIE', `ping -n 2 ${servers.server}`, [NO_REPLY(2)]),
  ios('ch25-un-physique', 'SW-ACCUEIL', 'show interfaces FastEthernet0/1 switchport', [/^Access Mode VLAN: 40 \(VISITEURS\)$/m], REFUSED),
  settle('ch25-un-repare', 'SW-ACCUEIL', 'interface FastEthernet0/1\nswitchport access vlan 10'),
  powershell('ch25-un-verif', 'PC-BILLETTERIE', `ipconfig /release\nipconfig /renew\nping -n 2 ${servers.server}`, [REPLIES(2)], { tail: 4, head: 0 }),
  settle('ch25-panne-deux', 'R-ORVALLE', 'interface GigabitEthernet0/2\nip ospf hello-interval 5'),
  linux('ch25-deux-symptome', 'PC-RESEAU', `ping -c 2 ${reserve.desk}\ntraceroute -n -m 4 ${reserve.desk}`, [/, 100% packet loss/], { advanceMs: 60_000 }),
  ios('ch25-deux-couches', 'R-ORVALLE', `show ip interface brief\nping ${fibre.reserve}`, [/^GigabitEthernet0\/2 +10\.0\.0\.1 +YES \S+ +up +up$/m, /^Success rate is (?:80|100) percent/m], REFUSED),
  ios('ch25-deux-voisins', 'R-ORVALLE', 'show ip ospf neighbor\nshow ip route ospf', [/^2\.2\.2\.2 /m], { forbids: [/^3\.3\.3\.3 /m], tail: 2, head: 6, shows: [/^O/, /^Gateway/] }),
  ios('ch25-deux-comparer', 'R-ORVALLE', 'show ip ospf interface GigabitEthernet0/2 | include Timer', [/Hello 5, Dead 20/], REFUSED),
  ios('ch25-deux-comparer-reserves', 'R-RESERVES', 'show ip ospf interface GigabitEthernet0/2 | include Timer', [/Hello 10, Dead 40/], REFUSED),
  settle('ch25-deux-repare', 'R-ORVALLE', 'interface GigabitEthernet0/2\nno ip ospf hello-interval'),
  linux('ch25-deux-verif', 'PC-RESEAU', `ping -c 2 ${reserve.desk}`, [NO_LOSS], { advanceMs: 60_000 }),
  settle('ch25-span', 'SW-ATELIER', 'monitor session 1 source interface FastEthernet0/1\nmonitor session 1 destination interface FastEthernet0/2'),
  ios('ch25-span-vu', 'SW-ATELIER', 'show monitor session 1', [/^Source Ports/m, /Both +: Fa0\/1$/m, /^Destination Ports +: Fa0\/2$/m], REFUSED),
  linux('ch25-ecoute', 'PC-RESEAU', 'tcpdump -i eth0 -w direction.pcap &', [/^tcpdump: listening on eth0/m]),
  powershell('ch25-direction', 'PC-DIRECTION', 'Test-NetConnection 10.1.50.21 -Port 80', [/TcpTestSucceeded +: False/]),
  linux('ch25-ecoute-lue', 'PC-RESEAU', 'kill %1; sleep 1\ntcpdump -n -r direction.pcap host 10.1.50.21', [/10\.1\.50\.21\.80: Flags \[S\]/]),
  settle('ch25-span-fin', 'SW-ATELIER', 'no monitor session 1'),
  settle('ch25-ex-panne', 'SW-COEUR', 'interface Port-channel1\nswitchport trunk allowed vlan remove 10'),
  powershell('ch25-ex-symptome', 'PC-BILLETTERIE', `ping -n 2 ${servers.server}`, [NO_REPLY(2)], { advanceMs: 30_000 }),
  ios('ch25-ex-diagnostic', 'SW-COEUR', 'show interfaces trunk', [/^Po1 +20,40,50,99$/m], REFUSED),
  settle('ch25-ex-repare', 'SW-COEUR', 'interface Port-channel1\nswitchport trunk allowed vlan add 10'),
  powershell('ch25-ex-verif', 'PC-BILLETTERIE', `ping -n 2 ${servers.server}`, [REPLIES(2)], { advanceMs: 60_000 }),
];

const RESERVE_SWITCH = '10.2.0.3';
const RESERVE_STANDARD = (source: string, last: number): string[] => [
  ...REMOTE_ACCESS, 'security passwords min-length 10', ...GUARDED_LINES(last), 'exit', ...CLOCK, ...NTP_KEY, `ntp source ${source}`,
  QUIET_CONSOLE, ...LOGGING(source), ...CONFIG_JOURNAL, ...SNMP_AGENT, `snmp-server contact admin@${DOMAIN}`, 'ip scp server enable',
];

const PRACTICAL: readonly TutorialStep[] = [
  settle('ch26-commutateur-adresse', 'SW-RESERVES', `interface vlan 1\nip address ${RESERVE_SWITCH} ${MUSEUM.mask}\nno shutdown\nexit\nip default-gateway ${reserve.gateway}`, [/./]),
  settle('ch26-routeur', 'R-RESERVES', RESERVE_STANDARD('GigabitEthernet0/1', 4).join('\n')),
  settle('ch26-commutateur', 'SW-RESERVES', RESERVE_STANDARD('Vlan1', 15).join('\n')),
  settle('ch26-archives', 'R-RESERVES', 'archive\npath flash:reserves\nmaximum 5\nwrite-memory'),
  linux('ch26-ssh', 'PC-RESEAU', `for ip in ${reserve.gateway} ${RESERVE_SWITCH}; do nc -vz -w 2 $ip 22; nc -vz -w 2 $ip 23; done`, [/10\.2\.0\.1 22 .*succeeded/, /10\.2\.0\.3 22 .*succeeded/, /10\.2\.0\.3 port 23 .*refused/], { advanceMs: 900_000 }),
  linux('ch26-connexion', 'PC-RESEAU', `ssh ${RESERVE_SWITCH}`, [/^Clock is synchronized/m], { typed: `${ADMINISTRATOR.secret}\nshow ntp status\nexit`, head: 6, tail: 4 }),
  linux('ch26-intrus', 'PC-RESERVES', `ssh ${ADMINISTRATOR.name}@${RESERVE_SWITCH}`, [/Connection refused/]),
  linux('ch26-serveur', 'SRV-MUSEE', `ls /var/log/reseau\nfor ip in ${reserve.gateway} ${RESERVE_SWITCH}; do snmpget ${AS_WATCHMAN} $ip ${SYS_NAME}; done\nchronyc clients | grep "^10.2"`, [/10\.2\.0\.1\.log/, /10\.2\.0\.3\.log/, /"R-RESERVES/, /"SW-RESERVES/, /^10\.2\.0\.1 /m]),
  ...(['R-ORVALLE', 'R-SECOURS', 'R-RESERVES', 'SW-COEUR', 'SW-ACCUEIL', 'SW-ATELIER', 'SW-RESERVES'] as const).map((device) =>
    ios(`ch26-sauver-${device.toLowerCase()}`, device, 'write memory', [SAVED], REFUSED)),
];

export const PART_THREE_STEPS: readonly TutorialStep[] = withFirstEnable([
  ...SECURE_SHELL, ...WHO_MAY_DO_WHAT, ...ONE_BOOK_OF_ACCOUNTS, ...CLOCKS, ...LOGS, ...MONITORING, ...SAFETY_NET, ...METHOD, ...PRACTICAL,
]);

function withFirstEnable(steps: readonly TutorialStep[]): readonly TutorialStep[] {
  const seen = new Set<string>();
  return steps.map((step) => {
    if (step.kind !== 'ios' || seen.has(step.device)) return step;
    seen.add(step.device);
    if (/^enable(\n|$)/.test(step.input)) return step;
    return { ...step, input: `enable\n${step.input}`, typed: step.typed ?? ENABLE_SECRET };
  });
}
