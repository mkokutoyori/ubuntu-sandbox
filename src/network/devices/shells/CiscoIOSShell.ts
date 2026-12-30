/**
 * CiscoIOSShell - Cisco IOS CLI emulation for Router Management Plane
 *
 * Extends CiscoShellBase<Router> to inherit shared execute loop, FSM,
 * help/tab-complete, and common commands (enable, configure, ARP, hostname).
 *
 * Router-specific additions:
 *   - ping (async ICMP echo)
 *   - traceroute (ICMP-based path trace)
 *   - show ip route, show running-config, show version, etc.
 *   - DHCP, RIP, OSPF, ACL, IPSec sub-modes and commands
 *
 * Modes (FSM States):
 *   user, privileged, config, config-if, config-dhcp, config-router,
 *   config-router-ospf, config-router-ospfv3, config-std-nacl,
 *   config-ext-nacl, config-ipv6-nacl, config-isakmp, config-tfset,
 *   config-crypto-map, config-ipsec-profile, config-ikev2-*
 */

import { masterKeyNotice, sealAlert } from './cisco/masterKeySpecs';
import type { Ospfv3InterfaceSettings } from '../router/RouterOSPFIntegration';
import type { ExecScope } from './cisco/CiscoExecScope';
import type { CommandSpec } from '@/cli/CommandTable';
import type { SocleLegend } from './CiscoShellBase';
import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import { dhcpClientFamily, type DhcpClientLeaseView } from '@/cli/commands/dhcp/dhcpClientFamily';
import { arpTimeoutFamily } from '@/cli/commands/arp/arpTimeoutFamily';
import { ICMP_RATE_LIMIT_LEGENDS, icmpRateLimitFamily } from '@/cli/commands/icmp/icmpRateLimitFamily';
import type { DebugPair } from '@/cli/commands/debug/debugFamily';
import { ALL_TUNNEL } from '@/cli/commands/tunnel/tunnelFamily';
import {
  OBJECT_GROUP_FAMILY,
  type ObjectGroupStore,
} from '@/cli/commands/objectGroup/objectGroupFamily';
import { CLEAR_CRYPTO_FAMILY } from '@/cli/commands/clear/clearCrypto';
import { SHOW_CRYPTO_FAMILY } from '@/cli/commands/show/showCrypto';
import type { Router, TracerouteHop } from '../Router';
import type { CiscoRouter } from '../CiscoRouter';
import { IOS_TRACEROUTE_BASE_PORT, iosUnreachableMark } from './cisco/iosTraceroute';
import { IOS_IPV6_ERROR_INTERVAL } from '../router/IcmpErrorTokenBucket';
import { displayIosAddress, displayIpv6Address } from './cisco/iosIpv6Text';
import type { IRouterShell } from './IRouterShell';
import { CiscoShellBase } from './CiscoShellBase';
import { CommandTrie, setInvalidInputPromptWidth, formatInvalidInput, formatInvalidInputAt } from './CommandTrie';
import { IPAddress, IPv6Address, SubnetMask } from '../../core/types';
import { ipv6PorteSpecs } from './cisco/ipv6PorteSpecs';
import { isValidIPv4 } from '../../core/ip';
import { formatCiscoPing, type ParsedPing } from './cisco/ciscoPing';
import {
  echoSpecs, type EchoHost, type TracerouteRequest,
} from './cisco/echoSpecs';
import { mapSpecs, MAP_LEGENDS, type MapHost } from './cisco/mapSpecs';
import { negationSpecs, type NegationHost } from './cisco/negationSpecs';

