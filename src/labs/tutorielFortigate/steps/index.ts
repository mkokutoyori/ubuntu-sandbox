import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';
import { PART_FOUR_STEPS, TELEWORK_STEPS } from './partFour';
import { SSL_VPN_STEPS } from './partSslVpn';
import { OSPF_STEPS } from './partFive';
import { SDWAN_STEPS } from './partSdwan';
import { HA_STEPS } from './partHa';
import { HA_ROUTING_STEPS } from './partHaRouting';
import { VLAN_STEPS, USER_STEPS, NAT_STEPS, SSL_STEPS, IPS_STEPS, CLAIRVAL_TP_STEPS } from './partClairval';
import { OSPF_TP_STEPS, SDWAN_TP_STEPS, HA_TP_STEPS } from './partContinuity';
import { IPV6_STEPS, BGP_STEPS, VDOM_STEPS, MONITORING_STEPS, HEADQUARTERS_TP_STEPS } from './partHeadquarters';
import { LOGS_STEPS, TROUBLESHOOTING_STEPS, HARDENING_STEPS, AUDIT_STEPS, AUDIT_FILE_STEPS } from './partSix';
import { SDWAN_DEVICES, buildSdwanLab } from '../sdwanLab';
import { HA_DEVICES, buildHaLab } from '../haLab';
import { HA_ROUTING_DEVICES, buildHaRoutingLab } from '../haRoutingLab';
import { CLAIRVAL_DEVICES, buildClairvalLab } from '../clairvalLab';
import { HEADQUARTERS_DEVICES, buildHeadquartersLab } from '../headquartersLab';
import type { CampusLab } from '../campus';

export interface StartingLab {
  readonly file: string;
  readonly devices: readonly string[];
  readonly links: number;
  build(): Promise<CampusLab>;
}

export interface BookPart {
  readonly resume?: string;
  readonly lab?: StartingLab;
  readonly name: string;
  readonly steps: readonly TutorialStep[];
  readonly snapshot: string;
}

export const BOOK_PARTS: readonly BookPart[] = [
  { name: 'partie-1', steps: PART_ONE_STEPS, snapshot: '01-reseau-de-base.json' },
  { name: 'partie-2', steps: PART_TWO_STEPS, snapshot: '02-politiques-et-nat.json' },
  { name: 'partie-3', steps: PART_THREE_STEPS, snapshot: '03-services-et-inspection.json' },
  { name: 'partie-4', steps: [...PART_FOUR_STEPS, ...TELEWORK_STEPS], snapshot: '04-vpn-ipsec.json' },
  { name: 'partie-5a', steps: OSPF_STEPS, snapshot: '05-routage-dynamique.json' },
  { name: 'partie-5b', lab: { file: '06-sdwan-depart.json', devices: SDWAN_DEVICES, links: 6, build: buildSdwanLab }, steps: SDWAN_STEPS, snapshot: '06-sdwan.json' },
  { name: 'partie-5c', lab: { file: '07-ha-depart.json', devices: HA_DEVICES, links: 8, build: buildHaLab }, steps: HA_STEPS, snapshot: '07-ha.json' },
  { name: 'partie-5d', resume: '05-routage-dynamique.json', steps: OSPF_TP_STEPS, snapshot: '17-tp5-ospf.json' },
  { name: 'partie-5e', resume: '06-sdwan.json', steps: SDWAN_TP_STEPS, snapshot: '18-tp5-sdwan.json' },
  { name: 'partie-5f', resume: '07-ha.json', steps: HA_TP_STEPS, snapshot: '19-tp5-ha.json' },
  { name: 'partie-6a', lab: { file: '12-clairval-depart.json', devices: CLAIRVAL_DEVICES, links: 10, build: buildClairvalLab }, steps: VLAN_STEPS, snapshot: '13-clairval-vlan.json' },
  { name: 'partie-6b', steps: [...USER_STEPS, ...NAT_STEPS], snapshot: '14-clairval-identites.json' },
  { name: 'partie-6c', steps: [...SSL_STEPS, ...IPS_STEPS], snapshot: '15-clairval-inspection.json' },
  { name: 'partie-6d', steps: CLAIRVAL_TP_STEPS, snapshot: '16-clairval-tp.json' },
  { name: 'partie-7a', lab: { file: '20-siege-depart.json', devices: HEADQUARTERS_DEVICES, links: 10, build: buildHeadquartersLab }, steps: IPV6_STEPS, snapshot: '21-siege-ipv6.json' },
  { name: 'partie-7b', steps: BGP_STEPS, snapshot: '22-siege-bgp.json' },
  { name: 'partie-7c', steps: VDOM_STEPS, snapshot: '23-siege-vdom.json' },
  { name: 'partie-7d', steps: MONITORING_STEPS, snapshot: '24-siege-supervision.json' },
  { name: 'partie-7e', steps: HEADQUARTERS_TP_STEPS, snapshot: '25-siege-tp.json' },
  { name: 'partie-8a', resume: '05-routage-dynamique.json', steps: LOGS_STEPS, snapshot: '08-journaux.json' },
  { name: 'partie-8b', steps: TROUBLESHOOTING_STEPS, snapshot: '09-depannage.json' },
  { name: 'partie-8c', steps: HARDENING_STEPS, snapshot: '10-durcissement.json' },
  { name: 'partie-8d', steps: AUDIT_STEPS, snapshot: '11-audit.json' },
  { name: 'partie-8e', steps: AUDIT_FILE_STEPS, snapshot: '26-dossier-audit.json' },
  { name: 'partie-4b', resume: '04-vpn-ipsec.json', steps: SSL_VPN_STEPS, snapshot: '27-ssl-vpn.json' },
  { name: 'partie-5g', lab: { file: '28-ha-routage-depart.json', devices: HA_ROUTING_DEVICES, links: 9, build: buildHaRoutingLab }, steps: HA_ROUTING_STEPS, snapshot: '29-ha-routage.json' },
];

export const BOOK_STEPS: readonly TutorialStep[] = BOOK_PARTS.flatMap((part) => part.steps);
