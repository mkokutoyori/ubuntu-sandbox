import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, ios, linux, vrp } from '@/labs/tutorial/deviceSteps';
import { MILLS } from '../../plan';
import { FORTIOS_REFUSED, SILENT, VRP_REFUSED } from '../listening';
import { IOS_SAVED, VRP_SAVED } from './shared';
import { MANAGER, OLD_CISCO_SSH } from './hardening';

const { treval, kermaric, ancelin, brezac } = MILLS;
const FACTORY_ACCOUNTS = ['alice', 'bob', 'carl', 'dave'] as const;
const PUBLIC_KEY = /^(ssh-ed25519 \S+ \S+)$/m;

const COLLECT = [
  '#!/bin/bash',
  '# collecte.sh : photographie les quatre passerelles, sans rien modifier',
  'dossier=/root/audit/$(date +%F)',
  'mkdir -p $dossier',
  `cisco="${OLD_CISCO_SSH}"`,
  '',
  'prendre() {',
  '  nom=$1; qui=$2; options=$3; commande=$4',
  '  echo "### $(date "+%F %T") $nom : $commande" >> $dossier/$nom.txt',
  '  sshpass -e ssh -o StrictHostKeyChecking=accept-new $options $qui "$commande" >> $dossier/$nom.txt 2>&1',
  '}',
  '',
  `for c in "show version" "show clock" "show running-config" "show crypto session" "show crypto ikev2 sa"; do`,
  `  prendre kermaric ${MANAGER.login}@${kermaric.lanGateway} "$cisco" "$c"`,
  'done',
  `for c in "display version" "display clock" "display current-configuration" "display ike sa" "display local-user"; do`,
  `  prendre ancelin ${MANAGER.login}@${ancelin.lanGateway} "" "$c"`,
  'done',
  `for c in "get system status" "show vpn ipsec phase1-interface" "show vpn ipsec phase2-interface" "show firewall policy" "show system admin" "get vpn ipsec tunnel summary"; do`,
  `  prendre treval admin@${treval.lanGateway} "" "$c"`,
  'done',
  `for c in "ipsec version" "date" "cat /etc/ipsec.conf" "ls -l /etc/ipsec.secrets" "ipsec statusall" "iptables -S" "ss -lntu"; do`,
  `  prendre brezac root@${brezac.lanGateway} "" "$c"`,
  'done',
  'cd $dossier && sha256sum *.txt > empreintes.sha256',
  'wc -l *.txt',
].join('\n');

const policyLines = "grep -E '^    edit|name|srcaddr|dstaddr|service|status'";