const TYPES_VIRTUELS: Readonly<Record<string, string>> = {
  loopback: 'Loopback', lo: 'Loopback', tunnel: 'Tunnel', tu: 'Tunnel',
  'virtual-template': 'Virtual-Template', 'port-channel': 'Port-channel',
  po: 'Port-channel', vlan: 'Vlan', nve: 'Nve',
};
import {
  parseRouteDistinguisher, parseRouteTarget, applyRouteTarget,
  vrfStoreOf, type VrfHost, type VrfInstance,
} from './cisco/ciscoVrfStore';
import { CliInvalidInput } from './cli/CliDiagnostic';
import { getSecurityConfig } from './cisco/CiscoSecurityCommands';
import { zoneSpecs, type ZoneHost } from './cisco/zoneSpecs';
import { inspectSpecs } from './cisco/inspectSpecs';
import { tcpInterceptSpecs } from './cisco/tcpInterceptSpecs';
import { simulationNowMs } from '@/network/core/SystemClock';
import { pkiSpecs, type PkiHost } from './cisco/pkiSpecs';
import { keyTransferSpecs, type KeyTransferCommands } from './cisco/cryptoKeySpecs';
import { exportKeyPairPlan, exportKeyPairText, importKeyPairPastePlan, importKeyPairPlan, type KeyPairImport, type KeyTransferHost } from '../router/pki/KeyPairTransfer';
import { importedFamilies, type KeyAlgorithm, type KeyFamily } from '../router/pki/KeyFamilies';
import { runInteractionPlanHeadless } from '@/shell/interaction/HeadlessInteraction';
import { ezvpnSpecs, type EzvpnEngine } from './cisco/ezvpnSpecs';
import { ezvpnClientSpecs } from './cisco/ezvpnClientSpecs';
import { mplsFamily } from '@/cli/commands/mpls/mplsFamily';
import { l3vpnFamily } from '@/cli/commands/l3vpn/l3vpnFamily';
import { l3vpnHostOf } from './cisco/l3vpnHost';
import { mplsHostOf } from './cisco/mplsHost';
import { certificateMapSpecs } from './cisco/certificateMapSpecs';
import type { CertificateMap } from '../router/pki/CertificateMap';
import { cryptoMapPeerSpecs, type CryptoMapPeerEngine } from './cisco/cryptoMapPeerSpecs';
import { cryptoIdentitySpecs, type CryptoIdentityEngine } from './cisco/cryptoIdentitySpecs';
import { resolveCiscoInterfaceName } from './cli-utils';
import type { EzvpnClient } from '../../ipsec/ezvpn/EzvpnClient';
import { acceptCaCertificate, authenticateTrustpoint, describeCaCertificate, fetchCaCertificate, importRouterCertificate, pastedCaCertificate, enrollTrustpoint, requestCrl, clearCrls, renderCrls, type OfferedCaCertificate, type TrustpointEnrollmentHost } from '../router/pki/TrustpointEnrollment';
import { PkiEnrollmentClient, parseDocumentUrl } from '../router/pki/PkiEnrollmentClient';
import { downloadPublishedCrl } from '../router/pki/PublishedCrl';
import { installTrustpointIdentities, installTrustpointIdentity } from '../router/pki/TrustpointIdentity';
import { parseBundle, mergeIntoTrustpool } from '../router/pki/TrustpoolBundle';
import { renderCertificates, renderCertificatesPem, renderTrustpool } from '../router/pki/CertificateDisplay';
import type { PkiTrustpoint } from '../router/security/CiscoSecurityConfig';
import { enrollmentPlan } from '../router/pki/EnrollmentDialogue';
import { exportTrustpointPem, exportTrustpointPkcs12, parseTrustpointPem, parseTrustpointPkcs12, installTrustpointPem, passphraseProblem, type PemCipher, type PemImport } from '../router/pki/TrustpointPem';
import type { StoredFile } from '../router/pki/KeyPairTransfer';
import { parseTftpUrl, tftpGet, tftpReport, tftpSend, TFTP_NO_HOST } from './cisco/CiscoTftpCopy';
import type { CommandInteractionPlan, InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { bytesToFileText, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding';
import type { TftpEndpoint } from '@/network/tftp/types';
import type { PromptMap } from './PromptBuilder';
import { CISCO_IOS_PROMPTS } from './PromptBuilder';
import { CLIStateMachine, CISCO_IOS_MODES } from './CLIStateMachine';
import {
  resolveInterfaceName, cmdIpRoute, cmdNoIpRoute,
  refusSousInterfaceSansEncapsulation,
} from './cisco/CiscoConfigCommands';
import type { IpAddressHost } from './cisco/ipAddressInterfaceSpecs';
import { overlapText } from '../router/InterfaceAddressing';
import {
  hsrpShowSpecs, hsrpGroupRange,
} from './cisco/CiscoHsrpCommands';
import type { SessionParamRanges } from './EquipmentParamResolver';
import {
  vrrpGlbpShowSpecs,
} from './cisco/CiscoVrrpGlbpCommands';
import {
  bfdInterfaceSpecs, bfdShowSpecs,
} from './cisco/CiscoBfdCommands';
import {
  igmpShowSpecs,
  igmpInterfaceSpecs,
} from './cisco/CiscoIgmpCommands';
import {
  pimInterfaceSpecs, pimGlobalSpecs,
  pimShowSpecs,
} from './cisco/CiscoPimCommands';
import {
  buildVxlanInterfaceCommands, registerVxlanShowCommands,
} from './cisco/CiscoVxlanCommands';
import { FhrpRepository } from '../inspection/config/FhrpRepository';
import {
  trackShowSpecs, trackSubmodeSpecs,
  trackEntrySpecs, routerTrackEntryHost,
} from './cisco/CiscoTrackCommands';
import { KeyChainRepository } from '../inspection/config/KeyChainRepository';
import { specsFromTrieRegistrations } from '@/cli/commands/trieAdapter';
import { keyChainFamily, type KeyChainHost } from '@/cli/commands/keychain/keyChainFamily';
import {
  buildIpSlaConfigCommands, registerIpSlaTypeSubModes,
  ipSlaSubmodeSpecs, ipSlaTypeSubmodeSpecs, ipSlaHttpRawSpecs, ipSlaGlobalSpecs,
} from './cisco/CiscoIpSlaCommands';
import {
  ipSlaShowSpecs, ipSlaClearSpecs, ipSlaDebugPairs,
} from './cisco/CiscoIpSlaShowCommands';
import { describeCiscoArguments } from './cisco/ciscoArgumentHelp';
import { renderStartupConfig } from './cisco/ciscoConfigSerializer';
import { PolicyRepository } from '../inspection/config/PolicyRepository';
import {
  policyShowSpecs,
} from './cisco/CiscoPolicyCommands';

// Extracted command modules
import * as Show from './cisco/CiscoShowCommands';
import { chassisSerial, CISCO_HARDWARE_PROFILES, showProcessesCpu, ciscoClockReading } from './cisco/CiscoCommonShow';
import { showNATTranslations, showNATStatistics, natHostOf, vfrHostOf } from './cisco/CiscoNATCommands';
import { vfrShowFamily } from '@/cli/commands/vfr/vfrFamily';
import {
  natConfigFamily, natStaticErrorMessage, networkPrefixLength,
} from '@/cli/commands/nat/natConfigFamily';
import { natClearFamily } from '@/cli/commands/nat/natClearFamily';
import { distinctOutput, parseSubinterfaceRange, type SegmentPlage } from './cli/interfaceRange';
import { natShowFamily } from '@/cli/commands/nat/natShowFamily';
import { showIpOspfNeighbor, routerIpRouteView } from './cisco/CiscoOspfCommands';
import {
  type CiscoShellMode, type CiscoShellContext,
  buildConfigCommands, buildConfigIfCommands, configIfSpecs, dhcpGlobalSpecs,
  registerInterfaceEntry, INTERFACE_TYPES, typesInterfaceEnMotsCles, NOM_INTERFACE_TAPE,
  INTERFACE_RANGE_KEYWORD, ROUTER_RANGE_TYPES, interfaceRangeKeyword, openSubinterface,
} from './cisco/CiscoConfigCommands';
import {
  dhcpPoolSpecs,
  dhcpPoolClassSpecs, dhcpClassSpecs, ipv6DhcpPoolSpecs,
  dhcpShowSpecs,
} from './cisco/CiscoDhcpCommands';
import {
  buildRoutingProtoConfig, registerRoutingProtoShow, routerKeywordBelongsTo,
  routingProtoShowSpecs, routerSubmodeSpecs,
} from './cisco/CiscoRoutingProtoCommands';
import { RoutingConfigRepository } from '../inspection/config/RoutingConfigRepository';
import {
  type CiscoACLShellContext,
  buildNamedStdACLCommands, buildNamedExtACLCommands,
  buildIPv6ACLGlobalCommands,
  aclShowSpecs, formatCiscoAclEntry,
  parseCiscoAce, aceAlreadyListed, texteDeRemarque, standardAclHost, extendedAclHost, ipv6AclHost,
  type NamedAclEditContext,
} from './cisco/CiscoAclCommands';
import { aclStandardSpecs } from './cisco/aclStandardSpecs';
import { aclExtendedSpecs } from './cisco/aclExtendedSpecs';
import { aclSubmodeSpecs, avecNumeroDeSequence } from './cisco/aclSubmodeSpecs';
import { aclIpv6Specs } from './cisco/aclIpv6Specs';
import { IOS_ACL_NUMBERING } from '../router/ACLEngine';
import {
  registerOSPFConfigCommands, buildConfigRouterOSPFCommands,
  buildConfigRouterOSPFv3Commands,
  registerOSPFInterfaceCommands, registerOSPFShowCommands, ospfShowSpecs, ospfClearSpecs,
  ospfInterfaceSpecs,
  ospfIpv6ShowSpecs, routerOspfSpecs, routerOspfv3Specs,
  setOspfv3InterfaceParams, enableOspfv3OnInterface, disableOspfv3OnInterface,
  ospfv3Association,
} from './cisco/CiscoOspfCommands';
import {
  buildIPSecGlobalCommands, buildISAKMPPolicyCommands, buildISAKMPProfileCommands,
  buildTransformSetCommands, buildCryptoMapEntryCommands,
  buildIPSecProfileCommands, buildIPSecIfCommands, ipsecInterfaceSpecs,
  ipsecGlobalSpecs,
  buildIPSecPrivilegedCommands,
  isakmpPolicySpecs, isakmpProfileSpecs, isakmpKeyringSpecs,
  transformSetSpecs, cryptoMapEntrySpecs, ipsecProfileSpecs,
} from './cisco/CiscoIPSecIKEv1Commands';
import {
  buildIKEv2GlobalCommands, buildIKEv2ProposalCommands, ikev2GlobalSpecs,
  buildIKEv2PolicyCommands,
  buildIKEv2ProfileCommands,
  ikev2ProposalSpecs, ikev2PolicySpecs, ikev2KeyringFamily, ikev2KeyringLegends,
  ikev2ProfileSpecs,
} from './cisco/CiscoIPSecIKEv2Commands';
import {
  gdoiGroupSpecs, gdoiGlobalSpecs,
} from './cisco/CiscoGdoiCommands';
import type { CryptoMapShowScope } from '@/cli/commands/show/showCrypto';
import { registerIPSecShowCommands, cryptoShowSpecs } from './cisco/CiscoIPSecShowCommands';
import {
  buildSecurityConfigCommands, buildSecurityInterfaceCommands,
  buildSecuritySubmodeCommands, buildSecurityShowCommands, securityInterfaceSpecs,
  securityShowSpecs,
  classMapSubmodeSpecs, policyMapSubmodeSpecs, policyClassSubmodeSpecs, securityGlobalSpecs,
  controlPlaneSubmodeSpecs, zoneSubmodeSpecs, zonePairSubmodeSpecs,
  trustpointSubmodeSpecs,
  type CiscoSecurityShellContext,
} from './cisco/CiscoSecurityCommands';
import {
  buildEemNetflowArchiveConfigCommands, buildEemAppletSubmode, netflowSpecs,
  eemPorteSpecs,
  buildFlowExporterSubmode, buildFlowRecordSubmode, buildFlowMonitorSubmode,
  eemAppletSpecs, flowExporterSpecs, flowRecordSpecs, flowMonitorSpecs,
  buildEemNetflowArchiveInterfaceCommands, buildEemNetflowArchiveShowCommands,
  netflowEemShowSpecs,
  netflowInterfaceSpecs,
} from './cisco/CiscoEemNetflowArchiveCommands';
import { natInterfaceSpecs } from './cisco/CiscoNATCommands';
import { iosShortInterfaceName } from '@/network/devices/inspection/InterfaceStatusView';
import {
  SOCLE, ROUTEUR_SEUL, appliquerContinuations, continuationsPourLeSocle,
} from './cisco/ciscoContinuations';
import type { ContinuationTable } from './cisco/ciscoContinuations';

const HORS_PLATEFORME_ISR: ReadonlySet<string> = new Set(['vxlan', 'nve', 'mls']);

import { routerOnlyDebugPairs, type RouterDebugHost } from '@/cli/commands/debug/routerDebugPairs';
import { getGlobalConfig } from '../router/config/CiscoGlobalConfig';
import { clearAclSpecs, clearCryptoSpecs } from './cisco/clearRestantsSpecs';
import { showAdjacencySpec, showViewSpec } from './cisco/showViewSpecs';
import { prefixListSpecs } from './cisco/filterListSpecs';
import {
  routeMapSpecs, refuserSelonLeJuge, type RouteMapHost,
} from './cisco/routeMapSpecs';
import { aclHeadSpecs, type AclHeadHost, type AclKind } from './cisco/aclHeadSpecs';
import {
  parseRouteMapClause, type RouteMapClauseKind,
} from '../router/policy/routeMapClauses';
import { showAdjacency } from './cisco/CiscoCommonShow';
import { clearAccessListCounters } from './cisco/CiscoAclCommands';
import { IPV4_PLACE, valeurGlobaleSpecs } from './cisco/ipGlobalSpecs';
import { formatDhcpBindings } from '@/cli/commands/show/showIpDhcp';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';


const VRF_ARGUMENTS:
Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[] | null>> = {
  rd: { name: 'distingueur', type: 'WORD', literal: 'ASN:nn or IP-address:nn',
    description: 'Route distinguisher of this VRF' },
  'route-target': { name: 'cible', type: 'REST',
    description: 'import, export or both, then ASN:nn' },
  description: { name: 'texte', type: 'REST', literal: 'LINE',
    description: 'Description of this VRF' },
};

const PORTES_DE_ROUTAGE: ReadonlySet<string> = new Set([
  'router ospf', 'router rip', 'router eigrp', 'router bgp',
]);

const PORTES_DE_ROUTAGE_PLACES: Readonly<Record<string, ArgumentSpec>> = {
  'router ospf': {
    name: 'process-id', type: 'INT', range: [1, 65535], description: 'Process ID',
  },
  'router eigrp': {
    name: 'as-number', type: 'INT', range: [1, 65535],
    description: 'Autonomous system number',
  },
  'router bgp': {
    name: 'as-number', type: 'INT', range: [1, 4294967295],
    description: 'Autonomous system number',
  },
};

const ROUTER_SHOW_VIEWS: ReadonlySet<string> = new Set([
  'show tech-support', 'show bfd summary', 'show table-map',
  'show ip nbar protocol-discovery', 'show queueing interface',
  'show traffic-shape', 'show ip policy', 'show ip static route',
  'show ip interface brief', 'show ip rip database', 'show counters',
  'show ip rip', 'show vlans',
]);

const VUES_SHOW_RESTANTES: ReadonlySet<string> = new Set([
  'show crypto engine brief', 'show crypto engine configuration',
]);

const ROUTER_SHOW_ARGUMENTS: Readonly<Record<string, string>> = {
  'show interfaces': 'Interface name',
  'show ip interface': 'Interface name',
  'show queueing interface': 'Interface name',
  'show traffic-shape': 'Interface name',
  'show ip rip database': 'Network prefix',
};

function pemIsComplete(lines: readonly string[]): boolean {
  const certificates = lines.filter((entry) => entry.includes('-----END CERTIFICATE-----')).length;
  const keyStarted = lines.some((entry) => entry.includes('PRIVATE KEY-----') && entry.includes('BEGIN'));
  const keyEnded = lines.some((entry) => entry.includes('PRIVATE KEY-----') && entry.includes('END'));
  return keyStarted ? keyEnded && certificates >= 2 : certificates >= 1;
}

const NULL_INTERFACE = 'Null0';

interface Ipv6RouteStatement {
  readonly prefix: IPv6Address;
  readonly prefixLength: number;
  readonly nextHop: IPv6Address | null;
  readonly iface?: string;
  readonly preference?: number;
}

const algorithmNamed = (typed: string): KeyAlgorithm => typed.toLowerCase() as KeyAlgorithm;

export class CiscoIOSShell extends CiscoShellBase<Router> implements IRouterShell, CiscoShellContext, CiscoACLShellContext {
  versionText(): string {
    return Show.showVersion(this.d(), this.getChassisProfile(),
      this.fs().renderConfigRegisterLine());
  }

  private selectedCryptoMapEntry(): { map: string; seq: number; dynamic: boolean } | null {
    const map = this.getSelectedCryptoMap();
    const seq = this.getSelectedCryptoMapSeq();
    return map === null || seq === null ? null : { map, seq, dynamic: this.getSelectedCryptoMapIsDynamic() };
  }

  runningConfigText(): string {
    return masterKeyNotice(this.d()) + this.filtrerConfigurationParNiveau(Show.showRunningConfig(this.d()));
  }

  runningConfigInterfaceText(argument: string): string {
    if (argument.trim().length === 0) return '% Incomplete command.';
    const ifName = resolveInterfaceName(this.d(), argument);
    if (!ifName) return '% Invalid interface';
    return Show.showRunningConfigInterface(this.d(), ifName);
  }

  protected override debugPairs(): DebugPair[] {
    return [
      ...super.debugPairs(),
      ...ipSlaDebugPairs(this),
      ...routerOnlyDebugPairs(() => this.r() as unknown as RouterDebugHost),
    ];
  }

  private multicastShowContext(): {
    r: () => Router;
    resolveInterfaceName: (input: string) => string | null;
  } {
    return {
      r: () => this.d(),
      resolveInterfaceName: (input: string) => this.resolveInterfaceName(input),
    };
  }

  private ipv6ExecSpecs(): CommandSpec[] {
    const exec = ['user', 'privileged'];
    const routeur = () => this.d();
    const nomInterface = (brut: string): string | null =>
      this.resolveInterfaceName(brut);

    return [
      {
        id: 'show-ipv6-interface',
        path: ['show', 'ipv6', 'interface', {
          name: 'cible', type: 'WORD', optional: true,
          description: 'Interface name, or brief',
          alternatives: [
            { keyword: 'WORD', description: 'Interface name' },
            { keyword: 'brief', description: 'Brief summary' },
          ],
        }],
        description: 'Display IPv6 interface state',
        modes: exec, minPrivilege: 1,
        run: (_session, args) => {
          const cible = String(args.cible ?? '').trim();
          if (cible === '' || cible.toLowerCase() === 'brief') {
            return Show.showIpv6InterfaceBrief(routeur());
          }
          const nom = nomInterface(cible);
          if (!nom) throw new CliInvalidInput({ token: cible });
          return Show.showIpv6Interface(routeur(), nom);
        },
      },
      {
        id: 'show-ipv6-neighbors',
        path: ['show', 'ipv6', 'neighbors', {
          name: 'interface', type: 'WORD', optional: true,
          description: 'Interface name',
        }],
        description: 'Display IPv6 neighbour cache',
        modes: exec, minPrivilege: 1,
        run: (_session, args) => {
          const cible = String(args.interface ?? '').trim();
          if (cible === '') return Show.showIpv6Neighbors(routeur());
          const nom = nomInterface(cible);
          if (!nom) throw new CliInvalidInput({ token: cible });
          return Show.showIpv6Neighbors(routeur(), nom);
        },
      },
      {
        id: 'show-ipv6-traffic',
        path: ['show', 'ipv6', 'traffic'],
        description: 'Display IPv6 traffic statistics',
        modes: exec, minPrivilege: 1,
        run: () => Show.showIpv6Traffic(routeur()),
      },
      {
        id: 'show-ipv6-static',
        path: ['show', 'ipv6', 'static'],
        description: 'Display IPv6 static routes',
        modes: exec, minPrivilege: 1,
        run: () => Show.showIpv6Static(routeur()),
      },
    ];
  }

  protected override identitySubmodeContext(): CiscoSecurityShellContext {
    return this as unknown as CiscoSecurityShellContext;
  }


  private selectedVrfInstance(): VrfInstance | undefined {
    if (this.selectedVRF == null) return undefined;
    return vrfStoreOf(this.d() as unknown as VrfHost).get(this.selectedVRF);
  }

  private registerVrfSubmodeOn(trie: CommandTrie): void {
    trie.registerGreedy('rd', 'Route distinguisher', (args) => {
      const rd = parseRouteDistinguisher(args.join(' ').trim());
      if (rd === null) return "% Invalid input detected at '^' marker.";
      const vrf = this.selectedVrfInstance();
      if (vrf) vrf.rd = rd;
      return '';
    });
    trie.registerGreedy('route-target', 'Route target', (args) => {
      const lu = parseRouteTarget(args);
      if (lu.incomplet) return '% Incomplete command.';
      if (lu.refus !== undefined || !lu.direction || !lu.value) {
        return "% Invalid input detected at '^' marker.";
      }
      const vrf = this.selectedVrfInstance();
      if (vrf) applyRouteTarget(vrf, lu.direction, lu.value);
      return '';
    });
    trie.registerGreedy('description', 'Description', () => '');
  }

  private vrfSubmodeSpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => this.registerVrfSubmodeOn(collector as unknown as CommandTrie),
      {
        modes: ['config-vrf'], minPrivilege: 15,
        argumentFor: (path) => VRF_ARGUMENTS[path],
      },
    );
  }

  /**
   * Ce que `clear crypto {sa|isakmp}` efface, et ce qu'elle en dit.
   *
   * Les deux gestionnaires du trie ne differaient que par la methode
   * appelee et le mot rendu ; leur corps est desormais ecrit une fois.
   */
  private effacerSa(quoi: 'ipsec' | 'isakmp', peer?: string): string {
    const moteur = (this.d() as unknown as {
      _getIPSecEngineInternal?: () => {
        clearIPSecSAs(peer?: string): number;
        clearISAKMPSAs(peer?: string): number;
      } | undefined;
    })._getIPSecEngineInternal?.();
    if (!moteur) return 'IPSec not configured.';
    if (quoi === 'ipsec') moteur.clearIPSecSAs(peer);
    else moteur.clearISAKMPSAs(peer);
    return '';
  }

  /*
   * Retirer une VRF retire les traductions NAT qui la nommaient.
   *
   * Le gestionnaire de `no ip vrf` le faisait, et il vivait dans la
   * famille NAT — donc sur le routeur seul, ce qui etait aussi la raison
   * pour laquelle un commutateur ne connaissait pas la commande. La
   * declaration est maintenant partagee par les deux plateformes, et ce
   * crochet garde le nettoyage la ou le moteur existe : sans lui, une
   * entree statique continuerait de designer une instance supprimee.
   */
  protected override onVrfRemoved(name: string): void {
    const engine = this.d()._getNATEngine?.();
    if (!engine) return;
    for (const e of engine.getStaticEntries()) {
      if (e.vrf === name) engine.removeStaticEntry(e.localIP, e.globalIP);
    }
  }

  protected override socleSpecs(): readonly CommandSpec[] {
    return [
      ...super.socleSpecs(),
      ...echoSpecs(() => this.echoHost(), { ipv6: true, traceroute: true }),
      ...l3vpnFamily(() => l3vpnHostOf(this.d())),
      ...mplsFamily(() => mplsHostOf(this.d(), {
        selectedInterfaces: () => this.selectedPortsForConfigIf(),
        pseudowireClass: { get: () => this.selectedPwClass, set: name => { this.selectedPwClass = name; } },
        vfi: { get: () => this.selectedVfi, set: name => { this.selectedVfi = name; } },
      })),
      ...mapSpecs(() => this.mapHost()),
      ...negationSpecs(() => this.negationHost()),
      ...zoneSpecs(() => this.zoneHost()),
      ...tcpInterceptSpecs(() => ({ security: () => getSecurityConfig(this.d()) })),
      ...pkiSpecs(() => this.pkiHost()),
      ...certificateMapSpecs(() => ({
        maps: () => getSecurityConfig(this.d()).certificateMaps,
        replace: (maps) => { getSecurityConfig(this.d()).certificateMaps = maps; },
        select: (map) => { this.selectedCertificateMap = map; },
        selected: () => this.selectedCertificateMap,
        clockOffsetMinutes: () => ciscoClockReading(this.d()).offsetMin,
      })),
      ...keyTransferSpecs('ec', () => this.keyTransferCommands()),
      ...keyTransferSpecs('rsa', () => this.keyTransferCommands()),
      ...cryptoMapPeerSpecs(() => ({
        engine: () => (this.d() as unknown as { _getOrCreateIPSecEngine: () => CryptoMapPeerEngine })._getOrCreateIPSecEngine(),
        selectedCryptoMapEntry: () => this.selectedCryptoMapEntry(),
        selectedIpsecProfile: () => this.getSelectedIPSecProfile(),
        defer: (work) => { this._pendingAsync = work; },
      })),
      ...cryptoIdentitySpecs(() => ({
        engine: () => (this.d() as unknown as { _getOrCreateIPSecEngine: () => CryptoIdentityEngine })._getOrCreateIPSecEngine(),
        selectIdentity: (name) => { this.selectedCryptoIdentity = name; },
        selectedIdentity: () => this.selectedCryptoIdentity,
        selectedCryptoMapEntry: () => this.selectedCryptoMapEntry(),
      })),
      ...ezvpnClientSpecs(() => ({
        client: () => (this.d() as unknown as { _getOrCreateIPSecEngine: () => { ezvpnClient: EzvpnClient } })._getOrCreateIPSecEngine().ezvpnClient,
        selectedInterfaces: () => this.selectedPortsForConfigIf(),
        sealAlert: (secret) => sealAlert(this.d(), secret),
        selectTunnel: (name) => { this.selectedEzvpnTunnel = name; },
        selectedTunnel: () => this.selectedEzvpnTunnel,
        defer: (work) => { this._pendingAsync = work; },
      })),
      ...ezvpnSpecs(() => ({
        engine: () => (this.d() as unknown as { _getOrCreateIPSecEngine: () => EzvpnEngine })._getOrCreateIPSecEngine(),
        selectCryptoMap: (tag, seq) => { this.setSelectedCryptoMap(tag); this.setSelectedCryptoMapSeq(seq); this.setSelectedCryptoMapIsDynamic(false); },
        sealAlert: (secret) => sealAlert(this.d(), secret),
        selectGroup: (name) => { this.selectedIsakmpGroup = name; },
        selectedGroup: () => this.selectedIsakmpGroup,
        selectBrowserProxy: (name) => { this.selectedBrowserProxy = name; },
        selectedBrowserProxy: () => this.selectedBrowserProxy,
        resolveInterface: (text) => resolveCiscoInterfaceName(this.d().getPortNames(), text),
      })),
      ...inspectSpecs(() => ({
        security: () => getSecurityConfig(this.d()),
        selectedInterfaces: () => this.selectedPortsForConfigIf(),
      })),
      ...dhcpClientFamily(),
      ...arpTimeoutFamily(),
      ...icmpRateLimitFamily(() => ({
        setIcmpUnreachableRateLimit: (timer, intervalMs) =>
          this.d().icmpUnreachableRateLimit.setIntervalMs(timer, intervalMs),
        setIcmpv6ErrorInterval: (setting) => {
          const bucket = this.d().icmpv6ErrorRateLimit;
          bucket.configure(setting === null ? null : {
            intervalMs: setting.intervalMs,
            bucketSize: setting.bucketSize ?? IOS_IPV6_ERROR_INTERVAL.bucketSize,
          });
        },
      })),
      ...hsrpShowSpecs(this, () => this.fhrp),
      ...trackShowSpecs(this),
      showViewSpec('show-ip-route-ospf', ['show', 'ip', 'route', 'ospf'],
        'Display OSPF routes', () => routerIpRouteView(this.d(), ['ospf'])),
      showAdjacencySpec(
        () => showAdjacency(this.d() as unknown as Parameters<typeof showAdjacency>[0]),
        false),
      ...vrrpGlbpShowSpecs(this, () => this.fhrp),
      ...clearAclSpecs(() => ({
        clearAclCounters: (ref) => clearAccessListCounters(this.d(), ref),
      })),
      ...clearCryptoSpecs(() => ({
        clearIpsecSas: (peer) => this.effacerSa('ipsec', peer),
        clearIsakmpSas: (peer) => this.effacerSa('isakmp', peer),
      })),
      ...valeurGlobaleSpecs('ip-default-network', ['ip', 'default-network'],
        'Configure default network', IPV4_PLACE,
        (v) => { getGlobalConfig(this.d()).defaultNetwork = v; }),
      ...valeurGlobaleSpecs('ip-local-policy-route-map',
        ['ip', 'local', 'policy', 'route-map'], 'Apply local PBR',
        { name: 'map', type: 'WORD', description: 'Route map name' },
        (v) => { getGlobalConfig(this.d()).localPolicyRouteMap = v; }),
      ...this.ipv6ExecSpecs(),
      ...dhcpPoolSpecs(this),
      ...routerOspfSpecs(this),
      ...routerOspfv3Specs(this),
      ...isakmpPolicySpecs(this),
      ...isakmpProfileSpecs(this),
      ...isakmpKeyringSpecs(this),
      ...transformSetSpecs(this),
      ...cryptoMapEntrySpecs(this),
      ...ipsecProfileSpecs(this),
      ...ikev2ProposalSpecs(this),
      ...ikev2PolicySpecs(this),
      ...ikev2KeyringFamily(this),
      ...ikev2ProfileSpecs(this),
      ...gdoiGroupSpecs(this),
      ...eemAppletSpecs(this),
      ...flowExporterSpecs(this),
      ...flowRecordSpecs(this),
      ...flowMonitorSpecs(this),
      ...netflowSpecs(this),
      ...eemPorteSpecs(this),
      ...ipv6PorteSpecs(() => ({
        ouvrirListe: (nom) => {
          const acls = this.r().getIpv6AccessLists();
          if (!acls.some((a) => a.name === nom)) acls.push({ name: nom, entries: [] });
          this.setSelectedACL(nom);
          this.setMode('config-ipv6-nacl');
          return '';
        },
        ouvrirEigrp: (asn) => {
          const n = Number(asn);
          const r = this.r() as unknown as { _ipv6EigrpProcesses?: Set<number> };
          (r._ipv6EigrpProcesses ??= new Set()).add(n);
          this.setMode('config-router');
          this.setSelectedRoutingProto({ proto: 'eigrp', asn: n });
          return '';
        },
        ouvrirOspf: (processus) => {
          const n = Number(processus);
          if (!Number.isFinite(n) || n < 1 || n > 65535) return '% Invalid OSPFv3 process ID';
          if (!this.r()._getOSPFv3EngineInternal()) this.r()._enableOSPFv3(n);
          this.setMode('config-router-ospfv3' as CiscoShellMode);
          return '';
        },
        fermerOspf: () => { this.r()._disableOSPFv3(); return ''; },
        poserRoute: (mots) => this.poserRouteIpv6([...mots]),
        withdrawRoute: (words) => this.withdrawIpv6Route([...words]),
      })),
      ...securityGlobalSpecs(this),
      ...classMapSubmodeSpecs(this),
      ...policyMapSubmodeSpecs(this),
      ...policyClassSubmodeSpecs(this),
      ...controlPlaneSubmodeSpecs(this),
      ...zoneSubmodeSpecs(this),
      ...zonePairSubmodeSpecs(this),
      ...trustpointSubmodeSpecs(this),
      ...ipSlaSubmodeSpecs(this),
      ...ipSlaTypeSubmodeSpecs(this),
      ...ipSlaHttpRawSpecs(this),
      ...this.vrfSubmodeSpecs(),
      ...trackSubmodeSpecs(this),
      ...trackEntrySpecs(() => routerTrackEntryHost(this), ['config', 'config-track']),
      ...keyChainFamily(() => this.keyChainHost(), (mode) => this.setMode(mode as CiscoShellMode)),
      ...routeMapSpecs(() => this.routeMapHost()),
      ...aclHeadSpecs(() => this.aclHeadHost()),
      ...avecNumeroDeSequence(
        aclStandardSpecs(() => standardAclHost(this.namedAclEditContext()))),
      ...avecNumeroDeSequence(
        aclExtendedSpecs(() => extendedAclHost(this.namedAclEditContext()))),
      ...aclSubmodeSpecs('config-std-nacl',
        () => standardAclHost(this.namedAclEditContext())),
      ...aclSubmodeSpecs('config-ext-nacl',
        () => extendedAclHost(this.namedAclEditContext())),
      ...aclIpv6Specs(() => ipv6AclHost(this)),
      ...aclSubmodeSpecs('config-ipv6-nacl', () => ipv6AclHost(this)),
      ...prefixListSpecs(() => this.policy),
      ...routerSubmodeSpecs(this, this.routingCfg),
      ...bfdInterfaceSpecs({
        selectedPorts: () => this.selectedPortsForConfigIf(),
        r: () => this.d(),
      }),
      ...igmpInterfaceSpecs({
        selectedPorts: () => this.selectedPortsForConfigIf(),
        r: () => this.d(),
      }),
      ...pimInterfaceSpecs({
        selectedPorts: () => this.selectedPortsForConfigIf(),
        r: () => this.d(),
      }),
      ...natInterfaceSpecs(this),
      ...ipsecInterfaceSpecs(this),
      ...securityInterfaceSpecs(this),
      ...netflowInterfaceSpecs(this),
      ...ospfInterfaceSpecs(this),
      ...configIfSpecs(this),
      ...natConfigFamily(() => natHostOf(this)),
      ...natClearFamily(() => natHostOf(this)),
      ...netflowEemShowSpecs(() => this.d()),
      ...securityShowSpecs(() => this.d()),
      ...pimGlobalSpecs({ r: () => this.d() }),
      ...ipsecGlobalSpecs(this),
      ...ikev2GlobalSpecs(this),
      ...gdoiGlobalSpecs(this),
      ...dhcpGlobalSpecs(this),
      ...ipSlaGlobalSpecs(this),
      ...dhcpPoolClassSpecs(this),
      ...dhcpClassSpecs(this),
      ...ipv6DhcpPoolSpecs(this),
      ...ospfIpv6ShowSpecs(() => this.d()),
      ...dhcpShowSpecs(() => this.d()),
      ...pimShowSpecs(this.multicastShowContext()),
      ...aclShowSpecs(() => this.d()),
      ...policyShowSpecs(this.policy),
      ...igmpShowSpecs(this.multicastShowContext()),
      ...ipSlaShowSpecs(this),
      ...ospfShowSpecs(() => this.d()),
      ...natShowFamily(() => natHostOf(this)),
      ...vfrShowFamily(() => vfrHostOf(this)),
      ...cryptoShowSpecs(() => this.d()),
      ...routingProtoShowSpecs(this, this.routingCfg),
      ...ospfClearSpecs(() => this.d()),
      ...ipSlaClearSpecs(this),
      ...ALL_TUNNEL, ...CLEAR_CRYPTO_FAMILY, ...SHOW_CRYPTO_FAMILY,
      ...OBJECT_GROUP_FAMILY,
      ...this.routerShowSpecs(),
      ...this.vuesShowRestantes(),
      ...bfdShowSpecs({ r: () => this.d() }),
      ...this.routingProtocolSpecs(),
      ...this.interfaceEntrySpecs(),
      ...this.ipv6NdSpecs(), ...this.ipv6OspfSpecs(), ...this.ipv6ReglagesSpecs(),
      ...this.clearIpv6Specs(),
    ];
  }

  /*
   * `interface <nom>` s'ecrivait DEUX fois — une en configuration
   * globale, une en configuration d'interface, parce qu'IOS laisse
   * passer d'une interface a l'autre sans repasser par `exit` — et les
   * deux avaient diverge : la copie du sous-mode ignorait
   * `Port-channel`, laissait `config-if` sur une SOUS-interface, rendait
   * le caret la ou l'autre repond « Incomplete », et son aide decrivait
   * une place anonyme au lieu des types. Une seule declaration, portee
   * par les trois modes, ne peut plus se contredire.
   */
  private interfaceEntrySpecs(): CommandSpec[] {
    return this.avecRetraitDInterface(specsFromTrieRegistrations(
      (collector) => registerInterfaceEntry(collector as unknown as CommandTrie, this),
      {
        modes: ['config', 'config-if', 'config-subif'], minPrivilege: 15,
        argumentFor: () => ({
          name: 'interface', type: 'REST', description: 'Interface to configure',
          pattern: NOM_INTERFACE_TAPE,
          literal: 'IFACE', alternatives: INTERFACE_TYPES,
        }),
        keywordsFor: () => [...typesInterfaceEnMotsCles(INTERFACE_TYPES), interfaceRangeKeyword(ROUTER_RANGE_TYPES)],
      }));
  }

  /**
   * `interface` se tape de deux facons, et les deux doivent se defaire :
   * `interface Loopback100`, que la place unique lit, et
   * `interface Loopback 100`, que le mot-cle du type lit avec son propre
   * numero. Le retrait n'etait attache qu'a la premiere, si bien que
   * `no interface Loopback 100` etait refuse alors que sa forme positive
   * l'accepte — les deux moities d'une meme commande ne jugeaient pas la
   * meme frappe.
   */
  private avecRetraitDInterface(specs: CommandSpec[]): CommandSpec[] {
    const retirer = (nomTape: string): string =>
      this.negationHost().retirerInterface(nomTape);
    const undoDescription = 'Remove a virtual interface';
    return specs.map((spec) => {
      if (spec.path[0] !== 'interface') return spec;
      const mots = spec.path.filter((etape): etape is string => typeof etape === 'string');
      if (spec.path.length === 2 && mots.length === 1) {
        return {
          ...spec, undoDescription,
          undo: (_s: unknown, args: Record<string, string>) => retirer(args.interface),
        };
      }
      if (spec.path.length === 3 && mots.length === 2 && mots[1] !== INTERFACE_RANGE_KEYWORD.keyword) {
        return {
          ...spec, undoDescription,
          undo: (_s: unknown, args: Record<string, string>) =>
            retirer(`${mots[1]}${args.numero ?? ''}`),
        };
      }
      return spec;
    });
  }

  private routingProtocolSpecs(): CommandSpec[] {
    const garder = (path: string): boolean =>
      PORTES_DE_ROUTAGE.has(path.replace(/^no /, ''));
    const options = {
      modes: ['config'], minPrivilege: 15,
      undoFromNegatedPaths: true,
      skip: (path: string) => !garder(path),
      argumentFor: (path: string) => PORTES_DE_ROUTAGE_PLACES[path],
      /*
       * `router ospf <pid> vrf <nom>` : la VRF vient APRES l'identifiant,
       * et la porte gloutonne du trie l'avalait sans la nommer. Declarer
       * la seule place de l'identifiant la faisait refuser au caret,
       * c'est-a-dire perdre une forme que la machine accepte.
       */
      keywordsFor: (path: string) => path !== 'router ospf' ? undefined : [{
        keyword: 'vrf', description: 'Specify a VPN Routing/Forwarding instance',
        afterArguments: true,
        argument: {
          name: 'nom', type: 'WORD' as const, description: 'VPN Routing/Forwarding instance name',
        },
      }],
    };

    return [
      ...specsFromTrieRegistrations(
        (collector) => registerOSPFConfigCommands(collector as unknown as CommandTrie, this),
        options),
      ...specsFromTrieRegistrations(
        (collector) => buildRoutingProtoConfig(
          collector as unknown as CommandTrie, new CommandTrie(), this, this.routingCfg),
        options),
      ...specsFromTrieRegistrations(
        (collector) => buildConfigCommands(collector as unknown as CommandTrie, this),
        options),
    ];
  }

  private routerShowSpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => this.registerRouterShowViews(collector as unknown as CommandTrie),
      {
        modes: ['user', 'privileged'], minPrivilege: 1,
        skip: (path) => !ROUTER_SHOW_VIEWS.has(path),
        modesFor: (path) => path === 'show tech-support' ? ['privileged'] : undefined,
        keywordsFor: (path) => continuationsPourLeSocle(path, SOCLE, ROUTEUR_SEUL),
        restDescriptionFor: (path) => ROUTER_SHOW_ARGUMENTS[path],
        restLiteralFor: (path) => ROUTER_SHOW_ARGUMENTS[path] === undefined ? undefined : 'WORD',
      },
    );
  }

  private vuesShowRestantes(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => {
        const trie = collector as unknown as CommandTrie;
        buildIPSecPrivilegedCommands(trie, this);
      },
      {
        modes: ['user', 'privileged'], minPrivilege: 1,
        skip: (path) => !VUES_SHOW_RESTANTES.has(path),
        keywordsFor: (path) => continuationsPourLeSocle(path, SOCLE, ROUTEUR_SEUL),
      },
    );
  }

  private clearIpv6Specs(): CommandSpec[] {
    const exec = ['user', 'privileged'];
    const vue = (
      keyword: string, description: string, effacer: () => void,
    ): CommandSpec => ({
      id: `clear-ipv6-${keyword}`, path: ['clear', 'ipv6', keyword], description,
      modes: exec, minPrivilege: 15,
      run: () => { effacer(); return ''; },
    });

    return [
      vue('neighbors', 'Clear IPv6 neighbour cache', () => this.d()._clearNeighborCache()),
      vue('traffic', 'Clear IPv6 traffic statistics', () => this.d()._clearIpv6Counters()),
    ];
  }

  private ipv6ReglagesSpecs(): CommandSpec[] {
    const port = () => {
      const iface = this.selectedInterfaceName();
      return iface ? this.d().getPort(iface) : undefined;
    };
    const effacerMtu = (): string => {
      port()?.setIPv6MTU(null);
      return '';
    };
    const effacerFiltre = (): string => {
      const iface = this.selectedInterfaceName();
      if (iface) delete getSecurityConfig(this.d()).ifaceFlags(iface).ipv6TrafficFilter;
      return '';
    };

    return [
      {
        id: 'ipv6-mtu-undo',
        path: ['ipv6', 'mtu'],
        description: 'Set IPv6 MTU',
        undoDescription: 'Restore the default IPv6 MTU',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        existsOnlyNegated: true,
        run: effacerMtu, undo: effacerMtu,
      },
      {
        id: 'ipv6-traffic-filter-undo',
        path: ['ipv6', 'traffic-filter'],
        description: 'Apply IPv6 ACL',
        undoDescription: 'Remove the IPv6 ACL from this interface',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        existsOnlyNegated: true,
        run: effacerFiltre, undo: effacerFiltre,
      },
      {
        id: 'ipv6-unicast-routing',
        path: ['ipv6', 'unicast-routing'],
        description: 'Enable IPv6 unicast routing',
        undoDescription: 'Disable IPv6 unicast routing',
        modes: ['config'], minPrivilege: 15,
        run: () => { this.d().enableIPv6Routing(); return ''; },
        undo: () => { this.d().disableIPv6Routing(); return ''; },
      },
      {
        id: 'ipv6-cef',
        path: ['ipv6', 'cef'],
        description: 'Enable IPv6 CEF',
        undoDescription: 'Disable IPv6 CEF',
        modes: ['config'], minPrivilege: 15,
        run: () => { getSecurityConfig(this.d()).ipv6Cef = true; return ''; },
        undo: () => { getSecurityConfig(this.d()).ipv6Cef = false; return ''; },
      },
      {
        id: 'ipv6-enable',
        path: ['ipv6', 'enable'],
        description: 'Enable IPv6 on interface',
        undoDescription: 'Disable IPv6 on interface',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: () => { port()?.enableIPv6(); return ''; },
        undo: () => {
          const p = port();
          if (p && !p.getIPv6Addresses().some(e => e.origin === 'static')) p.disableIPv6();
          return '';
        },
      },
      {
        id: 'ipv6-mtu',
        path: ['ipv6', 'mtu', {
          name: 'octets', type: 'INT', range: [1280, 9216],
          description: 'IPv6 MTU, in bytes',
        }],
        description: 'Set IPv6 MTU',
        undoDescription: 'Restore the default IPv6 MTU',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: (_session, args) => {
          port()?.setIPv6MTU(parseInt(args.octets, 10));
          return '';
        },
        undo: effacerMtu,
      },
      {
        id: 'ipv6-traffic-filter',
        path: ['ipv6', 'traffic-filter',
          { name: 'liste', type: 'WORD', description: 'Access-list name' },
          {
            name: 'sens', type: 'ENUM', description: 'Direction the filter applies to',
            values: [
              { keyword: 'in', description: 'Filter incoming packets' },
              { keyword: 'out', description: 'Filter outgoing packets' },
            ],
          }],
        description: 'Apply IPv6 ACL',
        undoDescription: 'Remove the IPv6 ACL from this interface',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: (_session, args) => {
          const iface = this.selectedInterfaceName();
          if (iface) {
            getSecurityConfig(this.d()).ifaceFlags(iface).ipv6TrafficFilter = {
              name: args.liste, direction: args.sens === 'out' ? 'out' : 'in',
            };
          }
          return '';
        },
        undo: effacerFiltre,
      },
    ];
  }

  protected override socleLegends(): SocleLegend[] {
    return [
      ...super.socleLegends(),
      ...ICMP_RATE_LIMIT_LEGENDS.map(([path, legend]) => [path, legend, ['config']] as SocleLegend),
      ...MAP_LEGENDS.map(
        ([chemin, legende, modes]) => [chemin, legende, modes] as SocleLegend),
      [['no'], 'Negate a command or set its defaults', ['config-router']],
      [['area'], 'OSPF area parameters', ['config-router-ospf']],
      [['crypto'], 'Encryption module'],
      [['crypto', 'ipsec'], 'Configure IPSec policy'],
      [['crypto', 'ipsec', 'security-association'], 'Security association parameters'],
      [['crypto', 'ipsec', 'security-association', 'lifetime'], 'Security association lifetime'],
      [['crypto', 'ipsec', 'security-association', 'replay'], 'Anti-replay checking'],
      [['set'], 'Set values for encryption/decryption',
        ['config-crypto-map', 'config-ipsec-profile']],
      [['set', 'security-association'], 'Security association parameters'],
      [['set', 'security-association', 'lifetime'], 'Security association lifetime'],
      [['match'], 'Match clause', ['config-route-map']],
      [['set'], 'Set clause', ['config-route-map']],
      [['match'], 'Match values',
        ['config-crypto-map', 'config-isakmp-profile', 'config-ikev2-profile']],
      [['match'], 'Match values', ['config-ikev2-policy']],
      [['match', 'address'], 'Match address', ['config-ikev2-policy', 'config-ikev2-profile']],
      [['match', 'address', 'local'], 'Local address', ['config-ikev2-policy', 'config-ikev2-profile']],
      [['match', 'fvrf'], 'fvrf of the peer', ['config-ikev2-policy', 'config-ikev2-profile']],
      [['match'], 'Field the record matches on', ['config-flow-record']],
      [['match', 'identity'], 'Match peer identity',
        ['config-isakmp-profile', 'config-ikev2-profile']],
      [['event'], 'Event that triggers the applet', ['config-applet']],
      [['notify'], 'Notification sent when the applet runs', ['config-applet']],
      [['transport'], 'Transport the exporter uses', ['config-flow-exporter']],
      [['template'], 'Template resend policy', ['config-flow-exporter']],
      [['template', 'data'], 'Data template', ['config-flow-exporter']],
      [['cache'], 'Flow cache parameters', ['config-flow-monitor']],
      [['cache', 'timeout'], 'When a flow leaves the cache', ['config-flow-monitor']],
      [['logging'], 'Archive log parameters', ['config-archive-log']],
      [['notify'], 'Notification the archive log sends', ['config-archive-log']],
      [['notify', 'syslog'], 'Syslog notification', ['config-applet', 'config-archive-log']],
      [['log'], 'Configuration change logging', ['config-archive']],
      [['match', 'identity', 'remote'], 'Match the remote identity',
        ['config-ikev2-profile']],
      [['authentication'], 'Authentication method', ['config-ikev2-profile']],
      [['identity'], 'Local identity', ['config-ikev2-profile']],
      ...ikev2KeyringLegends(),
      [['pre-shared-key'], 'Specify the pre-shared key', ['config-keyring']],
      [['pre-shared-key', 'address'], 'Identify the peer by address', ['config-keyring']],
      [['pre-shared-key', 'hostname'], 'Identify the peer by host name', ['config-keyring']],
      [['keyring'], 'Associate a keyring with the profile',
        ['config-ikev2-profile']],
      [['identity'], 'Identity of the GDOI group', ['config-gdoi-group']],
      [['address'], 'Local address of the key server', ['config-gdoi-group']],
      [['server'], 'Key server role of this router', ['config-gdoi-group']],
      [['server', 'address'], 'Register with a remote key server',
        ['config-gdoi-group']],
      [['ipv6'], 'IPv6 interface subcommands'],
      [['ipv6', 'nd'], 'IPv6 neighbor discovery'],
      [['ipv6', 'ospf'], 'OSPFv3 interface commands'],
      [['ipv6', 'nd', 'ra'], 'Router advertisement control'],
      [['show', 'crypto'], 'Encryption module'],
      [['show', 'crypto', 'engine'], 'Show crypto engine info'],
      [['show', 'crypto', 'engine', 'connections'], 'Show crypto engine connections'],
      [['show', 'crypto', 'pki'], 'Show PKI information'],
      [['show', 'crypto', 'pki', 'certificates'], 'Show certificates'],
      [['show', 'crypto', 'ikev2'], 'Show IKEv2 information'],
      [['show', 'crypto', 'ipsec'], 'Show IPsec information'],
      [['show', 'crypto', 'isakmp'], 'Show ISAKMP information'],
      [['show', 'crypto', 'key'], 'Show crypto keys'],
      [['show', 'crypto', 'key', 'mypubkey'], 'Show public keys of this router'],
      [['show', 'ip'], 'IP information'],
      [['show', 'ip', 'bgp'], 'BGP information'],
      [['show', 'ipv6', 'dhcp'], 'Dynamic Host Configuration Protocol'],
      [['show', 'ipv6', 'eigrp'], 'Enhanced Interior Gateway Routing Protocol'],
      [['default-information'], 'Control distribution of default information'],
      [['max-metric'], 'Advertise the maximum metric'],
      [['timers'], 'Protocol timers'],
      [['timers', 'lsa'], 'Link State Advertisement'],
      [['timers', 'pacing'], 'Pacing'],
      [['timers', 'throttle'], 'Throttle timers'],
      [['version'], 'Protocol version'],
      [['show', 'ip', 'pim'], 'PIM information'],
      [['show', 'ip', 'pim', 'rp'], 'PIM Rendezvous Point information'],
      [['show', 'ip', 'igmp'], 'IGMP information'],
      [['show', 'ip', 'eigrp'], 'IP-EIGRP information'],
      [['show', 'eigrp'], 'EIGRP information'],
      [['show', 'eigrp', 'address-family'], 'Address family'],
      [['show', 'eigrp', 'address-family', 'ipv4'], 'IPv4 address family'],
      [['show', 'ip', 'nat'], 'Network Address Translation'],
      [['show', 'ip', 'nat', 'nvi'], 'NAT Virtual Interface'],
      [['object-group'], 'Configure object-group'],
    ];
  }

  private ipv6OspfSpecs(): CommandSpec[] {
    const reglage = (
      keyword: string, description: string, argument: ArgumentSpec,
      champ: string,
    ): CommandSpec => ({
      id: `ipv6-ospf-${keyword}`,
      path: ['ipv6', 'ospf', keyword, argument],
      description,
      modes: ['config-if', 'config-subif'], minPrivilege: 15,
      run: (_session, args) => this.appliquerOspfv3({
        [champ]: argument.type === 'INT' ? parseInt(args[argument.name], 10)
          : args[argument.name].toLowerCase(),
      }),
    });

    return [
      reglage('cost', 'Set OSPFv3 cost', {
        name: 'cout', type: 'INT', range: [1, 65535], description: 'Cost',
      }, 'cost'),
      reglage('priority', 'Set OSPFv3 priority', {
        name: 'priorite', type: 'INT', range: [0, 255], description: 'Priority',
      }, 'priority'),
      reglage('hello-interval', 'Set OSPFv3 hello interval', {
        name: 'secondes', type: 'INT', range: [1, 65535], description: 'Seconds',
      }, 'helloInterval'),
      reglage('dead-interval', 'Set OSPFv3 dead interval', {
        name: 'secondes', type: 'INT', range: [1, 65535], description: 'Seconds',
      }, 'deadInterval'),
      reglage('network', 'Set OSPFv3 network type', {
        name: 'type', type: 'ENUM', description: 'Network type',
        values: [
          { keyword: 'broadcast', description: 'Specify OSPFv3 broadcast multi-access network' },
          { keyword: 'non-broadcast', description: 'Specify OSPFv3 NBMA network' },
          { keyword: 'point-to-multipoint', description: 'Specify OSPFv3 point-to-multipoint network' },
          { keyword: 'point-to-point', description: 'Specify OSPFv3 point-to-point network' },
        ],
      }, 'networkType'),
      {
        id: 'ipv6-ospf-mtu-ignore',
        path: ['ipv6', 'ospf', 'mtu-ignore'],
        description: 'Ignores the MTU in DBD packets',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: () => this.appliquerOspfv3({ mtuIgnore: true }),
        undo: () => this.appliquerOspfv3({ mtuIgnore: false }),
      },
      {
        id: 'ipv6-ospf-authentication-ipsec',
        path: ['ipv6', 'ospf', 'authentication', 'ipsec', 'spi',
          {
            name: 'spi', type: 'INT', range: [256, 4294967295],
            description: 'Security Policy Index',
          },
          {
            name: 'algorithme', type: 'ENUM', description: 'Authentication algorithm',
            values: [
              { keyword: 'md5', description: 'Use MD5 authentication' },
              { keyword: 'sha1', description: 'Use SHA-1 authentication' },
            ],
          },
          {
            name: 'cle', type: 'REST',
            description: 'Key (32 hex digits for MD5, 40 for SHA-1)',
            alternatives: [
              { keyword: '0', description: 'The key is unencrypted' },
              { keyword: '7', description: 'The key is hidden' },
              { keyword: 'WORD', description: 'The key itself' },
            ],
          }],
        description: 'Enable authentication',
        undoDescription: 'Disable authentication',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: (_session, args) => {
          const iface = this.selectedInterfaceName();
          if (iface) {
            setOspfv3InterfaceParams(this.d(), iface, { authentication: ospfv3Association(args.spi, args.algorithme, args.cle) });
          }
          return '';
        },
        undo: () => {
          const iface = this.selectedInterfaceName();
          if (iface) setOspfv3InterfaceParams(this.d(), iface, { authentication: undefined });
          return '';
        },
      },
      {
        id: 'ipv6-ospf-authentication-null',
        path: ['ipv6', 'ospf', 'authentication', 'null'],
        description: 'Use no authentication',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: () => {
          const iface = this.selectedInterfaceName();
          if (iface) setOspfv3InterfaceParams(this.d(), iface, { authentication: undefined });
          return '';
        },
      },
      {
        id: 'ipv6-ospf-area',
        path: ['ipv6', 'ospf',
          {
            name: 'processus', type: 'INT', range: [1, 65535],
            description: 'Process ID',
          },
          'area',
          {
            name: 'aire', type: 'WORD',
            description: 'OSPFv3 area ID as a decimal value or as an IP address',
          }],
        description: 'Enable OSPFv3 on this interface',
        undoDescription: 'Remove this interface from the OSPFv3 process',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: (_session, args) => {
          const iface = this.selectedInterfaceName();
          if (iface) {
            enableOspfv3OnInterface(
              this.d(), iface, parseInt(args.processus, 10), args.aire);
          }
          return '';
        },
        undo: () => {
          const iface = this.selectedInterfaceName();
          if (iface) disableOspfv3OnInterface(this.d(), iface);
          return '';
        },
      },
    ];
  }

  private appliquerOspfv3(patch: Ospfv3InterfaceSettings): string {
    const iface = this.selectedInterfaceName();
    if (iface) setOspfv3InterfaceParams(this.d(), iface, patch);
    return '';
  }


  /**
   * `ipv6 nd …` — les controles de l'annonce de routeur.
   *
   * Declares ICI et non dans la base : `setRaParams` est une methode du
   * ROUTEUR, et un commutateur de ce depot n'annonce rien. Les declarer
   * dans la base les ferait paraitre sur une machine qui ne peut pas y
   * repondre.
   */
  private ipv6NdSpecs(): CommandSpec[] {
    const drapeau = (
      path: readonly string[], description: string, undoDescription: string,
      poser: (valeur: boolean) => Record<string, unknown>,
    ): CommandSpec => ({
      id: path.join('-'), path: [...path], description,
      modes: ['config-if', 'config-subif'], minPrivilege: 15,
      run: () => this.appliquerRa(poser(true)),
      undo: () => this.appliquerRa(poser(false)),
      undoDescription,
    });

    return [
      drapeau(['ipv6', 'nd', 'managed-config-flag'],
        'Set the M flag in router advertisements', 'Clear the M flag',
        (valeur) => ({ managedFlag: valeur })),
      drapeau(['ipv6', 'nd', 'other-config-flag'],
        'Set the O flag in router advertisements', 'Clear the O flag',
        (valeur) => ({ otherConfigFlag: valeur })),
      {
        id: 'ipv6-nd-ra-suppress',
        // `suppress` tait l'annonce spontanee ; `suppress all` tait aussi
        // la reponse a une sollicitation. La distinction est celle
        // d'IOS, et elle est OBSERVABLE : sous `suppress` seul, un hote
        // qui arrive s'autoconfigure quand meme, parce qu'il sollicite.
        path: ['ipv6', 'nd', 'ra', 'suppress', {
          name: 'portee', type: 'ENUM', optional: true,
          description: 'Extent of the suppression',
          values: [{ keyword: 'all', description: 'Also suppress solicited advertisements' }],
        }],
        description: 'Suppress router advertisements',
        undoDescription: 'Resume router advertisements',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: (_session, args) =>
          this.appliquerRa({ enabled: false, suppressAll: args.portee === 'all' }),
        undo: () => this.appliquerRa({ enabled: true, suppressAll: false }),
      },
      {
        id: 'ipv6-nd-ra-lifetime',
        // Une duree de vie NULLE ne coupe pas l'autoconfiguration
        // (RFC 4861 §4.2) : l'hote garde son adresse et ne pose pas de
        // route par defaut. Zero est donc une valeur, pas une absence.
        path: ['ipv6', 'nd', 'ra', 'lifetime', {
          name: 'secondes', type: 'INT', range: [0, 9000],
          description: 'Router lifetime advertised, in seconds',
        }],
        description: 'Set the router lifetime advertised in RAs',
        modes: ['config-if', 'config-subif'], minPrivilege: 15,
        run: (_session, args) =>
          this.appliquerRa({ routerLifetime: parseInt(args.secondes, 10) }),
      },
    ];
  }

  private appliquerRa(patch: Record<string, unknown>): string {
    const iface = this.selectedInterfaceName();
    if (!iface) return '';
    (this.d() as unknown as {
      setRaParams?: (iface: string, patch: Record<string, unknown>) => void;
    }).setRaParams?.(iface, patch);
    return '';
  }

  selectedInterfaceName(): string | null {
    return this.selectedInterface ?? null;
  }

  setInterfaceArpTimeout(iface: string, seconds: number | null): void {
    this.d().setArpTimeoutSec(iface, seconds);
  }

  dhcpClientEnable(iface: string, line: string): void {
    this.d().getDhcpClientAgent().enable(iface, line);
  }

  dhcpClientDisable(iface: string): boolean {
    return this.d().getDhcpClientAgent().disable(iface);
  }

  dhcpClientRelease(iface: string): boolean {
    return this.d().getDhcpClientAgent().release(iface);
  }

  dhcpClientRenew(iface: string): boolean {
    return this.d().getDhcpClientAgent().renew(iface);
  }

  dhcpClientLeases(): DhcpClientLeaseView[] {
    return this.d().getDhcpClientAgent().leases().map(l => ({
      iface: l.iface,
      ipAddress: l.ipAddress,
      subnetMask: l.subnetMask,
      serverIdentifier: l.serverIdentifier,
      leaseDuration: l.leaseDuration,
      renewalTime: l.renewalTime,
      rebindingTime: l.rebindingTime,
    }));
  }

  dhcpClientResolveInterface(name: string): string | null {
    return this.resolveInterfaceName(name);
  }

  pendingInterfaceConfig(iface: string): Record<string, unknown> {
    const extra = this.d()._getOSPFExtraConfig();
    const pending = extra.pendingIfConfig.get(iface) ?? {};
    extra.pendingIfConfig.set(iface, pending);
    return pending as Record<string, unknown>;
  }

  ipsecShow(method: string, ...args: Array<string | undefined>): string {
    const engine = this.d()._getIPSecEngineInternal() as unknown as
      Record<string, ((...a: Array<string | undefined>) => string) | undefined> | null;
    return engine?.[method]?.(...args) ?? 'IPSec not configured.';
  }

  cryptoMapShow(scope: CryptoMapShowScope): string {
    return this.d()._getIPSecEngineInternal()?.showCryptoMap(scope, (accessList) => this.cryptoAccessListRules(accessList))
      ?? 'IPSec not configured.';
  }

  private cryptoAccessListRules(accessList: string): string[] {
    const list = this.d()._getAccessListsInternal().find((acl) => (acl.name ?? String(acl.id)) === accessList);
    return (list?.entries ?? []).map((entry) => formatCiscoAclEntry('extended', entry));
  }

  cryptoInterfaceName(typed: string): string {
    return this.resolveInterfaceName(typed) ?? typed;
  }

  clearAllSecurityAssociations(): void {
    this.d()._getIPSecEngineInternal()?.clearAllSAs();
  }

  clearSecurityAssociationsForPeer(peer: string): void {
    this.d()._getIPSecEngineInternal()?.clearSAsForPeer(peer);
  }

  tunnelSettingsChanged(iface: string): void {
    this.d().tunnelSettingsChanged(iface);
  }

  canonicalInterfaceName(typed: string): string | null {
    const [, family, number] = /^([a-z-]+?)([\d/.]+)$/i.exec(typed) ?? [];
    const virtual = TYPES_VIRTUELS[family?.toLowerCase() ?? ''];
    return this.resolveInterfaceName(typed) ?? (virtual === undefined ? null : `${virtual}${number}`);
  }

  setTunnelProtection(iface: string, profile: string, shared: boolean): void {
    this.d()._getIPSecEngineInternal()?.setTunnelProtection(iface, profile, shared);
  }

  removeTunnelProtection(iface: string): void {
    this.d()._getIPSecEngineInternal()?.removeTunnelProtection(iface);
  }

  onTunnelModeSet(iface: string, mode: string): void {
    if (mode.toLowerCase() === 'gre multipoint') {
      this.d().getDmvpnService().registerTunnel({ ifName: iface, role: 'hub', phase: 3 });
    }
  }

  // ─── Router-specific state ───────────────────────────────────────
  /** Real config-driven HSRP/VRRP/GLBP state (router-only; L2 switches none). */
  private get fhrp(): FhrpRepository { return this.d().getFhrpRepository(); }
  private readonly keyChains = new KeyChainRepository();
  private keyChainHost(): KeyChainHost {
    return {
      chains: () => this.getKeyChains(),
      selectedChain: () => this.getSelectedKeyChain(),
      selectChain: (name) => this.setSelectedKeyChain(name),
      selectedKey: () => {
        const chain = this.getSelectedKeyChain();
        const id = this.getSelectedKeyChainKey();
        return chain === null || id === null ? null : this.getKeyChains().ensureKey(chain, id);
      },
      selectKey: (id) => this.setSelectedKeyChainKey(id),
    };
  }

  getKeyChains(): KeyChainRepository { return this.keyChains; }
  private readonly policy = new PolicyRepository((name, entries, v6) => {
    this.r().getIpPrefixListStore().replace(name, v6 ? 'ipv6' : 'ipv4', entries.map(({ seq, action, prefix, ge, le }) => {
      const [network, length] = prefix.split('/');
      return { index: seq, action, network, prefixLength: Number(length), greaterEqual: ge, lessEqual: le };
    }));
  });
  private readonly routingCfg = new RoutingConfigRepository();
  /** Lu par le sérialiseur de configuration (`showRunningConfig`). */
  getRoutingConfig(): RoutingConfigRepository { return this.routingCfg; }
  getPolicyRepo(): PolicyRepository { return this.policy; }
  private selectedRoutingProto: { proto: 'rip' | 'eigrp' | 'bgp'; asn?: number } | null = null;
  getSelectedRoutingProto(): { proto: 'rip' | 'eigrp' | 'bgp'; asn?: number } | null {
    return this.selectedRoutingProto;
  }
  setSelectedRoutingProto(v: { proto: 'rip' | 'eigrp' | 'bgp'; asn?: number } | null): void {
    this.selectedRoutingProto = v;
  }
  private selectedTrack: number | null = null;
  private selectedIpSla: number | null = null;
  private selectedRouteMap: { name: string; seq: number } | null = null;
  getSelectedRouteMap(): { name: string; seq: number } | null { return this.selectedRouteMap; }
  setSelectedRouteMap(v: { name: string; seq: number } | null): void { this.selectedRouteMap = v; }

  private namedAclEditContext(): NamedAclEditContext {
    return {
      engine: () => this.d()._getACLEngineInternal(),
      getSelectedACL: () => this.getSelectedACL(),
    };
  }

  private aclHeadHost(): AclHeadHost {
    const entree = (id: number, action: 'permit' | 'deny', queue: string): string => {
      const type = IOS_ACL_NUMBERING(id);
      const parsed = parseCiscoAce(queue.split(/\s+/).filter(Boolean), type);
      if ('error' in parsed) return parsed.error;
      const acl = this.d()._getAccessListsInternal().find(a => a.id === id);
      if (aceAlreadyListed(acl, type, action, parsed.opts)) return '';
      this.d().addAccessListEntry(id, action, parsed.opts);
      return '';
    };

    return {
      addNumbered: entree,
      addNumberedRemark: (id, texte) => {
        const type = IOS_ACL_NUMBERING(id);
        this.d().addAccessListEntry(id, 'permit', {
          srcIP: new IPAddress('0.0.0.0'),
          srcWildcard: new SubnetMask('255.255.255.255'),
          ...(type === 'extended' ? {
            protocol: 'ip',
            dstIP: new IPAddress('0.0.0.0'),
            dstWildcard: new SubnetMask('255.255.255.255'),
          } : {}),
          remark: texteDeRemarque(texte.split(/\s+/).filter(Boolean)),
        });
        return '';
      },
      removeNumbered: (id) => { this.d().removeAccessList(id); return ''; },
      enterNamed: (kind, nom) => {
        this.d()._ensureNamedAccessList(nom, kind);
        this.setSelectedACL(nom);
        this.setSelectedACLType(kind);
        this.setMode((kind === 'standard'
          ? 'config-std-nacl' : 'config-ext-nacl') as CiscoShellMode);
        return '';
      },
      removeNamed: (_kind: AclKind, nom) => {
        this.d().removeNamedAccessList(nom);
        return '';
      },
      resequenceNamed: (nom, debut, pas) =>
        this.d()._resequenceNamedACL(nom, debut, pas)
          ? '' : `% Access-list ${nom} not found`,
    };
  }

  private routeMapHost(): RouteMapHost {
    const clause = () => {
      const sel = this.selectedRouteMap;
      return sel ? this.policy.findRouteMapClause(sel.name, sel.seq) ?? null : null;
    };
    const liste = (kind: RouteMapClauseKind) => {
      const c = clause();
      if (!c) return null;
      return kind === 'match' ? c.match : c.set;
    };

    return {
      enterClause: (nom, action, seq) => {
        this.policy.ensureRouteMap(nom, action, seq);
        this.selectedRouteMap = { name: nom, seq };
        return '';
      },
      removeMap: (nom) => { this.policy.removeRouteMap(nom); return ''; },
      addClause: (kind, mots, queue) => {
        const args = [...mots, ...queue.split(/\s+/).filter(Boolean)];
        const lu = parseRouteMapClause(kind, args);
        if (!('line' in lu)) refuserSelonLeJuge(kind, mots, args.slice(mots.length));
        const cible = liste(kind);
        if (!cible) return '';
        const valeur = lu.line.slice(kind.length + 1);
        if (!cible.includes(valeur)) cible.push(valeur);
        return '';
      },
      removeClause: (kind, mots) => {
        const c = clause();
        if (!c) return '';
        const prefixe = mots.join(' ').toLowerCase();
        const garde = (l: string) => !l.toLowerCase().startsWith(prefixe);
        if (kind === 'match') c.match = c.match.filter(garde);
        else c.set = c.set.filter(garde);
        return '';
      },
      setDescription: (texte) => {
        const c = clause();
        if (c) c.description = texte;
        return '';
      },
    };
  }
  getSelectedTrack(): number | null { return this.selectedTrack; }
  setSelectedTrack(id: number | null): void { this.selectedTrack = id; }
  getSelectedIpSla(): number | null { return this.selectedIpSla; }
  setSelectedIpSla(id: number | null): void { this.selectedIpSla = id; }
  private selectedDHCPPool: string | null = null;
  private selectedACL: string | null = null;
  private selectedACLType: 'standard' | 'extended' | null = null;

  // IPSec selection state
  private selectedISAKMPPriority: number | null = null;
  private selectedISAKMPProfile: string | null = null;
  private selectedISAKMPKeyring: string | null = null;
  private selectedTransformSet: string | null = null;
  private selectedCryptoMap: string | null = null;
  private selectedCryptoMapSeq: number | null = null;
  private selectedCryptoMapIsDynamic: boolean = false;
  private selectedIPSecProfile: string | null = null;
  private selectedIKEv2Proposal: string | null = null;
  private selectedIKEv2Policy: string | null = null;
  private selectedIKEv2Keyring: string | null = null;
  private selectedIKEv2KeyringPeer: string | null = null;
  private selectedIKEv2Profile: string | null = null;
  private selectedGdoiGroup: string | null = null;

  // ─── FSM (router-specific mode hierarchy) ────────────────────────
  protected readonly fsm = new CLIStateMachine<CiscoShellMode>('user', CISCO_IOS_MODES, 'user', 'privileged');

  // ─── Additional tries (beyond base's user/privileged/config/configIf) ─
  private configDhcpTrie = new CommandTrie();
  private configDhcpPoolClassTrie = new CommandTrie();
  private configTrackTrie = new CommandTrie();
  private configVrfTrie = new CommandTrie();
  private selectedVRF: string | null = null;
  private selectedVLAN: number | null = null;
  private configIpSlaTrie = new CommandTrie();
  private configIpSlaHttpRawTrie = new CommandTrie();
  private readonly configIpSlaTypeTries: Record<string, CommandTrie> = {
    'config-ipsla-echo': new CommandTrie(),
    'config-ipsla-icmpjitter': new CommandTrie(),
    'config-ipsla-jitter': new CommandTrie(),
    'config-ipsla-udp': new CommandTrie(),
    'config-ipsla-tcp': new CommandTrie(),
    'config-ipsla-http': new CommandTrie(),
    'config-ipsla-dns': new CommandTrie(),
    'config-ipsla-pathecho': new CommandTrie(),
  };
  private configRouteMapTrie = new CommandTrie();
  private configRouterTrie = new CommandTrie();
  private configRouterOspfTrie = new CommandTrie();
  private configRouterOspfv3Trie = new CommandTrie();
  private configStdNaclTrie = new CommandTrie();
  private configExtNaclTrie = new CommandTrie();
  private configIpv6NaclTrie = new CommandTrie();
  // IPSec sub-mode tries
  private configIsakmpTrie = new CommandTrie();
  private configIsakmpProfileTrie = new CommandTrie();
  private configKeyringTrie = new CommandTrie();
  private configTfsetTrie = new CommandTrie();
  private configCryptoMapTrie = new CommandTrie();
  private configIpsecProfileTrie = new CommandTrie();
  private configIkev2ProposalTrie = new CommandTrie();
  private configIkev2PolicyTrie = new CommandTrie();
  private configIkev2KeyringTrie = new CommandTrie();
  private configIkev2KeyringPeerTrie = new CommandTrie();
  private configIkev2ProfileTrie = new CommandTrie();
  private configGdoiGroupTrie = new CommandTrie();
  private configTimeRangeTrie = new CommandTrie();
  private configCmapTrie = new CommandTrie();
  private configPmapTrie = new CommandTrie();
  private configPmapClassTrie = new CommandTrie();
  private configCpTrie = new CommandTrie();
  private configZoneTrie = new CommandTrie();
  private configZonePairTrie = new CommandTrie();
  private configRadiusServerTrie = new CommandTrie();
  private configTacacsServerTrie = new CommandTrie();
  private configAaaGroupTrie = new CommandTrie();
  private configCaTrustpointTrie = new CommandTrie();
  private configCaTrustpoolTrie = new CommandTrie();
  private configAppletTrie = new CommandTrie();
  private configFlowExporterTrie = new CommandTrie();
  private configFlowRecordTrie = new CommandTrie();
  private configFlowMonitorTrie = new CommandTrie();
  private configArchiveTrie = new CommandTrie();
  private configArchiveLogTrie = new CommandTrie();
  private configDhcpClassTrie = new CommandTrie();
  private configIpv6DhcpTrie = new CommandTrie();
  private configKeychainTrie = new CommandTrie();
  private configKeychainKeyTrie = new CommandTrie();
  private selectedKeyChain: string | null = null;
  private selectedKeyChainKey: number | null = null;
  getSelectedKeyChain(): string | null { return this.selectedKeyChain; }
  setSelectedKeyChain(n: string | null): void { this.selectedKeyChain = n; }
  getSelectedKeyChainKey(): number | null { return this.selectedKeyChainKey; }
  setSelectedKeyChainKey(n: number | null): void { this.selectedKeyChainKey = n; }

  private selectedTimeRange: string | null = null;
  private selectedClassMap: string | null = null;
  private selectedPolicyMap: string | null = null;
  private selectedPolicyClass: string | null = null;
  private controlPlaneActive: boolean = false;
  private selectedZone: string | null = null;
  private selectedZonePair: string | null = null;
  private selectedRadiusServer: string | null = null;
  private selectedTacacsServer: string | null = null;
  private selectedAaaGroup: string | null = null;
  private selectedPkiTrustpoint: string | null = null;
  private selectedPkiServer: string | null = null;
  private selectedIsakmpGroup: string | null = null;
  private selectedEzvpnTunnel: string | null = null;
  private selectedBrowserProxy: string | null = null;
  private selectedCertificateMap: CertificateMap | null = null;
  private configCertificateMapTrie = new CommandTrie();
  private selectedCryptoIdentity: string | null = null;
  private configCryptoIdentityTrie = new CommandTrie();
  private configBrowserProxyTrie = new CommandTrie();
  private configCryptoEzvpnTrie = new CommandTrie();
  private configIsakmpGroupTrie = new CommandTrie();
  private configCaServerTrie = new CommandTrie();
  private configPwTrie = new CommandTrie();
  private configVfiTrie = new CommandTrie();
  private selectedPwClass: string | null = null;
  private selectedVfi: string | null = null;
  private selectedApplet: string | null = null;
  private selectedFlowExporter: string | null = null;
  private selectedFlowRecord: string | null = null;
  private selectedFlowMonitor: string | null = null;

  getTimeRange(): string | null { return this.selectedTimeRange; }
  setTimeRange(n: string | null): void { this.selectedTimeRange = n; }
  getClassMap(): string | null { return this.selectedClassMap; }
  private negationHost(): NegationHost {
    return {
      retirerInterface: (nomTape) => {
        const combine = nomTape.replace(/\s+/g, '');
        const type = combine.match(
          /^(loopback|lo|tunnel|tu|virtual-template|port-channel|po|vlan|nve)([\d/.]+)$/i);
        const nom = type
          ? `${TYPES_VIRTUELS[type[1].toLowerCase()]}${type[2]}`
          : this.resolveInterfaceName(nomTape);
        if (!nom) return formatInvalidInput(13);
        if (!this.d()._removeVirtualInterface(nom)) return formatInvalidInput(13);
        if (this.getSelectedInterface() === nom) this.setSelectedInterface(null);
        return '';
      },
      poserStatiqueDeReseau: (local, global, prefixe, vrf) => {
        let prefixLen = 24;
        if (prefixe !== undefined) {
          const longueur = networkPrefixLength(prefixe);
          if (longueur === null) {
            return prefixe.startsWith('/')
              ? `% Invalid prefix-length ${prefixe}.`
              : `% Invalid mask ${prefixe}.`;
          }
          prefixLen = longueur;
        }
        const res = this.d()._getNATEngine().addStaticEntry(
          { localIP: local, globalIP: global, isNetwork: true, prefixLen, vrf });
        return res.ok === false ? `% ${natStaticErrorMessage(res.reason)}` : '';
      },
      retirerStatiqueDeReseau: (local, global) => {
        this.d()._getNATEngine().removeStaticEntry(local, global);
        return '';
      },
    };
  }

  private mapHost(): MapHost {
    const sec = () => getSecurityConfig(this.d());
    return {
      ouvrirClassMap: (nom, sorte, matchAll) => {
        sec().ensureClassMap(nom, sorte, matchAll);
        this.setClassMap(nom);
        this.mode = 'config-cmap' as typeof this.mode;
        return '';
      },
      retirerClassMap: (nom) => { sec().removeClassMap(nom); return ''; },
      ouvrirPolicyMap: (nom, sorte) => {
        sec().ensurePolicyMap(nom, sorte);
        this.setPolicyMap(nom);
        this.mode = 'config-pmap' as typeof this.mode;
        return '';
      },
      retirerPolicyMap: (nom) => { sec().removePolicyMap(nom); return ''; },
    };
  }

  setClassMap(n: string | null): void { this.selectedClassMap = n; }
  getPolicyMap(): string | null { return this.selectedPolicyMap; }
  setPolicyMap(n: string | null): void { this.selectedPolicyMap = n; }
  getPolicyClass(): string | null { return this.selectedPolicyClass; }
  setPolicyClass(n: string | null): void { this.selectedPolicyClass = n; }
  getControlPlane(): boolean { return this.controlPlaneActive; }
  setControlPlane(v: boolean): void { this.controlPlaneActive = v; }
  private zoneHost(): ZoneHost {
    const sec = () => getSecurityConfig(this.d());
    return {
      declareZone: (name) => {
        sec().zones.set(name, { name });
        this.selectedZone = name;
      },
      declareZonePair: (name, source, destination) => {
        sec().zonePairs.set(name, { name, source, destination });
        this.selectedZonePair = name;
      },
      removeZone: (name) => {
        sec().zones.delete(name);
        for (const flags of sec().interfaceFlags.values()) if (flags.zoneMember === name) delete flags.zoneMember;
        for (const [pairName, pair] of sec().zonePairs) if (pair.source === name || pair.destination === name) sec().zonePairs.delete(pairName);
      },
      removeZonePair: (name) => { sec().zonePairs.delete(name); },
      setZoneMember: (zone) => {
        for (const iface of this.selectedPortsForConfigIf()) {
          if (zone === null) delete sec().ifaceFlags(iface).zoneMember;
          else sec().ifaceFlags(iface).zoneMember = zone;
        }
      },
    };
  }

  getZone(): string | null { return this.selectedZone; }
  setZone(n: string | null): void { this.selectedZone = n; }
  getZonePair(): string | null { return this.selectedZonePair; }
  setZonePair(n: string | null): void { this.selectedZonePair = n; }
  getRadiusServer(): string | null { return this.selectedRadiusServer; }
  setRadiusServer(n: string | null): void { this.selectedRadiusServer = n; }
  getTacacsServer(): string | null { return this.selectedTacacsServer; }
  setTacacsServer(n: string | null): void { this.selectedTacacsServer = n; }
  getAaaGroup(): string | null { return this.selectedAaaGroup; }
  setAaaGroup(n: string | null): void { this.selectedAaaGroup = n; }
  private enrollmentHostFor(device: CiscoRouter): TrustpointEnrollmentHost {
    const router = () => device;
    return {
      security: () => getSecurityConfig(router()),
      client: () => new PkiEnrollmentClient({
        tcp: () => router().getTcpStack(),
        resolve: (name) => router().resolveHostname(name),
      }),
      downloadCrl: (tp) => (tp.localCert === undefined ? Promise.resolve(false) : downloadPublishedCrl(router(), tp, tp.localCert)),
      hostname: () => router()._getHostnameInternal(),
      fqdn: () => [router()._getHostnameInternal(), router()._getDnsConfig().domainName].filter(Boolean).join('.'),
      serialNumber: () => chassisSerial(CISCO_HARDWARE_PROFILES[this.getChassisProfile()], device.id),
      interfaceAddress: (name) => {
        const port = resolveInterfaceName(router(), name);
        return port === null ? null : router().getPort(port)?.getIPAddress() ?? null;
      },
      install: (tp) => installTrustpointIdentity(router(), tp),
      now: () => router().getSystemClockMs(),
      after: (ms, fn) => router().scheduleAfter(ms, fn),
      cancel: (handle) => router().cancelScheduled(handle),
    };
  }

  trustpointChanged(trustpoint: PkiTrustpoint): void {
    installTrustpointIdentity(this.d() as CiscoRouter, trustpoint);
  }

  trustpointInterface(typed: string): string | null {
    return resolveInterfaceName(this.d() as CiscoRouter, typed);
  }

  private pkiHost(): PkiHost {
    const device = this.d() as CiscoRouter;
    const router = () => device;
    const enrollment = this.enrollmentHostFor(device);
    return {
      security: () => getSecurityConfig(router()),
      authenticate: (name) => { this._pendingAsync = authenticateTrustpoint(enrollment, name); return ''; },
      enroll: (name) => { this._pendingAsync = enrollTrustpoint(enrollment, name); return ''; },
      requestCrl: (name) => { this._pendingAsync = requestCrl(enrollment, name); return ''; },
      clearCrls: () => clearCrls(enrollment),
      renderCertificates: (name, verbose) => {
        const found = this.trustpointsNamed(router(), name);
        return typeof found === 'string' ? found : renderCertificates(found, verbose) || 'No PKI certificates installed';
      },
      renderCertificatesPem: (name) => {
        const found = this.trustpointsNamed(router(), name);
        return typeof found === 'string' ? found : renderCertificatesPem(found);
      },
      renderCrls: () => renderCrls(enrollment),
      selectTrustpoint: (name) => { this.selectedPkiTrustpoint = name; },
      removeTrustpoint: (name) => {
        const security = getSecurityConfig(router());
        security.pkiTrustpoints.delete(name);
        router().clearIkeCertAuth();
        installTrustpointIdentities(router());
      },
      exportPem: (name, cipher, phrase, destination) => {
        const trustpoint = getSecurityConfig(router()).pkiTrustpoints.get(name);
        if (!trustpoint) return `% Trustpoint ${name} not configured`;
        const exported = exportTrustpointPem(trustpoint, cipher, phrase);
        if ('error' in exported) return exported.error;
        if (destination === null) return exported.text;
        this._pendingAsync = this.writeUrl(destination, exported.text);
        return '';
      },
      exportPkcs12: (name, destination, phrase) => {
        const trustpoint = getSecurityConfig(router()).pkiTrustpoints.get(name);
        if (!trustpoint) return `% Trustpoint ${name} not configured`;
        const exported = exportTrustpointPkcs12(trustpoint, phrase);
        if ('error' in exported) return exported.error;
        this._pendingAsync = this.writeUrl(destination, bytesToFileText(exported.bytes));
        return '';
      },
      importPkcs12: (name, source, phrase) => {
        const trustpoint = getSecurityConfig(router()).pkiTrustpoints.get(name);
        if (!trustpoint) return `% Trustpoint ${name} not configured`;
        const problem = passphraseProblem(phrase);
        if (problem) return problem;
        this._pendingAsync = this.readUrl(source).then((read) => {
          if ('error' in read) return read.error;
          const imported = parseTrustpointPkcs12(fileTextToBytes(read.text), phrase);
          return this.installImported(router(), name, imported, false, '% PKCS12 import succeeded.');
        });
        return '';
      },
      importPem: (name, source, phrase, exportable) => {
        const trustpoint = getSecurityConfig(router()).pkiTrustpoints.get(name);
        if (!trustpoint) return `% Trustpoint ${name} not configured`;
        const problem = phrase === null ? null : passphraseProblem(phrase);
        if (problem) return problem;
        this._pendingAsync = this.readUrl(source).then((read) =>
          'error' in read ? read.error : this.importPemText(router(), name, read.text, phrase, exportable));
        return '';
      },
      importTrustpool: (source, clean) => {
        const target = router();
        if (source === null) {
          getSecurityConfig(target).trustpool.certificates = [];
          installTrustpointIdentities(target);
          return '';
        }
        this._pendingAsync = this.readUrl(source).then((read) =>
          'error' in read ? read.error : this.importBundleText(target, read.text, clean));
        return '';
      },
      setCabundleUrl: (url) => {
        const target = router();
        getSecurityConfig(target).trustpool.cabundleUrl = url ?? undefined;
        if (url === null) return '';
        this._pendingAsync = this.readUrl(url).then((read) =>
          'error' in read ? read.error : this.importBundleText(target, read.text, false));
        return '';
      },
      setChainValidation: (enabled) => {
        getSecurityConfig(router()).trustpool.chainValidation = enabled;
        installTrustpointIdentities(router());
      },
      resetTrustpoolPolicy: () => {
        const pool = getSecurityConfig(router()).trustpool;
        pool.cabundleUrl = undefined;
        pool.chainValidation = false;
        installTrustpointIdentities(router());
      },
      renderTrustpool: (policy) => renderTrustpool(getSecurityConfig(router()).trustpool, policy),
      selectServer: (name) => { this.selectedPkiServer = name; },
      selectedServer: () => this.selectedPkiServer,
    };
  }

  protected override pkiPastePlan(
    kind: 'ca' | 'certificate' | 'trustpool' | 'trustpool-clean', trustpoint: string, device: CiscoRouter | undefined,
  ): CommandInteractionPlan | null {
    if (!device) return null;
    if (kind === 'trustpool' || kind === 'trustpool-clean') {
      return {
        steps: [
          { kind: 'output', lines: ['Enter PEM-formatted CA certificates.', 'End with a blank line or the word "quit" on a line by itself'] },
          {
            kind: 'collect', prompt: '', storeAs: 'pasted_certificate',
            accept: (line, accumulated) => {
              const done = line.trim() === 'quit' || (line.trim() === '' && accumulated.some((entry) => entry.includes('-----END')));
              return done ? { done: true, body: accumulated.join('\n') } : { done: false };
            },
          },
          {
            kind: 'run',
            run: async (rt) => { rt.output(this.importBundleText(device, rt.values.get('pasted_certificate') ?? '', kind === 'trustpool-clean')); },
          },
        ],
      };
    }
    const known = getSecurityConfig(device).pkiTrustpoints.get(trustpoint);
    if (!known) return null;
    const enrollment = this.enrollmentHostFor(device);
    if (kind === 'ca' && known.source !== 'terminal') {
      return { steps: this.caAcceptanceSteps(enrollment, known, () => fetchCaCertificate(enrollment, trustpoint)) };
    }
    return {
      steps: [
        { kind: 'output', lines: [`Enter the base 64 encoded ${kind === 'ca' ? 'CA' : ''} certificate.`.replace('  ', ' '), 'End with a blank line or the word "quit" on a line by itself'] },
        {
          kind: 'collect', prompt: '', storeAs: 'pasted_certificate',
          accept: (line, accumulated) => {
            const done = line.trim() === 'quit' || (line.trim() === '' && accumulated.some((entry) => entry.includes('-----END')));
            return done ? { done: true, body: accumulated.join('\n') } : { done: false };
          },
        },
        ...(kind === 'ca'
          ? this.caAcceptanceSteps(enrollment, known, async (pasted) => pastedCaCertificate(pasted))
          : [{
            kind: 'run' as const,
            run: async (rt: InteractionRuntime) => { rt.output(importRouterCertificate(enrollment, trustpoint, rt.values.get('pasted_certificate') ?? '')); },
          }]),
      ],
    };
  }

  private caAcceptanceSteps(
    enrollment: TrustpointEnrollmentHost, trustpoint: PkiTrustpoint, obtain: (pasted: string) => Promise<OfferedCaCertificate>,
  ): InteractionStep[] {
    let offered: X509Certificate | null = null;
    return [
      {
        kind: 'run',
        run: async (rt) => {
          const offer = await obtain(rt.values.get('pasted_certificate') ?? '');
          if ('refusal' in offer) { rt.output(offer.refusal); rt.values.set('ca_verdict', 'mismatch'); return; }
          const { text, verdict } = describeCaCertificate(trustpoint, offer.certificate);
          rt.output(text);
          rt.values.set('ca_verdict', verdict);
          if (verdict !== 'mismatch') offered = offer.certificate;
        },
      },
      { kind: 'branch', to: (values) => ({ matched: 'accepted', mismatch: 'finished' })[values.get('ca_verdict') ?? ''] ?? null },
      {
        kind: 'confirmation', prompt: '% Do you accept this certificate? [yes/no]: ', storeAs: 'ca_accepted', defaultAnswer: 'yes',
        validate: (answer) => (/^\s*(?:y|yes|n|no)\s*$/i.test(answer) ? { valid: true } : { valid: false, errorMessage: "% Please answer 'yes' or 'no'." }),
      },
      { kind: 'label', name: 'accepted' },
      {
        kind: 'run',
        run: async (rt) => {
          const declined = /^\s*n/i.test(rt.values.get('ca_accepted') ?? '');
          if (offered !== null && !declined) rt.output(acceptCaCertificate(enrollment, trustpoint, offered));
        },
      },
      { kind: 'label', name: 'finished' },
    ];
  }

  protected override pemImportPlan(
    trustpoint: string, phrase: string | null, exportable: boolean, device: CiscoRouter | undefined,
  ): CommandInteractionPlan | null {
    if (!device) return null;
    if (!getSecurityConfig(device).pkiTrustpoints.has(trustpoint)) return { steps: [{ kind: 'output', lines: [`% Trustpoint ${trustpoint} not configured`] }] };
    const problem = phrase === null ? null : passphraseProblem(phrase);
    if (problem) return { steps: [{ kind: 'output', lines: [problem] }] };
    return {
      steps: [
        { kind: 'output', lines: ['% Enter PEM-formatted CA certificate, encrypted private key and router certificate.', '% End with a blank line or the word "quit" on a line by itself.'] },
        {
          kind: 'collect', prompt: '', storeAs: 'pem_text',
          accept: (line, accumulated) => {
            const done = line.trim() === 'quit' || (line.trim() === '' && pemIsComplete(accumulated));
            return done ? { done: true, body: accumulated.join('\n') } : { done: false };
          },
        },
        {
          kind: 'run',
          run: async (rt) => {
            rt.output(this.importPemText(device, trustpoint, rt.values.get('pem_text') ?? '', phrase, exportable));
          },
        },
      ],
    };
  }

  importBundleText(device: CiscoRouter, text: string, clean: boolean): string {
    const parsed = parseBundle(text);
    if ('error' in parsed) return parsed.error;
    mergeIntoTrustpool(getSecurityConfig(device).trustpool, parsed.certificates, clean);
    installTrustpointIdentities(device);
    return '% PKI Trustpool import succeeded.';
  }

  private trustpointsNamed(device: CiscoRouter, name: string | null): PkiTrustpoint[] | string {
    const all = getSecurityConfig(device).pkiTrustpoints;
    if (name === null) return [...all.values()];
    const one = all.get(name);
    return one ? [one] : `% Trustpoint ${name} not configured`;
  }

  importPemText(device: CiscoRouter, name: string, text: string, phrase: string | null, exportable: boolean): string {
    return this.installImported(device, name, parseTrustpointPem(text, phrase), exportable, '% PEM files import succeeded.');
  }

  private installImported(device: CiscoRouter, name: string, imported: PemImport, exportable: boolean, success: string): string {
    const trustpoint = getSecurityConfig(device).pkiTrustpoints.get(name);
    if (!trustpoint) return `% Trustpoint ${name} not configured`;
    if (imported.error) return imported.error;
    installTrustpointPem(trustpoint, imported, exportable);
    if (trustpoint.caCert && trustpoint.localCert && trustpoint.localKey) {
      this.enrollmentHostFor(device).install(trustpoint);
      return success;
    }
    return '% CA certificate imported.';
  }

  private async writeUrl(url: string, text: string): Promise<string> {
    const stored = await this.storeUrl(url, text);
    return 'error' in stored ? stored.error : stored.report ?? '% PEM files export succeeded.';
  }

  private async storeUrl(url: string, text: string): Promise<StoredFile> {
    if (/^tftp:/i.test(url)) {
      const target = parseTftpUrl(url);
      const endpoint = (this.d() as unknown as { getUdpEndpoint?: () => TftpEndpoint }).getUdpEndpoint?.() ?? null;
      if (!target) return { error: TFTP_NO_HOST };
      if (!endpoint) return { error: this.copieReseauIndisponible(url) };
      const sent = await tftpSend(endpoint, target, text);
      return 'error' in sent ? sent : { report: tftpReport(target, sent.bytes) };
    }
    if (/^[a-z]+:\/\//i.test(url) && !/^(flash|nvram|bootflash):/i.test(url)) return { error: this.copieReseauIndisponible(url) };
    if (this.fs().freeBytes() < fileTextByteLength(text)) return { error: `%Error writing ${url} (No space left on device)` };
    this.fs().write(url, text);
    return {};
  }

  private onDevice<T>(device: CiscoRouter, act: () => T): T {
    const before = this.deviceRef;
    this.deviceRef = device;
    try { return act(); } finally { this.deviceRef = before; }
  }

  private keyTransferHost(device: CiscoRouter): KeyTransferHost {
    return {
      hostname: () => device.getHostname(),
      security: () => getSecurityConfig(device),
      now: () => simulationNowMs(),
      write: (url, text) => this.onDevice(device, () => this.storeUrl(url, text)),
      read: (url) => this.onDevice(device, () => this.readUrl(url)),
    };
  }

  private keyTransferCommands(): KeyTransferCommands {
    const host = this.keyTransferHost(this.d() as CiscoRouter);
    const unattended = (plan: CommandInteractionPlan): string => {
      this._pendingAsync = runInteractionPlanHeadless(plan, {}, async () => '');
      return '';
    };
    return {
      exportText: (algorithm, label, cipher, phrase) => exportKeyPairText(algorithm, host, label, cipher, phrase),
      exportFiles: (algorithm, label, cipher, phrase, url) => unattended(exportKeyPairPlan(algorithm, host, label, cipher, phrase, url)),
      importFiles: (algorithm, usage, label, exportable, phrase, url) => unattended(importKeyPairPlan(importedFamilies(algorithm, usage), host, { label, exportable, phrase }, url)),
    };
  }

  protected override cryptoDialoguePlan(line: string, device: CiscoRouter | undefined): CommandInteractionPlan | null {
    if (!device) return null;
    const enrolled = /^crypto\s+(?:pki|ca)\s+enroll\s+(\S+)$/i.exec(line);
    if (enrolled) return enrollmentPlan(this.enrollmentHostFor(device), enrolled[1]);
    const host = this.keyTransferHost(device);
    const saved = /^crypto\s+key\s+export\s+(ec|rsa)\s+(\S+)\s+pem\s+url\s+(\S+)\s+(3des|des)\s+(\S.*)$/i.exec(line);
    if (saved) return exportKeyPairPlan(algorithmNamed(saved[1]), host, saved[2], saved[4].toLowerCase() as PemCipher, saved[5].trim(), saved[3]);
    const elliptic = /^crypto\s+key\s+import\s+ec\s+(\S+)(\s+exportable)?\s+(?:(terminal)|url\s+(\S+))\s+(\S.*)$/i.exec(line);
    if (elliptic) return this.keyImportPlan(importedFamilies('ec'), host, { label: elliptic[1], exportable: elliptic[2] !== undefined, phrase: elliptic[5].trim() }, elliptic[4]);
    const rsa = /^crypto\s+key\s+import\s+rsa\s+(\S+)\s+pem(?:\s+(general-purpose|usage-keys|signature|encryption))?\s+(?:terminal|url\s+(\S+))(\s+exportable)?\s+(\S.*)$/i.exec(line);
    return rsa && this.keyImportPlan(importedFamilies('rsa', rsa[2]?.toLowerCase()), host, { label: rsa[1], exportable: rsa[4] !== undefined, phrase: rsa[5].trim() }, rsa[3]);
  }

  private keyImportPlan(families: readonly KeyFamily[], host: KeyTransferHost, wanted: KeyPairImport, url: string | undefined): CommandInteractionPlan {
    return url === undefined ? importKeyPairPastePlan(families, host, wanted) : importKeyPairPlan(families, host, wanted, url);
  }

  private async readUrl(url: string): Promise<{ text: string } | { error: string }> {
    if (/^tftp:/i.test(url)) {
      const target = parseTftpUrl(url);
      const endpoint = (this.d() as unknown as { getUdpEndpoint?: () => TftpEndpoint }).getUdpEndpoint?.() ?? null;
      if (!target) return { error: TFTP_NO_HOST };
      if (!endpoint) return { error: this.copieReseauIndisponible(url) };
      const got = await tftpGet(endpoint, target);
      return 'erreur' in got ? { error: got.erreur } : { text: got.texte };
    }
    if (/^http:/i.test(url)) {
      const endpoint = parseDocumentUrl(url);
      if (!endpoint) return { error: `%Error opening ${url} (invalid URL)` };
      const device = this.d() as CiscoRouter;
      const client = new PkiEnrollmentClient({ tcp: () => device.getTcpStack(), resolve: (name) => device.resolveHostname(name) });
      const reply = await client.getDocument(endpoint);
      return reply.ok ? { text: reply.body } : { error: `%Error opening ${url} (${reply.error ?? 'no answer'})` };
    }
    if (/^[a-z]+:\/\//i.test(url) && !/^(flash|nvram|bootflash):/i.test(url)) return { error: this.copieReseauIndisponible(url) };
    const text = this.fs().read(url);
    return text === null ? { error: `%Error opening ${url} (No such file or directory)` } : { text };
  }

  getPkiTrustpoint(): string | null { return this.selectedPkiTrustpoint; }
  setPkiTrustpoint(n: string | null): void { this.selectedPkiTrustpoint = n; }
  getApplet(): string | null { return this.selectedApplet; }
  setApplet(n: string | null): void { this.selectedApplet = n; }
  getFlowExporter(): string | null { return this.selectedFlowExporter; }
  setFlowExporter(n: string | null): void { this.selectedFlowExporter = n; }
  getFlowRecord(): string | null { return this.selectedFlowRecord; }
  setFlowRecord(n: string | null): void { this.selectedFlowRecord = n; }
  getFlowMonitor(): string | null { return this.selectedFlowMonitor; }
  setFlowMonitor(n: string | null): void { this.selectedFlowMonitor = n; }

  constructor() {
    super();
    this.initializeCommands();
    // `registerShowCommands` est appelé pour plusieurs tries ; le debug
    // est privilégié seulement, donc enregistré ici une seule fois.
    // Les suites d'un noeud glouton sont DECLAREES, plus derivees du
    // texte source de son gestionnaire. Les arbres sont releves sur
    // l'objet lui-meme : les nommer a la main en aurait oublie, et un
    // arbre oublie est un mode entier prive de ses suites.
    appliquerContinuations(this.tousLesArbres(), SOCLE, ROUTEUR_SEUL);
    // Après TOUS les enregistrements : `describeArgs` attache les
    // spécifications à des nœuds existants, il n'en crée pas.
    describeCiscoArguments({
      config: this.configTrie,
      configIf: this.configIfTrie,
      configLine: this.configLineTrie,
      configDhcp: this.configDhcpTrie,
      configRouter: this.configRouterTrie,
      configRouterOspf: this.configRouterOspfTrie,
      configStdNacl: this.configStdNaclTrie,
      configExtNacl: this.configExtNaclTrie,
      privileged: this.privilegedTrie,
      configRouteMap: this.configRouteMapTrie,
      configTrack: this.configTrackTrie,
      configRouterOnly: this.configTrie,
    });
  }

  // ─── IRouterShell ────────────────────────────────────────────────

  getOSType(): string { return 'cisco-ios'; }

  private ipSlaOwner: Router | null = null;

  execute(router: Router, rawInput: string): string | Promise<string> {
    this.ipSlaOwner = router;
    setInvalidInputPromptWidth(this.buildDevicePrompt(router).length);
    router.setRouteTrackResolver((trackId) =>
      router.getTrackService().isUp(parseInt(trackId, 10)));
    this.attachDebugSource((router as unknown as { getDebugService?: () => { subscribe(l: (line: string) => void): () => void } }).getDebugService?.());
    if (rawInput.trim() === '' && !this.isCollectingBanner()) return this.drainDebugConsole();
    if (!this.isSpreadOverRange(rawInput)) return this.executeOnDevice(router, rawInput);
    const outputs = this.spreadOverRange(router, rawInput);
    return outputs.every((output): output is string => typeof output === 'string')
      ? distinctOutput(outputs)
      : Promise.all(outputs).then(distinctOutput);
  }

  getPrompt(router: Router): string {
    return this.buildDevicePrompt(router);
  }

  // ─── CiscoShellContext Implementation ────────────────────────────

  r(): Router { return this.d(); }

  setMode(mode: CiscoShellMode): void { this.mode = mode; }

  override getMode(): CiscoShellMode { return this.mode as CiscoShellMode; }

  getSelectedInterface(): string | null { return this.selectedInterface; }
  setSelectedInterface(iface: string | null): void {
    this.selectedInterface = iface;
    this.selectedInterfaceRange = iface === null ? [] : [iface];
    this.interfaceRangeMode = false;
  }
  getSelectedInterfaceRange(): string[] { return [...this.selectedInterfaceRange]; }

  protected override rangeSegmentMembers(segment: SegmentPlage): string[] | string {
    const range = parseSubinterfaceRange(segment);
    if (!range) return super.rangeSegmentMembers(segment);
    const members: string[] = [];
    for (let index = range.first; index <= range.last; index++) {
      const name = openSubinterface(this, `${range.parent}.${index}`);
      if (!name) return '% Invalid interface range.';
      members.push(name);
    }
    return members;
  }

  getSelectedDHCPPool(): string | null { return this.selectedDHCPPool; }
  setSelectedDHCPPool(pool: string | null): void { this.selectedDHCPPool = pool; }
  protected override selectDhcpPool(nom: string | null): void {
    this.setSelectedDHCPPool(nom);
  }
  setSelectedVRF(name: string | null): void { this.selectedVRF = name; }
  setSelectedVLAN(id: number | null): void { this.selectedVLAN = id; }

  resolveInterfaceName(input: string): string | null {
    return resolveInterfaceName(this.r(), input);
  }

  objectGroupStore(): ObjectGroupStore { return this.r()._getACLEngineInternal(); }

  timeRangesUsedByAcls(): readonly string[] {
    const names = new Set<string>();
    for (const acl of this.r()._getAccessListsInternal()) {
      for (const entry of acl.entries) {
        if (entry.timeRange) names.add(entry.timeRange);
      }
    }
    return [...names];
  }

  getSelectedACL(): string | null { return this.selectedACL; }
  setSelectedACL(name: string | null): void { this.selectedACL = name; }
  getSelectedACLType(): 'standard' | 'extended' | null { return this.selectedACLType; }
  setSelectedACLType(type: 'standard' | 'extended' | null): void { this.selectedACLType = type; }

  // IPSec context getters/setters
  getSelectedISAKMPPriority(): number | null { return this.selectedISAKMPPriority; }
  setSelectedISAKMPPriority(p: number | null): void { this.selectedISAKMPPriority = p; }
  getSelectedISAKMPProfile(): string | null { return this.selectedISAKMPProfile; }
  setSelectedISAKMPProfile(p: string | null): void { this.selectedISAKMPProfile = p; }
  getSelectedISAKMPKeyring(): string | null { return this.selectedISAKMPKeyring; }
  setSelectedISAKMPKeyring(k: string | null): void { this.selectedISAKMPKeyring = k; }
  getSelectedTransformSet(): string | null { return this.selectedTransformSet; }
  setSelectedTransformSet(ts: string | null): void { this.selectedTransformSet = ts; }
  getSelectedCryptoMap(): string | null { return this.selectedCryptoMap; }
  setSelectedCryptoMap(m: string | null): void { this.selectedCryptoMap = m; }
  getSelectedCryptoMapSeq(): number | null { return this.selectedCryptoMapSeq; }
  setSelectedCryptoMapSeq(seq: number | null): void { this.selectedCryptoMapSeq = seq; }
  getSelectedCryptoMapIsDynamic(): boolean { return this.selectedCryptoMapIsDynamic; }
  setSelectedCryptoMapIsDynamic(d: boolean): void { this.selectedCryptoMapIsDynamic = d; }
  getSelectedIPSecProfile(): string | null { return this.selectedIPSecProfile; }
  setSelectedIPSecProfile(p: string | null): void { this.selectedIPSecProfile = p; }
  getSelectedIKEv2Proposal(): string | null { return this.selectedIKEv2Proposal; }
  setSelectedIKEv2Proposal(p: string | null): void { this.selectedIKEv2Proposal = p; }
  getSelectedIKEv2Policy(): string | null { return this.selectedIKEv2Policy; }
  setSelectedIKEv2Policy(n: string | null): void { this.selectedIKEv2Policy = n; }
  getSelectedIKEv2Keyring(): string | null { return this.selectedIKEv2Keyring; }
  setSelectedIKEv2Keyring(k: string | null): void { this.selectedIKEv2Keyring = k; }
  getSelectedIKEv2KeyringPeer(): string | null { return this.selectedIKEv2KeyringPeer; }
  setSelectedIKEv2KeyringPeer(p: string | null): void { this.selectedIKEv2KeyringPeer = p; }
  getSelectedIKEv2Profile(): string | null { return this.selectedIKEv2Profile; }
  setSelectedIKEv2Profile(p: string | null): void { this.selectedIKEv2Profile = p; }
  getSelectedGdoiGroup(): string | null { return this.selectedGdoiGroup; }
  setSelectedGdoiGroup(g: string | null): void { this.selectedGdoiGroup = g; }

  // ─── Per-vty state snapshot / swap (§5.1 of terminal_gap.md) ─────

  /**
   * Capture every mode-related field into a snapshot. The shell is
   * single-instance per device — to give each terminal its own vty we
   * snapshot, swap in the per-session state, run synchronously, then
   * restore. Concurrent calls are serialised at the device layer (cf.
   * Router.executeCommandInVty) so the swap window is never observed
   * across terminals.
   *
   * Async commands (ping, traceroute) capture the field values BEFORE
   * the await: by the time the Promise resolves the swap-out has
   * already happened, but the closures hold the right state via
   * `_pendingAsync`. The shell ensures it.
   */
  snapshotVtyState(): import('./vty/CliShellSession').VtySnapshot {
    return {
      mode: this.mode,
      selectedInterface: this.selectedInterface,
      selectedInterfaceRange: [...this.selectedInterfaceRange],
      interfaceRangeMode: this.interfaceRangeMode,
      selectedVlan: null,
      selectedArpAcl: null,
      selectedAccessMap: null,
      selectedMqcName: null,
      selectedPortGroup: null,
      selectedRoutingProto: this.selectedRoutingProto,
      selectedTrack: this.selectedTrack,
      selectedIpSla: this.selectedIpSla,
      selectedRouteMap: this.selectedRouteMap,
      selectedDHCPPool: this.selectedDHCPPool,
      selectedACL: this.selectedACL,
      selectedACLType: this.selectedACLType,
      selectedISAKMPPriority: this.selectedISAKMPPriority,
      selectedTransformSet: this.selectedTransformSet,
      selectedCryptoMap: this.selectedCryptoMap,
      selectedCryptoMapSeq: this.selectedCryptoMapSeq,
      selectedCryptoMapIsDynamic: this.selectedCryptoMapIsDynamic,
      selectedIPSecProfile: this.selectedIPSecProfile,
      selectedIKEv2Proposal: this.selectedIKEv2Proposal,
      selectedIKEv2Policy: this.selectedIKEv2Policy,
      selectedIKEv2Keyring: this.selectedIKEv2Keyring,
      selectedIKEv2KeyringPeer: this.selectedIKEv2KeyringPeer,
      selectedIKEv2Profile: this.selectedIKEv2Profile,
      terminalLength: this.terminalLength,
      terminalWidth: this.terminalWidth,
      terminalMonitor: this.terminalMonitor,
      terminalMonitorExplicit: this.terminalMonitorExplicit,
      // Cisco IOS has no separate "terminal debugging" toggle — `terminal
      // monitor` alone gates whether debug/log output reaches this vty
      // (unlike Huawei VRP, which distinguishes the two). Mirror it here
      // purely to satisfy the shared VtySnapshot shape.
      terminalDebugging: this.terminalMonitor,
      privilegeLevel: this.currentPrivilegeLevel,
      activeParserView: this.activeParserView,
      sessionUser: this.utilisateurDeSession(),
      historySize: this.terminalHistorySize,
      cmdHistory: [...this.cmdHistory],
    };
  }

  /** Apply a session's snapshot onto this shell instance. */
  applyVtyState(s: import('./vty/CliShellSession').VtySnapshot): void {
    this.mode = s.mode as CiscoShellMode;
    this.currentPrivilegeLevel = s.privilegeLevel;
    this.activeParserView = s.activeParserView ?? null;
    this.adopterUtilisateurDeSession(s.sessionUser ?? null);
    this.selectedInterface = s.selectedInterface;
    this.selectedInterfaceRange = [...s.selectedInterfaceRange];
    this.interfaceRangeMode = s.interfaceRangeMode ?? false;
    this.selectedRoutingProto = s.selectedRoutingProto as typeof this.selectedRoutingProto;
    this.selectedTrack = s.selectedTrack;
    this.selectedIpSla = s.selectedIpSla;
    this.selectedRouteMap = s.selectedRouteMap as typeof this.selectedRouteMap;
    this.selectedDHCPPool = s.selectedDHCPPool;
    this.selectedACL = s.selectedACL;
    this.selectedACLType = s.selectedACLType;
    this.selectedISAKMPPriority = s.selectedISAKMPPriority;
    this.selectedTransformSet = s.selectedTransformSet;
    this.selectedCryptoMap = s.selectedCryptoMap;
    this.selectedCryptoMapSeq = s.selectedCryptoMapSeq;
    this.selectedCryptoMapIsDynamic = s.selectedCryptoMapIsDynamic;
    this.selectedIPSecProfile = s.selectedIPSecProfile;
    this.selectedIKEv2Proposal = s.selectedIKEv2Proposal;
    this.selectedIKEv2Policy = s.selectedIKEv2Policy;
    this.selectedIKEv2Keyring = s.selectedIKEv2Keyring;
    this.selectedIKEv2KeyringPeer = s.selectedIKEv2KeyringPeer;
    this.selectedIKEv2Profile = s.selectedIKEv2Profile;
    this.terminalLength = s.terminalLength;
    this.terminalWidth = s.terminalWidth;
    this.terminalMonitor = s.terminalMonitor;
    this.terminalMonitorExplicit = s.terminalMonitorExplicit ?? false;
    this.terminalHistorySize = s.historySize;
    this.terminalHistoryEnabled = s.historySize > 0;
    this.cmdHistory = [...s.cmdHistory];
  }

  // ─── Abstract Method Implementations ─────────────────────────────

  protected getPromptMap(): PromptMap { return CISCO_IOS_PROMPTS; }

  protected override getChassisProfile(): import('./cisco/CiscoCommonShow').CiscoChassisProfile {
    return 'router-isr2911';
  }

  private startupAliases: ReturnType<typeof this.aliases.snapshot> | null = null;

  /** `show running-config` text — source for `write memory`/NVRAM (Router.getRunningConfig). */
  getRunningConfigText(router: Router): string {
    return Show.showRunningConfig(router);
  }

  /** Re-apply saved config text onto live router state (`copy start run`, `reload`). */
  applyConfigText(router: Router, text: string): void {
    let curIface: string | null = null;
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line || line === '!' ||
          line.startsWith('Building config') || line.startsWith('Current configuration')) continue;
      let g: RegExpMatchArray | null;
      if (!/^\s/.test(raw)) {
        curIface = null;
        if ((g = line.match(/^hostname\s+(\S+)/))) {
          router._setHostnameInternal(g[1]);
        } else if ((g = line.match(/^interface\s+(\S+)/))) {
          curIface = g[1];
        } else if ((g = line.match(/^ip route\s+(\S+)\s+(\S+)\s+(\S+)/))) {
          try {
            const mask = new SubnetMask(g[2]);
            const nextHop = new IPAddress(g[3]);
            if (g[1] === '0.0.0.0' && g[2] === '0.0.0.0') router.setDefaultRoute(nextHop);
            else router.addStaticRoute(new IPAddress(g[1]), mask, nextHop);
          } catch { /* malformed saved line — skip like real IOS would reject it */ }
        }
        continue;
      }
      if (!curIface) continue;
      if ((g = line.match(/^description\s+(.+)/))) {
        router.setInterfaceDescription(curIface, g[1]);
      } else if ((g = line.match(/^ip address\s+(\S+)\s+(\S+)(\s+secondary)?/))) {
        try {
          router.configureInterface(curIface, new IPAddress(g[1]), new SubnetMask(g[2]), !!g[3]);
        } catch { /* malformed saved line — skip */ }
      } else if (line === 'shutdown') {
        router.getPort(curIface)?.setAdminShutdown(true);
      } else if (line === 'no shutdown') {
        router.getPort(curIface)?.setAdminShutdown(false);
      }
    }
  }

  protected onSave(): string {
    this.d().writeMemory();
    (this.d() as unknown as { _noteNvramWrite?: (u: string) => void })
      ._noteNvramWrite?.(this.configSessionLabel);
    this.startupAliases = this.aliases.snapshot();
    this.archiveAfterSave();
    return `${masterKeyNotice(this.d())}Building configuration...\n[OK]`;
  }

  protected override onErase(): void {
    super.onErase();
    this.startupAliases = null;
  }

  /**
   * Le démarrage relit `nvram:` — sauf quand le registre le lui interdit.
   * `ignoreStartupConfig()` était écrite, documentée, et appelée par
   * personne : `config-register 0x2142` puis `reload` rechargeait la
   * configuration sauvegardée comme si le bit n'existait pas, donc la
   * moitié du chapitre « mot de passe oublié » ne pouvait pas se faire.
   * La sauvegarde est INTACTE dans `nvram:` — c'est le point de la
   * manœuvre : elle est là, elle n'est simplement pas chargée, et c'est
   * pourquoi on la relit ensuite par `copy startup-config running-config`.
   */
  protected override loadStartupConfigAtBoot(device: Router): boolean {
    device._resetConfigurableStateForReload();
    if (this.bootIgnoresStartupConfig(device)) return false;
    if (this.startupAliases) this.aliases.restore(this.startupAliases);
    return device._restoreStartupConfig();
  }

  // `cmdExit` n'est PAS redefinie ici : la copie qui s'y trouvait ne
  // differait de celle de la base que par une conversion de type, et
  // c'est elle qui a fait diverger les deux plateformes le jour ou la
  // base a appris qu'`exit` depuis le mode privilegie ferme la session.
  // Le switch fermait, le routeur ne faisait rien.

  protected override sessionParamRanges(device?: Router): SessionParamRanges | null {
    return this.composerPlages(
      hsrpGroupRange(this, () => (device ?? this.d()).getFhrpRepository()),
      super.sessionParamRanges(device),
    );
  }

  protected getActiveTrie(): CommandTrie {
    switch (this.mode) {
      case 'user': return this.userTrie;
      case 'privileged': return this.privilegedTrie;
      case 'config': return this.configTrie;
      case 'config-if': return this.configIfTrie;
      case 'config-subif': return this.configIfTrie;
      case 'config-line': return this.configLineTrie;
      case 'config-view': return this.configViewTrie;
      case 'config-dhcp': return this.configDhcpTrie;
      case 'config-dhcp-pool-class': return this.configDhcpPoolClassTrie;
      case 'config-track': return this.configTrackTrie;
      case 'config-vrf': return this.configVrfTrie;
      case 'config-ipsla': return this.configIpSlaTrie;
      case 'config-ipsla-http-raw': return this.configIpSlaHttpRawTrie;
      case 'config-ipsla-echo':
      case 'config-ipsla-icmpjitter':
      case 'config-ipsla-jitter':
      case 'config-ipsla-udp':
      case 'config-ipsla-tcp':
      case 'config-ipsla-http':
      case 'config-ipsla-dns':
      case 'config-ipsla-pathecho':
        return this.configIpSlaTypeTries[this.mode];
      case 'config-route-map': return this.configRouteMapTrie;
      case 'config-router': return this.configRouterTrie;
      case 'config-router-af': return this.configRouterTrie;
      case 'config-router-ospf': return this.configRouterOspfTrie;
      case 'config-router-ospfv3': return this.configRouterOspfv3Trie;
      case 'config-std-nacl': return this.configStdNaclTrie;
      case 'config-ext-nacl': return this.configExtNaclTrie;
      case 'config-ipv6-nacl': return this.configIpv6NaclTrie;
      case 'config-isakmp': return this.configIsakmpTrie;
      case 'config-isakmp-profile': return this.configIsakmpProfileTrie;
      case 'config-keyring': return this.configKeyringTrie;
      case 'config-tfset': return this.configTfsetTrie;
      case 'config-crypto-map': return this.configCryptoMapTrie;
      case 'config-ipsec-profile': return this.configIpsecProfileTrie;
      case 'config-ikev2-proposal': return this.configIkev2ProposalTrie;
      case 'config-ikev2-policy': return this.configIkev2PolicyTrie;
      case 'config-ikev2-keyring': return this.configIkev2KeyringTrie;
      case 'config-ikev2-keyring-peer': return this.configIkev2KeyringPeerTrie;
      case 'config-ikev2-profile': return this.configIkev2ProfileTrie;
      case 'config-gdoi-group': return this.configGdoiGroupTrie;
      case 'config-time-range': return this.configTimeRangeTrie;
      case 'config-cmap': return this.configCmapTrie;
      case 'config-pmap': return this.configPmapTrie;
      case 'config-pmap-c': return this.configPmapClassTrie;
      case 'config-cp': return this.configCpTrie;
      case 'config-zone': return this.configZoneTrie;
      case 'config-zone-pair': return this.configZonePairTrie;
      case 'config-radius-server': return this.configRadiusServerTrie;
      case 'config-tacacs-server': return this.configTacacsServerTrie;
      case 'config-aaa-group': return this.configAaaGroupTrie;
      case 'config-ca-trustpoint': return this.configCaTrustpointTrie;
      case 'config-ca-server': return this.configCaServerTrie;
      case 'config-pw': return this.configPwTrie;
      case 'config-vfi': return this.configVfiTrie;
      case 'config-ca-trustpool': return this.configCaTrustpoolTrie;
      case 'config-isakmp-group': return this.configIsakmpGroupTrie;
      case 'config-crypto-ezvpn': return this.configCryptoEzvpnTrie;
      case 'config-browser-proxy': return this.configBrowserProxyTrie;
      case 'config-ca-certificate-map': return this.configCertificateMapTrie;
      case 'config-crypto-identity': return this.configCryptoIdentityTrie;
      case 'config-applet': return this.configAppletTrie;
      case 'config-flow-exporter': return this.configFlowExporterTrie;
      case 'config-flow-record': return this.configFlowRecordTrie;
      case 'config-flow-monitor': return this.configFlowMonitorTrie;
      case 'config-archive': return this.configArchiveTrie;
      case 'config-archive-log': return this.configArchiveLogTrie;
      case 'config-dhcp-class': return this.configDhcpClassTrie;
      case 'config-ipv6-dhcp': return this.configIpv6DhcpTrie;
      case 'config-keychain': return this.configKeychainTrie;
      case 'config-keychain-key': return this.configKeychainKeyTrie;
      default: return this.userTrie;
    }
  }

  /**
   * Une entrée `ip sla <n>` quittée SANS type d'opération n'existe pas
   * sur IOS : la configuration est abandonnée. La garder produisait une
   * opération « not configured » qui survivait dans `show ip sla
   * summary`, `configuration` et la running-config — et qui, au passage,
   * cassait l'alignement du tableau du résumé.
   */
  private discardUnconfiguredIpSla(): void {
    // `exit` est traité AVANT que `executeOnDevice` ne pose la référence
    // d'équipement, d'où cette référence posée par `execute` : `d()`
    // lèverait ici.
    const router = this.ipSlaOwner;
    if (this.selectedIpSla === null || !router) return;
    const engine = router.getIpSlaEngine();
    const runtime = engine.getOperation(this.selectedIpSla);
    if (runtime && runtime.config.type === 'unknown') engine.removeOperation(this.selectedIpSla);
  }

  protected clearFields(fields: string[]): void {
    for (const f of fields) {
      if (f === 'selectedInterface') this.selectedInterface = null;
      if (f === 'selectedInterfaceRange') { this.selectedInterfaceRange = []; this.interfaceRangeMode = false; }
      if (f === 'selectedParserView') this.selectedParserView = null;
      if (f === 'selectedDHCPPool') this.selectedDHCPPool = null;
      if (f === 'selectedTrack') this.selectedTrack = null;
      if (f === 'selectedIpSla') { this.discardUnconfiguredIpSla(); this.selectedIpSla = null; }
      if (f === 'selectedRouteMap') this.selectedRouteMap = null;
      if (f === 'selectedRoutingProto') this.selectedRoutingProto = null;
      if (f === 'selectedACL') { this.selectedACL = null; this.selectedACLType = null; }
      if (f === 'selectedACLType') this.selectedACLType = null;
      if (f === 'selectedISAKMPPriority') this.selectedISAKMPPriority = null;
      if (f === 'selectedISAKMPProfile') this.selectedISAKMPProfile = null;
      if (f === 'selectedISAKMPKeyring') this.selectedISAKMPKeyring = null;
      if (f === 'selectedTransformSet') this.selectedTransformSet = null;
      if (f === 'selectedCryptoMap') { this.selectedCryptoMap = null; this.selectedCryptoMapSeq = null; this.selectedCryptoMapIsDynamic = false; }
      if (f === 'selectedCryptoMapSeq') this.selectedCryptoMapSeq = null;
      if (f === 'selectedIPSecProfile') this.selectedIPSecProfile = null;
      if (f === 'selectedIKEv2Proposal') this.selectedIKEv2Proposal = null;
      if (f === 'selectedIKEv2Policy') this.selectedIKEv2Policy = null;
      if (f === 'selectedIKEv2Keyring') this.selectedIKEv2Keyring = null;
      if (f === 'selectedIKEv2KeyringPeer') this.selectedIKEv2KeyringPeer = null;
      if (f === 'selectedIKEv2Profile') this.selectedIKEv2Profile = null;
      if (f === 'selectedGdoiGroup') this.selectedGdoiGroup = null;
      if (f === 'selectedTimeRange') this.selectedTimeRange = null;
      if (f === 'selectedKeyChain') this.selectedKeyChain = null;
      if (f === 'selectedKeyChainKey') this.selectedKeyChainKey = null;
      if (f === 'selectedClassMap') this.selectedClassMap = null;
      if (f === 'selectedPolicyMap') this.selectedPolicyMap = null;
      if (f === 'selectedPolicyClass') this.selectedPolicyClass = null;
      if (f === 'selectedZone') this.selectedZone = null;
      if (f === 'selectedZonePair') this.selectedZonePair = null;
      if (f === 'selectedRadiusServer') this.selectedRadiusServer = null;
      if (f === 'selectedTacacsServer') this.selectedTacacsServer = null;
      if (f === 'selectedAaaGroup') this.selectedAaaGroup = null;
      if (f === 'selectedPkiTrustpoint') this.selectedPkiTrustpoint = null;
      if (f === 'selectedPkiServer') this.selectedPkiServer = null;
      if (f === 'selectedPwClass') this.selectedPwClass = null;
      if (f === 'selectedVfi') this.selectedVfi = null;
      if (f === 'selectedIsakmpGroup') this.selectedIsakmpGroup = null;
      if (f === 'selectedEzvpnTunnel') this.selectedEzvpnTunnel = null;
      if (f === 'selectedBrowserProxy') this.selectedBrowserProxy = null;
      if (f === 'selectedCertificateMap') this.selectedCertificateMap = null;
      if (f === 'selectedCryptoIdentity') this.selectedCryptoIdentity = null;
      if (f === 'selectedApplet') this.selectedApplet = null;
      if (f === 'selectedFlowExporter') this.selectedFlowExporter = null;
      if (f === 'selectedFlowRecord') this.selectedFlowRecord = null;
      if (f === 'selectedFlowMonitor') this.selectedFlowMonitor = null;
    }
  }

  // ─── Router-Specific Command Registration ─────────────────────────

  protected registerDeviceCommands(): void {
    // ── User mode ──
    this.registerShowCommands(this.userTrie);

    // ── Privileged mode ──
    this.registerShowCommands(this.privilegedTrie);
    buildIPSecPrivilegedCommands(this.privilegedTrie, this);

    // ── Config mode ──
    buildConfigCommands(this.configTrie, this);
    buildConfigIfCommands(this.configIfTrie, this);
    if (this.hasVxlanHardware()) {
      buildVxlanInterfaceCommands(this.configIfTrie, {
        selectedInterface: () => this.getSelectedInterface(),
        resolveInterfaceName: (s) => this.resolveInterfaceName(s),
        r: () => this.d(),
      });
    }
    buildIpSlaConfigCommands(this.configTrie, this.configIpSlaTrie,
      this.configIpSlaHttpRawTrie, this);
    registerIpSlaTypeSubModes(this.configIpSlaTypeTries, this.configIpSlaHttpRawTrie, this);
    buildRoutingProtoConfig(this.configTrie, this.configRouterTrie, this, this.routingCfg);
    this.configRouterTrie.setCompletionFilter((path, keyword) =>
      routerKeywordBelongsTo(path.length > 0 ? path[0] : keyword,
        this.selectedRoutingProto?.proto ?? 'rip'));
    buildNamedStdACLCommands(this.configStdNaclTrie, this.namedAclEditContext());
    buildNamedExtACLCommands(this.configExtNaclTrie, this.namedAclEditContext());
    buildIPv6ACLGlobalCommands(this.configTrie, this);
    // OSPF
    registerOSPFConfigCommands(this.configTrie, this);
    registerOSPFInterfaceCommands(this.configIfTrie, this);
    buildConfigRouterOSPFCommands(this.configRouterOspfTrie, this);
    buildConfigRouterOSPFv3Commands(this.configRouterOspfv3Trie, this);

    this.registerVrfSubmodeOn(this.configVrfTrie);
    // IPSec
    buildIPSecGlobalCommands(this.configTrie, this);
    buildIPSecIfCommands(this.configIfTrie, this);
    buildISAKMPPolicyCommands(this.configIsakmpTrie, this);
    buildISAKMPProfileCommands(this.configIsakmpProfileTrie, this);
    buildTransformSetCommands(this.configTfsetTrie, this);
    buildCryptoMapEntryCommands(this.configCryptoMapTrie, this);
    buildIPSecProfileCommands(this.configIpsecProfileTrie, this);
    buildIKEv2GlobalCommands(this.configTrie, this);
    buildIKEv2ProposalCommands(this.configIkev2ProposalTrie, this);
    buildIKEv2PolicyCommands(this.configIkev2PolicyTrie, this);
    buildIKEv2ProfileCommands(this.configIkev2ProfileTrie, this);

    buildSecurityConfigCommands(this.configTrie, this);
    buildSecurityInterfaceCommands(this.configIfTrie, this);
    buildSecuritySubmodeCommands(this.configPmapClassTrie, this);
    buildSecurityShowCommands(this.userTrie, () => this.d());
    buildSecurityShowCommands(this.privilegedTrie, () => this.d());

    buildEemNetflowArchiveConfigCommands(this.configTrie, this);
    buildEemAppletSubmode(this.configAppletTrie, this);
    buildFlowExporterSubmode(this.configFlowExporterTrie, this);
    buildFlowRecordSubmode(this.configFlowRecordTrie, this);
    buildFlowMonitorSubmode(this.configFlowMonitorTrie, this);
    buildEemNetflowArchiveInterfaceCommands(this.configIfTrie, this);
    buildEemNetflowArchiveShowCommands(this.userTrie, () => this.d());
    buildEemNetflowArchiveShowCommands(this.privilegedTrie, () => this.d());
  }

  // ─── Show Commands (Router-specific) ──────────────────────────────

  private registerShowCommands(trie: CommandTrie): void {
    registerRoutingProtoShow(trie, this, this.routingCfg);
    if (this.hasVxlanHardware()) registerVxlanShowCommands(trie, { r: () => this.d() });
    this.registerRouterShowViews(trie);
    trie.pruneSubtreeChildren('show', HORS_PLATEFORME_ISR);
  }

  private registerRouterShowViews(trie: CommandTrie): void {
    const getRouter = () => this.d();



    // `show tech-support` — real aggregation of the key show outputs.
    trie.register('show tech-support', 'Aggregate diagnostic output', () => {
      const r = this.d();
      const section = (title: string, body: string) =>
        `------------------ ${title} ------------------\n${body}`;
      return [
        section('show version', Show.showVersion(r, this.getChassisProfile(),
          this.fs().renderConfigRegisterLine())),
        section('show running-config', Show.showRunningConfig(r)),
        section('show ip interface brief', Show.showIpIntBrief(r)),
        section('show ip route', Show.showIpRoute(r)),
        section('show interfaces', Show.showInterfacesAll(r)),
        section('show ip protocols', Show.showIpProtocols(r)),
        section('show processes cpu', showProcessesCpu()),
        section('show ip nat translations', showNATTranslations(getRouter())),
        section('show ip nat statistics', showNATStatistics(getRouter())),
        section('show ip ospf neighbor', showIpOspfNeighbor(getRouter())),
        section('show ip dhcp binding', formatDhcpBindings(getRouter()._getDHCPServerInternal(), undefined,
          (epochMs) => ciscoClockReading(this.cs(), epochMs).local)),
        section('show logging', this.logging.render()),
      ].join('\n\n');
    });

    trie.register('show bfd summary', 'Display BFD summary', () => ' No BFD sessions configured.');
    trie.register('show table-map', 'Display table-maps', () => ' No table-maps configured.');
    trie.register('show ip nbar protocol-discovery', 'Display NBAR discovery', () => ' NBAR protocol discovery is not enabled.');
    trie.registerGreedy('show queueing interface', 'Display interface queueing', () => ' Interface uses FIFO queueing.');
    trie.registerGreedy('show traffic-shape', 'Display traffic shaping', (args) => {
      if (args[0]?.toLowerCase() === 'statistics') return ' No traffic shaping statistics.';
      return ' No traffic shaping configured.';
    });
    trie.register('show ip policy', 'Display PBR bindings', () => {
      const r = getRouter() as any;
      const local = getGlobalConfig(r).localPolicyRouteMap;
      const m = new Map<string, string>();
      for (const port of getRouter().getPorts()) {
        const rm = port.getPolicyRouteMap();
        if (rm) m.set(port.getName(), rm);
      }
      // Une colonne alignée sur l'en-tête, et le nom abrégé qu'IOS emploie
      // ici : les lignes commençaient par une espace et débordaient de la
      // colonne annoncée, donc rien ne s'alignait sur l'en-tête.
      const COL = 15;
      const head = `${padToWidth('Interface', COL)}Route map`;
      const rows: string[] = [];
      if (local) rows.push(`${padToWidth('Local', COL)}${local}`);
      for (const [iface, rm] of m) {
        rows.push(`${padToWidth(iosShortInterfaceName(iface), COL)}${rm}`);
      }
      return [head, ...rows].join('\n');
    });
    trie.register('show ip static route', 'Display static routes', () => Show.showIpRoute(getRouter()));
    trie.register('show ip interface brief', 'Display interface status summary', () => Show.showIpIntBrief(getRouter()));
    trie.register('show ip rip database', 'Display RIP database',
      () => Show.showIpRipDatabase(getRouter(), this.routingCfg.rip.autoSummary));
    // BGP/EIGRP/RIP-extras + show ip protocols come from the
    // RoutingConfigRepository (registerRoutingProtoShow), so they
    // project the real configured process state.
    trie.register('show counters', 'Display traffic counters', () => Show.showCounters(getRouter()));
    trie.register('show ip rip', 'Display RIP information', () => Show.showIpProtocols(getRouter()));

    // OSPF show commands
    registerOSPFShowCommands(trie, getRouter);

    // IPSec show commands
    registerIPSecShowCommands(trie, getRouter);


    trie.register('show vlans', 'Display VLANs (router)', () => Show.showVlansRouter(getRouter()));
  }

  protected override tablesDeContinuations(): readonly ContinuationTable[] {
    return [SOCLE, ROUTEUR_SEUL];
  }

  protected override poserRelaisDhcp(iface: string, cible: string): string {
    this.d()._getDHCPServerInternal().addHelperAddress(iface, cible);
    return '';
  }

  protected override retirerRelaisDhcp(iface: string, cible: string): string {
    const dhcp = this.d()._getDHCPServerInternal() as unknown as {
      removeHelperAddress?: (iface: string, ip: string) => void;
    };
    dhcp.removeHelperAddress?.(iface, cible);
    return '';
  }

  protected override ipAddressHost(): IpAddressHost {
    const iface = (): string | null => this.getSelectedInterface();
    const poser = (adresse: string, masque: string, secondaire: boolean): string => {
      const nom = iface();
      if (!nom) return '% No interface selected';
      const refus = refusSousInterfaceSansEncapsulation(this);
      if (refus) return refus;
      try {
        const [address, mask] = [new IPAddress(adresse), new SubnetMask(masque)];
        const overlap = this.d().addressOverlapOf(nom, address, mask);
        const active = this.d().getPort(nom)?.isAdminDown() === false;
        if (overlap && active) return overlapText(overlap);
        if (!secondaire) this.d().getDhcpClientAgent().disable(nom);
        this.d().configureInterface(nom, address, mask, secondaire);
        return overlap ? `${overlapText(overlap)}\n${overlapText(overlap)}` : '';
      } catch (e) {
        return `% Invalid input: ${e instanceof Error ? e.message : String(e)}`;
      }
    };
    return {
      setPrimaryAddress: (a, m) => poser(a, m, false),
      setSecondaryAddress: (a, m) => poser(a, m, true),
      clearAddress: () => {
        const nom = iface();
        if (!nom) return '% No interface selected';
        this.d().getDhcpClientAgent().disable(nom);
        this.d().unconfigureInterface(nom);
        return '';
      },
      clearSecondaryAddress: (a, m) => {
        const nom = iface();
        if (!nom) return '% No interface selected';
        this.d().removeSecondaryAddress(nom, new IPAddress(a), new SubnetMask(m));
        return '';
      },
      setNegotiatedAddress: () => {
        const nom = iface();
        if (!nom) return '% No interface selected';
        this.d().setInterfaceAddressMode?.(nom, 'negotiated');
        return '';
      },
    };
  }

  protected override moteurDeListes() { return this.d()._getACLEngineInternal(); }

  protected override poserRouteStatique(reste: string): string {
    return cmdIpRoute(this.d(), reste.trim().split(/\s+/).filter(Boolean));
  }

  protected override retirerRouteStatique(reste: string): string {
    return cmdNoIpRoute(this.d(), reste.trim().split(/\s+/).filter(Boolean));
  }

  protected override renduInterfaces(cible: string): string {
    const args = cible.trim().split(/\s+/).filter(Boolean);
    const getRouter = () => this.d();
      const sub = (args[0] || '').toLowerCase();
      if (args.length === 0) return Show.showInterfacesAll(getRouter());
      if (sub === 'description') return Show.showInterfacesDescription(getRouter());
      if (sub === 'summary') return Show.showInterfacesSummary(getRouter());
      // Sans interface nommée, IOS rend la vue pour TOUTES : proposer le
      // mot-clé et refuser sa forme nue serait une aide qui ment.
      if (args.length === 1 && (sub === 'stats' || sub === 'accounting' || sub === 'rate-limit')) {
        const vue = sub === 'stats' ? Show.showInterfaceStats
          : sub === 'accounting' ? Show.showInterfaceAccounting
            : Show.showInterfaceRateLimit;
        return [...getRouter()._getPortsInternal().keys()]
          .map((n) => vue(getRouter(), n)).join('\n');
      }
      const last = args[args.length - 1]?.toLowerCase();
      const isViewModifier = last === 'accounting' || last === 'stats' || last === 'rate-limit';
      const ifPart = isViewModifier ? args.slice(0, -1).join(' ') : args.join(' ');
      const ifName = resolveInterfaceName(getRouter(), ifPart);
      if (!ifName) {
        // `ifPart` (the invalid argument) always starts right after the
        // fixed "show interface " prefix, regardless of the view modifier.
        const marker = ' '.repeat('show interface '.length) + '^';
        return formatInvalidInputAt(marker);
      }
      if (last === 'accounting') return Show.showInterfaceAccounting(getRouter(), ifName);
      if (last === 'stats') return Show.showInterfaceStats(getRouter(), ifName);
      if (last === 'rate-limit') return Show.showInterfaceRateLimit(getRouter(), ifName);
      return Show.showInterface(getRouter(), ifName);
  }

  protected override renduIpRoute(cible: string): string {
    return routerIpRouteView(this.d(), cible.trim().split(/\s+/).filter(Boolean));
  }

  protected override renduIpInterface(cible: string): string {
    const args = cible.trim().split(/\s+/).filter(Boolean);
    const getRouter = () => this.d();
    if (args.length === 0) return Show.showIpInterfaceAll(getRouter());
    if (args[0].toLowerCase() === 'brief') return Show.showIpIntBrief(getRouter());
    const ifName = resolveInterfaceName(getRouter(), args.join(' '));
    if (!ifName) return `% Invalid input detected at '^' marker.`;
    return Show.showIpInterfaceOne(getRouter(), ifName);
  }

  // ─── Ping Command ────────────────────────────────────────────────

  protected echoHost(): EchoHost {
    return {
      pingWithoutTarget: () => '% Ping requires a target IP address.',
      runPing: (demande) => this._handlePing(demande),
      tracerouteWithoutTarget: () => '% Traceroute requires a target IP address.',
      runTraceroute: (demande) => this._handleTraceroute(demande),
    };
  }

  private _handlePing(parsed: ParsedPing): string {
    const router = this.d();
    let sourceIP = parsed.sourceIP;
    if (sourceIP) {
      const resolved = this._resolveSourceIP(router, sourceIP);
      if (resolved) sourceIP = resolved;
      else if (parsed.protocol !== 'ipv6' && /^[\d.]+$/.test(sourceIP)) {
        throw new CliInvalidInput({ token: sourceIP });
      }
    }

    if (parsed.protocol === 'ipv6') {
      this._pendingAsync = router
        .executePing6Sequence(
          new IPv6Address(parsed.target), parsed.count, parsed.timeoutMs,
          sourceIP ?? undefined, { sizeBytes: parsed.sizeBytes },
        )
        .then(results => formatCiscoPing(
          parsed.target, parsed.count, parsed.timeoutMs, results, parsed.sizeBytes,
          { source: sourceIP ?? undefined }));
      return '';
    }

    if (parsed.vrf !== undefined && !vrfStoreOf(router as unknown as VrfHost).has(parsed.vrf)) {
      return `% VRF ${parsed.vrf} not configured`;
    }
    this._pendingAsync = this.resoudreCible(router, parsed.target).then((adresse) => {
      if (!adresse) return `% Unrecognized host or address, or protocol not running.`;
      return router
        .executePingSequence(
          new IPAddress(adresse), parsed.count, parsed.timeoutMs, sourceIP ?? undefined,
          { sizeBytes: parsed.sizeBytes, df: parsed.df, ...(parsed.vrf === undefined ? {} : { vrf: parsed.vrf }) })
        .then(results => formatCiscoPing(
          adresse, parsed.count, parsed.timeoutMs, results, parsed.sizeBytes,
          { source: sourceIP ?? undefined, df: parsed.df }));
    });

    return '';
  }

  private _handleTraceroute(demande: TracerouteRequest): string {
    const { target, maxHops, timeoutMs, probesPerHop, firstTtl } = demande;

    if (demande.protocol === 'ipv6') {
      this._pendingAsync = this.d()
        .executeTraceroute6(new IPv6Address(target), maxHops, timeoutMs, probesPerHop, firstTtl,
          { kind: 'udp', basePort: IOS_TRACEROUTE_BASE_PORT })
        .then(hops => this._formatCiscoTraceroute(displayIpv6Address(target), maxHops, hops));
      return '';
    }

    const router = this.d();
    this._pendingAsync = this.resoudreCible(router, target).then((adresse) => {
      if (!adresse) return `% Unrecognized host or address, or protocol not running.`;
      const label = adresse === target ? adresse : `${target} (${adresse})`;
      return router
        .executeTraceroute(
          new IPAddress(adresse), maxHops, timeoutMs, probesPerHop, firstTtl,
          { kind: 'udp', basePort: IOS_TRACEROUTE_BASE_PORT })
        .then(hops => this._formatCiscoTraceroute(label, maxHops, hops));
    });

    return '';
  }

  private _formatCiscoTraceroute(
    target: string,
    _maxHops: number,
    hops: readonly TracerouteHop[],
  ): string {
    const lines: string[] = [
      'Type escape sequence to abort.',
      `Tracing the route to ${target}`,
      'VRF info: (vrf in name/id, vrf out name/id)',
    ];
    if (hops.length === 0) {
      lines.push('% Network is unreachable');
      return lines.join('\n');
    }
    for (const hop of hops) {
      let line = `${padToWidth(String(hop.hop), 3, 'right')} `;
      let lastAddress: string | undefined;
      let printed = false;
      for (const probe of hop.probes) {
        if (!probe.responded) {
          line += ' * ';
          printed = true;
          continue;
        }
        if (probe.ip !== undefined && probe.ip !== lastAddress) {
          if (printed) line += '\n    ';
          line += displayIosAddress(probe.ip);
          lastAddress = probe.ip;
        }
        line += probe.unreachable
          ? ` ${iosUnreachableMark(probe.code)} `
          : ` ${Math.round(probe.rttMs ?? 0)} msec`;
        printed = true;
      }
      lines.push(line);
    }
    return lines.join('\n');
  }

  private _resolveSourceIP(router: any, source: string): string | null {
    if (isValidIPv4(source)) return source;
    const ports = router._getPortsInternal?.() as Map<string, any> | undefined;
    if (!ports) return null;
    const port = ports.get(source);
    if (port) {
      const ip = port.getIPAddress?.();
      return ip ? ip.toString() : null;
    }
    const resolved = resolveInterfaceName(router, source);
    if (resolved) {
      const rPort = ports.get(resolved);
      if (rPort) {
        const ip = rPort.getIPAddress?.();
        return ip ? ip.toString() : null;
      }
    }
    return null;
  }

  private ipv6RouteOf(args: readonly string[]): Ipv6RouteStatement | string {
    const parsed = (text: string): IPv6Address | null => {
      try { return new IPv6Address(text); } catch { return null; }
    };
    const [destination, ...words] = args;
    const slash = destination.indexOf('/');
    if (slash === -1) return '% Invalid prefix format';
    const prefixLength = parseInt(destination.substring(slash + 1), 10);
    if (isNaN(prefixLength) || prefixLength < 0 || prefixLength > 128) throw new CliInvalidInput();
    const prefix = parsed(destination.substring(0, slash));
    if (prefix === null) return '% Invalid prefix format';

    const [first, ...rest] = /^[a-z-]+$/i.test(words[0] ?? '') && words[1] !== undefined ? [`${words[0]}${words[1]}`, ...words.slice(2)] : words;
    const isNull = /^null0$/i.test(first ?? '');
    const iface = isNull ? NULL_INTERFACE : (first === undefined ? null : resolveInterfaceName(this.r(), first)) ?? undefined;
    const gateway = iface === undefined ? first : (!isNull && rest[0]?.includes(':') ? rest.shift() : undefined);
    const nextHop = gateway === undefined ? null : parsed(gateway);
    if (gateway !== undefined && nextHop === null) return '% Invalid next-hop address';
    const [distance, extra] = rest;
    if (extra !== undefined) throw new CliInvalidInput({ token: extra });
    if (distance !== undefined && (!/^\d+$/.test(distance) || Number(distance) < 1 || Number(distance) > 254)) throw new CliInvalidInput({ token: distance });
    return { prefix, prefixLength, nextHop, ...(iface === undefined ? {} : { iface }), ...(distance === undefined ? {} : { preference: Number(distance) }) };
  }

  private poserRouteIpv6(args: string[]): string {
    if (args.length < 2) return '% Incomplete command.';
    const route = this.ipv6RouteOf(args);
    if (typeof route === 'string') return route;
    const { prefix, prefixLength, nextHop, iface, preference } = route;
    this.r().addIPv6StaticRoute(prefix, prefixLength, nextHop, 0, { ...(iface === undefined ? {} : { iface }), ...(preference === undefined ? {} : { preference }) });
    return '';
  }

  private withdrawIpv6Route(args: string[]): string {
    const route = this.ipv6RouteOf(args);
    if (typeof route === 'string') return route;
    const { prefix, prefixLength, nextHop, iface } = route;
    const exit = { ...(nextHop === null ? {} : { nextHop }), ...(iface === undefined ? {} : { iface }) };
    return this.r().removeIPv6StaticRoute(prefix, prefixLength, exit) ? '' : '% Route not found';
  }
}
