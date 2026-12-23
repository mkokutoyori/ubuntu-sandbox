import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error))[\s\S]*$/i;

export const PART_THREE_STEPS: readonly TutorialStep[] = [
  host('ch11-avant-dhcp', 'PC-SALLE', 'ip -4 addr show eth0', [/eth0/]),
  fortios('ch11-dhcp', [
    'config system interface', 'edit port3', 'set allowaccess ping', 'next', 'end',
    'config system dhcp server', 'edit 1', 'set interface "port3"', 'set default-gateway 192.168.30.1', 'set netmask 255.255.255.0', 'set lease-time 86400',
    'config ip-range', 'edit 1', 'set start-ip 192.168.30.100', 'set end-ip 192.168.30.199', 'next', 'end',
    'set dns-service default', 'set status enable', 'next', 'end',
    'show system dhcp server',
  ].join('\n'), [ACCEPTED]),
  host('ch11-dhclient', 'PC-SALLE', 'dhclient -v eth0\nip -4 addr show eth0\nip route show', [/inet 192\.168\.30\.1\d\d\/24/, /default via 192\.168\.30\.1/], { capture: { MAC: /link\/ether ([0-9a-f:]{17})/ } }),
  host('ch11-mac', 'PC-SALLE', 'ip link show eth0', [/link\/ether [0-9a-f:]{17}/], { capture: { MAC: /link\/ether ([0-9a-f:]{17})/ } }),
  fortios('ch11-reservation', [
    'config system dhcp server', 'edit 1', 'config reserved-address', 'edit 1', 'set ip 192.168.30.50', 'set mac $MAC', 'set description "Poste de la salle de reunion"', 'next', 'end', 'next', 'end',
    'execute dhcp lease-clear all',
  ].join('\n'), [ACCEPTED]),
  host('ch11-dhclient-reserve', 'PC-SALLE', 'dhclient -v eth0\nip -4 addr show eth0', [/inet 192\.168\.30\.50\/24/]),
  fortios('ch11-dns', [
    'config system dns', 'set primary 198.51.100.10', 'set secondary 198.51.100.11', 'end',
    'config system dns-server', 'edit "port3"', 'set mode recursive', 'next', 'end',
    'config system dns-database', 'edit "brumevent"', 'set domain "brumevent.local"', 'set type primary', 'set view shadow', 'set authoritative disable',
    'config dns-entry', 'edit 1', 'set hostname "srv-web"', 'set ip 192.168.20.10', 'next', 'edit 2', 'set hostname "fgt"', 'set ip 192.168.30.1', 'next', 'end', 'next', 'end',
    'show system dns-database',
  ].join('\n'), [ACCEPTED]),
  host('ch11-dig', 'PC-SALLE', 'dig @192.168.30.1 srv-web.brumevent.local', [/^srv-web\.brumevent\.local\.\s+\d+\s+IN\s+A\s+192\.168\.20\.10$/m]),
  fortios('ch11-ntp', 'config system ntp\nset ntpsync enable\nset type custom\nconfig ntpserver\nedit 1\nset server 198.51.100.10\nnext\nend\nend\ndiagnose sys ntp status', [ACCEPTED]),

  fortios('ch12-urlfilter', [
    'config webfilter urlfilter', 'edit 1', 'set name "Sites-interdits"',
    'config entries', 'edit 1', 'set url "example.com"', 'set type simple', 'set action block', 'next',
    'edit 2', 'set url "*.example.org"', 'set type wildcard', 'set action block', 'next', 'end', 'next', 'end',
    'show webfilter urlfilter',
  ].join('\n'), [ACCEPTED]),
  fortios('ch12-profil-web', [
    'config webfilter profile', 'edit "WEB-Agence"', 'set feature-set flow', 'set comment "Filtrage web de la Caisse"',
    'config web', 'set urlfilter-table 1', 'end', 'set log-all-url enable', 'next', 'end',
    'show webfilter profile "WEB-Agence"',
  ].join('\n'), [/config ftgd-wf/, /set category 26\s+set action block/], { head: 28, tail: 9, forbids: [/Command fail|Unknown action/] }),
  fortios('ch12-politique-utm', [
    'config firewall policy', 'edit 1', 'set utm-status enable', 'set inspection-mode flow',
    'set webfilter-profile "WEB-Agence"', 'set ssl-ssh-profile "certificate-inspection"', 'next', 'end',
    'show firewall policy 1',
  ].join('\n'), [ACCEPTED]),
  host('ch12-curl-bloque', 'PC-ADMIN', 'curl -sS -m 5 -H "Host: example.com" http://198.51.100.10/', [/Web Page Blocked/], { forbids: [/Bienvenue/] }),
  host('ch12-curl-passe', 'PC-ADMIN', 'curl -sS -m 5 -H "Host: autre-site.test" http://198.51.100.10/', [/Bienvenue sur Internet/]),
  fortios('ch12-journal-utm', 'execute log filter category 3\nexecute log filter field action "blocked"\nexecute log display', [ACCEPTED], { head: 4, tail: 2 }),
  host('ch12-categorie', 'PC-ADMIN', 'curl -sS -m 5 -H "Host: www.casino.example" http://198.51.100.10/', [/Category: Gambling/, /:8020\/[0-9a-f]+">Proceed/], { forbids: [/Bienvenue/] }),
  host('ch12-fichiers-pieges', 'INTERNET', [
    "printf 'MZ\\x90\\x00\\x03\\x00\\x00\\x00\\x04\\x00' | sudo tee /var/www/site/photo.jpg >/dev/null",
    "printf '\\xff\\xd8\\xff\\xe0 vraie image' | sudo tee /var/www/site/vraie.jpg >/dev/null",
    'ls -l /var/www/site',
  ].join('\n'), [ACCEPTED]),
  fortios('ch12-profil-fichiers', [
    'config file-filter profile', 'edit "FICHIERS-Agence"', 'set feature-set flow', 'set log enable',
    'config rules', 'edit "Pas-d-executables"', 'set protocol http ftp', 'set action block', 'set direction any', 'set file-type "exe" "msi"', 'next', 'end',
    'next', 'end',
    'config firewall policy', 'edit 1', 'set file-filter-profile "FICHIERS-Agence"', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  host('ch12-test-piege', 'PC-ADMIN', 'curl -sS -m 5 http://198.51.100.10/photo.jpg', [/File Blocked/], { forbids: [/^MZ/m] }),
  host('ch12-test-vraie', 'PC-ADMIN', 'curl -sS -m 5 http://198.51.100.10/vraie.jpg', [/vraie image/]),
  fortios('ch12-versions', 'diagnose autoupdate versions', [ACCEPTED], { head: 10, tail: 2 }),

  fortios('tp3-entree', [
    'config webfilter urlfilter', 'edit 1', 'config entries', 'edit 3', 'set url "*.jeux-en-ligne.test"', 'set type wildcard', 'set action block', 'next', 'end', 'next', 'end',
    'show webfilter urlfilter',
  ].join('\n'), [/set url "\*\.jeux-en-ligne\.test"/], { head: 1, tail: 12, shows: [/new entry/] }),
  host('tp3-test-bloque', 'PC-ADMIN', 'curl -sS -m 5 -H "Host: www.jeux-en-ligne.test" http://198.51.100.10/', [/Web Page Blocked/], { forbids: [/Bienvenue/] }),
  host('tp3-test-temoin', 'PC-ADMIN', 'curl -sS -m 5 -H "Host: www.autre-site.test" http://198.51.100.10/', [/Bienvenue sur Internet/]),
  fortios('tp3-journal', 'execute log filter category 3\nexecute log filter field action "blocked"\nexecute log display', [/jeux-en-ligne\.test/, /profile="WEB-Agence"/], { head: 4, tail: 1 }),
];
