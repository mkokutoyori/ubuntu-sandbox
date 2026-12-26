import type { TutorialStep } from '@/labs/tutorial/engine';
import { administrator, dotted, fortios, ios, linux, vrp } from '@/labs/tutorial/deviceSteps';
import { MILLS, RECIPE_FILE, SALES_ACCOUNT } from './plan';

const { treval, extranet, kermaric, ancelin, brezac, core, hotel } = MILLS;
const SETTLE_MS = 60_000;
const NO_LOSS = /, 0% packet loss/;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const internetWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('operateur', 'R-OUEST', 'show ip interface brief', [new RegExp(dotted(treval.gateway)), new RegExp(dotted(extranet.gateway)), new RegExp(dotted(core.west))], { advanceMs: SETTLE_MS }),
  linux('hotel-extranet', 'NOMADE-LNX', `ping -c 2 ${extranet.public}`, [NO_LOSS]),
  administrator('hotel-windows', 'NOMADE-WIN', `ping -n 2 ${extranet.public}`, [/Received = 2, Lost = 0/]),
]);

const dropboxIsOpen = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('casier', 'NOMADE-LNX', `curl -s ftp://${SALES_ACCOUNT.login}:${SALES_ACCOUNT.password}@${extranet.public}/${RECIPE_FILE}`, [/CONFIDENTIEL/]),
]);

const dropboxIsClosed = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('casier-ferme', 'NOMADE-LNX', `nc -zv -w 3 ${extranet.public} 21`, [/refused/]),
]);

const theBenchListens = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('oreille', 'ECOUTE', `ping -c 1 ${extranet.public} > /dev/null; tcpdump -i eth0 -n -c 2 icmp & ping -c 1 ${extranet.public}`, [/ICMP echo request/]),
  linux('erp', 'SRV-ERP', 'curl -s http://127.0.0.1/', [/commandes de farine/]),
  linux('laboratoire', 'SRV-LABO', 'curl -s http://127.0.0.1/', [/analyses des bles/]),
]);

const gatewaysAreBlank = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('kermaric-vierge', 'R-KERMARIC', 'show ip interface brief', [/^GigabitEthernet0\/0 +unassigned/m]),
  vrp('ancelin-vierge', 'R-ANCELIN', 'display ip interface brief', [/^GigabitEthernet0\/0\/0 +unassigned/m]),
  fortios('treval-vierge', 'FGT-TREVAL', 'get router info routing-table static', [/^No route available$/m]),
  linux('brezac-vierge', 'GW-BREZAC', 'ip -br address show eth0', [/^eth0 +UP/m], { forbids: [new RegExp(dotted(brezac.public))] }),
]);

const gatewaysReachEachOther = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('tour', 'GW-BREZAC', `for ip in ${treval.public} ${kermaric.public} ${ancelin.public} ${hotel.public}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, 0% packet loss.*\n?){4}/m], { advanceMs: SETTLE_MS }),
  fortios('treval-kermaric', 'FGT-TREVAL', `execute ping ${kermaric.public}`, [NO_LOSS]),
  administrator('passerelle-treval', 'PC-DIRECTION', `ping -n 2 ${treval.lanGateway}`, [/Received = 2, Lost = 0/]),
  administrator('passerelle-kermaric', 'PC-KERMARIC', `ping -n 2 ${kermaric.lanGateway}`, [/Received = 2, Lost = 0/]),
  linux('passerelle-ancelin', 'PC-ANCELIN', `ping -c 2 ${ancelin.lanGateway}`, [NO_LOSS]),
  linux('passerelle-brezac', 'SRV-LABO', `ping -c 2 ${brezac.lanGateway}`, [NO_LOSS]),
]);

const ancelinCannotReachBrezac = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('sans-tunnel', 'PC-ANCELIN', `ping -c 2 ${brezac.server}`, [/100% packet loss/]),
]);

const ancelinReachesBrezac = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('tunnel-ancelin-brezac', 'PC-ANCELIN', `ping -c 3 ${brezac.server}`, [/3 packets transmitted, [23] received/]),
  linux('tunnel-brezac-ancelin', 'SRV-LABO', `ping -c 2 ${ancelin.desk}`, [NO_LOSS]),
]);

const kermaricReachesAncelin = (lab: string): readonly TutorialStep[] => health(lab, [
  administrator('tunnel-kermaric-ancelin', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [/Received = 2, Lost = 0/]),
  ios('phase-1', 'R-KERMARIC', 'show crypto isakmp sa', [/203\.0\.113\.14 .*QM_IDLE/]),
  linux('recette-par-le-tunnel', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [NO_LOSS]),
]);

const kermaricReachesTreval = (lab: string): readonly TutorialStep[] => health(lab, [
  administrator('tunnel-kermaric-treval', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [/Received = 2, Lost = 0/]),
  administrator('tunnel-treval-kermaric', 'PC-DIRECTION', `ping -n 2 ${kermaric.desk}`, [/Received = 2, Lost = 0/]),
  administrator('commandes', 'PC-KERMARIC', `curl.exe -s http://${treval.server}/`, [/commandes de farine/]),
]);