export const AUDIT: readonly TutorialStep[] = [
  fortios('ch26-coulisses', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-MAINTENANCE"\nset interface "wan1"\nset ike-version 1\nset mode aggressive\nset peertype any\nset proposal 3des-md5\nset dhgrp 2\nset remote-gw 198.51.100.77\nset psksecret "maintenance"\nnext\nend\nconfig vpn ipsec phase2-interface\nedit "VPN-MAINTENANCE-P2"\nset phase1name "VPN-MAINTENANCE"\nset proposal 3des-md5\nset pfs disable\nset src-subnet 0.0.0.0 0.0.0.0\nset dst-subnet 0.0.0.0 0.0.0.0\nnext\nend\nconfig firewall policy\nedit 99\nset name "Maintenance-meuniere"\nset srcintf "VPN-MAINTENANCE"\nset dstintf "port1"\nset srcaddr "all"\nset dstaddr "all"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nend', [/new entry 'VPN-MAINTENANCE' added/, /new entry '99' added/], { ...FORTIOS_REFUSED, head: 0, tail: 0 }),

  linux('ch26-cle-auditeur', 'SRV-ERP', "ssh-keygen -q -t ed25519 -N '' -C auditeur -f /root/.ssh/id_ed25519\ncat /root/.ssh/id_ed25519.pub", [PUBLIC_KEY], { capture: { CLE_AUDITEUR: PUBLIC_KEY } }),
  linux('ch26-cle-brezac', 'GW-BREZAC', "mkdir -p /root/.ssh && chmod 700 /root/.ssh\necho '$CLE_AUDITEUR' >> /root/.ssh/authorized_keys\nchmod 600 /root/.ssh/authorized_keys", SILENT),
  linux('ch26-script', 'SRV-ERP', `cat > /root/collecte.sh <<'EOF'\n${COLLECT}\nEOF\nchmod 700 /root/collecte.sh`, SILENT),
  linux('ch26-collecter', 'SRV-ERP', `export SSHPASS=${MANAGER.password}\n/root/collecte.sh`, [/ancelin\.txt/, /brezac\.txt/, /kermaric\.txt/, /treval\.txt/, /total/]),
  linux('ch26-preuves', 'SRV-ERP', 'cd /root/audit/*/\ncat empreintes.sha256\nsha256sum -c empreintes.sha256\nhead -n 6 treval.txt', [/^treval\.txt: OK$/m, /Version: FortiGate/], { forbids: [/FAILED/] }),
  linux('ch26-echecs', 'SRV-ERP', "grep -c '^###' *.txt\ngrep -l -i -E 'denied|refused|unable|timed out' *.txt || echo 'aucun echec de collecte'", [/aucun echec de collecte/, /treval\.txt:6/]),

  linux('ch26-inventaire-treval', 'SRV-ERP', "grep -E '^    edit \"VPN-[A-Z]*\"|remote-gw' treval.txt", [/VPN-MAINTENANCE/, /198\.51\.100\.77/]),
  linux('ch26-inventaire-autres', 'SRV-ERP', "grep -E '^crypto map|set peer' kermaric.txt\ngrep -E '^ike peer|remote-address' ancelin.txt\ngrep -E '^conn|right=' brezac.txt", [/set peer 203\.0\.113\.14/, /ike peer TREVAL/, /right=203\.0\.113\.2/]),
  linux('ch26-oublie', 'SRV-ERP', "sed -n '/edit \"VPN-MAINTENANCE\"/,/next/p' treval.txt | grep -v psksecret\ngrep MAINTENANCE treval.txt | tail -n 2", [/set mode aggressive/, /set proposal 3des-md5/, /selectors\(total,up\): 1\/0/]),
  linux('ch26-oublie-politique', 'SRV-ERP', "grep -B 2 -A 11 'srcintf \"VPN-MAINTENANCE\"' treval.txt", [/set srcaddr "all"/, /set service "ALL"/]),

  linux('ch26-algorithmes', 'SRV-ERP', "grep -n -i -E '3des|md5|sha1|aggressive|ike-version 1|keyexchange=ikev1|undo version 2' *.txt | grep -v -i 'algorithms:'", [/treval\.txt:\d+: +set proposal 3des-md5/]),
  linux('ch26-comptes', 'SRV-ERP', "grep -E '^username|enable secret' kermaric.txt | cut -d ' ' -f 1-4\nsed -n '/display local-user/,$p' ancelin.txt\ngrep -A 5 'system admin' treval.txt | grep -E 'edit|trusthost'", [/username alice/, /dave +A +ssh/, /trusthost1/]),
  linux('ch26-politiques', 'SRV-ERP', `sed -n '/show firewall policy/,/show system admin/p' treval.txt | ${policyLines} | paste -d ' ' - - - - - | tr -s ' '`, [/Kermaric-vers-Treval.*"ALL"/]),
  linux('ch26-horloges', 'SRV-ERP', "for f in kermaric ancelin treval brezac; do echo \"== $f\"; grep -A 2 -E 'show clock|display clock|system status|: date' $f.txt | grep -E '[0-9]:[0-9]'; grep -h 'System time' $f.txt; done", [/== treval[\s\S]*System time/, /UTC/]),
  linux('ch26-portes', 'SRV-ERP', "grep -A 40 'ip access-list extended PORTE' kermaric.txt | grep -c -E 'permit (udp|esp) any'\ngrep -E '^-P|-p (udp|esp)' brezac.txt\ngrep '/etc/ipsec.secrets$' brezac.txt", [/^0$/m, /-P INPUT DROP/, /^-rw-------/m]),

  fortios('ch26-suite-fgt', 'FGT-TREVAL', 'config firewall policy\ndelete 99\nend\nconfig vpn ipsec phase2-interface\ndelete "VPN-MAINTENANCE-P2"\nend\nconfig vpn ipsec phase1-interface\ndelete "VPN-MAINTENANCE"\nend\nget vpn ipsec tunnel summary', [/VPN-KERMARIC/], { forbids: [/MAINTENANCE' /, /Command fail|command parse error|Unknown action/i] }),
  ios('ch26-suite-cisco', 'R-KERMARIC', `configure terminal\n${FACTORY_ACCOUNTS.map((name) => `no username ${name}`).join('\n')}\nend\nwrite memory\nshow running-config | include username`, [...IOS_SAVED, /username gerant/], { forbids: [/^%/m, /username alice (?:secret|priv)/] }),
  vrp('ch26-suite-huawei', 'R-ANCELIN', `system-view\naaa\n${FACTORY_ACCOUNTS.map((name) => `undo local-user ${name}`).join('\n')}\nquit\nquit\nsave\ndisplay local-user`, [...VRP_SAVED, /Total 1 user/], VRP_REFUSED),
  linux('ch26-suite-controle', 'SRV-ERP', "rm -r /root/audit\n/root/collecte.sh > /dev/null\ncd /root/audit/*/\ngrep -c MAINTENANCE treval.txt\ngrep -h -o -w -E 'alice|bob|carl|dave' *.txt | sort -u | wc -l", [/^0\n0$/m]),
];
