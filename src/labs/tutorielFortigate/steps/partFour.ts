import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error))[\s\S]*$/i;
const FGT2 = 'FGT-02';
const KEY = 'CleDeLaCaisse2026!';

const phase1 = (device: string, remote: string, key = KEY) => fortios(`${device === FGT2 ? 'ch14-p1-valmont' : 'ch14-p1-brumevent'}`, [
  'config vpn ipsec phase1-interface', 'edit "VPN-Valmont"', 'set interface "wan1"', 'set ike-version 2', 'set peertype any', 'set net-device disable',
  'set proposal aes256-sha256', 'set dhgrp 14', `set remote-gw ${remote}`, `set psksecret "${key}"`, 'set dpd on-idle', 'next', 'end',
  'show vpn ipsec phase1-interface',
].join('\n'), [/set remote-gw/, /set ike-version 2/], {}, device);

export const PART_FOUR_STEPS: readonly TutorialStep[] = [
  fortios('ch14-valmont-base', [
    'config system global', 'set hostname FGT-02', 'end',
    'config system interface',
    'edit wan1', 'set alias "INTERNET"', 'set mode static', 'set ip 203.0.113.6 255.255.255.252', 'set allowaccess ping', 'next',
    'edit port1', 'set alias "LAN-Valmont"', 'set mode static', 'set ip 10.50.0.1 255.255.255.0', 'set allowaccess ping https ssh', 'next', 'end',
    'config router static', 'edit 1', 'set gateway 203.0.113.5', 'set device "wan1"', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  fortios('ch14-ping-valmont', 'execute ping 203.0.113.6', [/5 packets transmitted, 5 packets received, 0% packet loss/], { head: 2, tail: 3 }),
  host('ch14-avant-tunnel', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/100% packet loss/]),
  phase1('FGT-01', '203.0.113.6'),
  phase1(FGT2, '203.0.113.2'),
  fortios('ch14-p2-brumevent', [
    'config vpn ipsec phase2-interface', 'edit "VPN-Valmont-P2"', 'set phase1name "VPN-Valmont"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14',
    'set src-subnet 192.168.10.0 255.255.255.0', 'set dst-subnet 10.50.0.0 255.255.255.0', 'set auto-negotiate enable', 'next', 'end',
    'show vpn ipsec phase2-interface',
  ].join('\n'), [/set dst-subnet 10\.50\.0\.0 255\.255\.255\.0/]),
  fortios('ch14-p2-valmont', [
    'config vpn ipsec phase2-interface', 'edit "VPN-Valmont-P2"', 'set phase1name "VPN-Valmont"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14',
    'set src-subnet 10.50.0.0 255.255.255.0', 'set dst-subnet 192.168.10.0 255.255.255.0', 'set auto-negotiate enable', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  fortios('ch14-objets-routes-brumevent', [
    'config firewall address', 'edit "NET-VALMONT"', 'set subnet 10.50.0.0 255.255.255.0', 'next', 'end',
    'config router static', 'edit 10', 'set dst 10.50.0.0 255.255.255.0', 'set device "VPN-Valmont"', 'next', 'end',
    'config firewall policy',
    'edit 20', 'set name "Brumevent-vers-Valmont"', 'set srcintf "port1"', 'set dstintf "VPN-Valmont"', 'set srcaddr "LAN-Postes"', 'set dstaddr "NET-VALMONT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next',
    'edit 21', 'set name "Valmont-vers-Brumevent"', 'set srcintf "VPN-Valmont"', 'set dstintf "port1"', 'set srcaddr "NET-VALMONT"', 'set dstaddr "LAN-Postes"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch14-objets-routes-valmont', [
    'config firewall address', 'edit "NET-VALMONT"', 'set subnet 10.50.0.0 255.255.255.0', 'next', 'edit "NET-BRUMEVENT"', 'set subnet 192.168.10.0 255.255.255.0', 'next', 'end',
    'config router static', 'edit 10', 'set dst 192.168.10.0 255.255.255.0', 'set device "VPN-Valmont"', 'next', 'end',
    'config firewall policy',
    'edit 20', 'set name "Valmont-vers-Brumevent"', 'set srcintf "port1"', 'set dstintf "VPN-Valmont"', 'set srcaddr "NET-VALMONT"', 'set dstaddr "NET-BRUMEVENT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next',
    'edit 21', 'set name "Brumevent-vers-Valmont"', 'set srcintf "VPN-Valmont"', 'set dstintf "port1"', 'set srcaddr "NET-BRUMEVENT"', 'set dstaddr "NET-VALMONT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  host('ch14-ping-tunnel', 'PC-ADMIN', 'ping -c 3 -W 1 10.50.0.10', [/3 received, 0% packet loss/]),
  fortios('ch14-resume-tunnel', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/1/]),
  fortios('ch14-detail-tunnel', 'diagnose vpn tunnel list', [/VPN-Valmont/], { head: 14, tail: 4 }),
  fortios('ch14-sniffer-esp', "diagnose sniffer packet wan1 'udp port 4500 or esp' 4 4", [ACCEPTED]),

  fortios('tp4-panne1-cle', 'config vpn ipsec phase1-interface\nedit "VPN-Valmont"\nset psksecret "UneAutreCle0000!"\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED]),
  fortios('tp4-panne1-etat', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/0/]),
  host('tp4-panne1-ping', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/100% packet loss/]),
  fortios('tp4-panne1-reparation', 'config vpn ipsec phase1-interface\nedit "VPN-Valmont"\nset psksecret "CleDeLaCaisse2026!"\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED]),
  host('tp4-panne1-verif', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/0% packet loss/]),
  fortios('tp4-panne2-selecteur', 'config vpn ipsec phase2-interface\nedit "VPN-Valmont-P2"\nset dst-subnet 192.168.99.0 255.255.255.0\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED], {}, FGT2),
  fortios('tp4-panne2-etat', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/0/]),
  fortios('tp4-panne2-reparation', 'config vpn ipsec phase2-interface\nedit "VPN-Valmont-P2"\nset dst-subnet 192.168.10.0 255.255.255.0\nnext\nend\ndiagnose vpn ike gateway clear name VPN-Valmont', [ACCEPTED], {}, FGT2),
  host('tp4-panne2-verif', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/0% packet loss/]),
  fortios('tp4-panne3-politique', 'config firewall policy\ndelete 21\nend', [ACCEPTED], {}, FGT2),
  host('tp4-panne3-ping', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/100% packet loss/]),
  fortios('tp4-panne3-etat', 'get vpn ipsec tunnel summary', [/selectors\(total,up\): 1\/1/]),
  fortios('tp4-panne3-reparation', [
    'config firewall policy', 'edit 21', 'set name "Brumevent-vers-Valmont"', 'set srcintf "VPN-Valmont"', 'set dstintf "port1"', 'set srcaddr "NET-BRUMEVENT"', 'set dstaddr "NET-VALMONT"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT2),
  host('tp4-panne3-verif', 'PC-ADMIN', 'ping -c 2 -W 1 10.50.0.10', [/0% packet loss/]),
];