const theTriangleIsClosed = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('ancelin-partout', 'PC-ANCELIN', `for ip in ${kermaric.desk} 10.21.0.1 ${treval.server}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, 0% packet loss.*\n?){3}/m]),
  linux('treval-partout', 'SRV-ERP', `for ip in ${kermaric.desk} 10.21.0.1 ${ancelin.desk}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, 0% packet loss.*\n?){3}/m]),
  administrator('kermaric-internet', 'PC-KERMARIC', `ping -n 2 ${extranet.public}`, [/Received = 2, Lost = 0/]),
  administrator('catalogue', 'PC-KERMARIC', `curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download}" http://${treval.server}/catalogue.txt`, [/^200 20000$/m]),
]);

const brezacReachesTreval = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('brezac-appelle', 'SRV-LABO', `ping -c 3 ${treval.desk}`, [/3 packets transmitted, [23] received/]),
  linux('brezac-commandes', 'SRV-LABO', `curl -s http://${treval.server}/`, [/commandes de farine/]),
  linux('treval-appelle-brezac', 'SRV-ERP', `ping -c 2 ${brezac.server}`, [NO_LOSS]),
  linux('brezac-associations', 'GW-BREZAC', 'ipsec status', [/ROUTED, TUNNEL/, /INSTALLED, TUNNEL, reqid 1, ESP SPIs/]),
]);

const theFourMillsTalk = (lab: string): readonly TutorialStep[] => health(lab, [
  administrator('kermaric-ancelin', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [/Received = 2, Lost = 0/]),
  administrator('kermaric-treval', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [/Received = 2, Lost = 0/]),
  ios('sessions', 'R-KERMARIC', 'enable\nshow crypto session', [/UP-ACTIVE\nPeer: 203\.0\.113\.14/, /UP-ACTIVE\nPeer: 203\.0\.113\.2 /]),
]);

const certificatesAreTrusted = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('tunnel-par-certificats', 'R-KERMARIC', 'show crypto ikev2 sa', [/Auth sign: RSA, Auth verify: RSA/]),
  linux('liste-publiee', 'SRV-ERP', `curl -sI http://${extranet.public}/moulins.crl | head -n 1`, [/200 OK/]),
  linux('registre', 'SRV-ERP', 'cd /root/pki && openssl verify -CAfile moulins-ca.crt brezac.crt kermaric.crt && cat index.txt', [/brezac\.crt: OK/, /kermaric\.crt: OK/, /(?:^V\t.*\n?)/m]),
  linux('brezac-certificat', 'GW-BREZAC', 'ipsec statusall', [/CN=203\.0\.113\.18\]?/]),
]);

const roamersWork = (lab: string): readonly TutorialStep[] => health(lab, [
  administrator('solene', 'NOMADE-WIN', `rasdial Moulins solene Levain-Chef-7\nping -n 2 ${treval.server}\nrasdial Moulins /disconnect`, [/Successfully connected/, /Received = 2, Lost = 0/]),
  linux('yannick', 'NOMADE-LNX', `ipsec up moulins | tail -n 1\ncurl -s http://${treval.server}/\nipsec down moulins | tail -n 1`, [/established successfully/, /commandes de farine/]),
]);

const workbenchIsReady = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('paillasse', 'SRV-LABO', 'ls /root/chimie', [/cle-hmac\.txt/, /paquet\.esp/]),
  linux('identite', 'GW-BREZAC', 'openssl dgst -sha256 -verify /root/identite.pub -signature /root/brezac.sig /root/brezac.pub', [/^Verified OK$/m]),
]);

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-depart.json': [...internetWorks('00'), ...dropboxIsOpen('00'), ...theBenchListens('00'), ...gatewaysAreBlank('00')],
  '01-fin-partie-1.json': [...internetWorks('01'), ...dropboxIsOpen('01'), ...theBenchListens('01'), ...gatewaysReachEachOther('01'), ...ancelinCannotReachBrezac('01'), ...kermaricReachesAncelin('01'), ...workbenchIsReady('01')],
  '02-fin-partie-2.json': [...internetWorks('02'), ...dropboxIsOpen('02'), ...theBenchListens('02'), ...gatewaysReachEachOther('02'), ...ancelinCannotReachBrezac('02'), ...kermaricReachesAncelin('02'), ...kermaricReachesTreval('02'), ...theTriangleIsClosed('02'), ...brezacReachesTreval('02'), ...workbenchIsReady('02')],
  '03-fin-partie-3.json': [...internetWorks('03'), ...dropboxIsClosed('03'), ...theBenchListens('03'), ...gatewaysReachEachOther('03'), ...ancelinCannotReachBrezac('03'), ...kermaricReachesAncelin('03'), ...kermaricReachesTreval('03'), ...theTriangleIsClosed('03'), ...brezacReachesTreval('03'), ...certificatesAreTrusted('03'), ...roamersWork('03'), ...workbenchIsReady('03')],
  '04-fin-partie-4.json': [...internetWorks('04'), ...dropboxIsClosed('04'), ...theBenchListens('04'), ...gatewaysReachEachOther('04'), ...theFourMillsTalk('04'), ...roamersWork('04'), ...ancelinReachesBrezac('04'), ...theTriangleIsClosed('04'), ...brezacReachesTreval('04')],
};
