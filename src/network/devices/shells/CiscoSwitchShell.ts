/**
 * CiscoSwitchShell - Cisco IOS CLI Engine for Switches
 *
 * Extends CiscoShellBase<Switch> to inherit shared execute loop, FSM,
 * help/tab-complete, and common commands (enable, configure, ARP, hostname).
 *
 * Switch-specific additions:
 *   - VLANs, switchport modes, trunk/access configuration
 *   - MAC address table, spanning tree
 *   - DHCP snooping
 *   - Interface ranges
 *
 * Modes (FSM States):
 *   user, privileged, config, config-if, config-vlan
 */

import { masterKeyNotice } from './cisco/masterKeySpecs';
import type { ArpInspectionConfig } from '@/network/arp/types';
import { servicePolicyInputLines } from '@/network/qos/servicePolicyView';
import { isDynamicMode } from '../../dtp/types';
import { vlanSaid } from '@/network/vtp/VtpWire';
import { simulationNowMs } from '@/network/core/SystemClock';

import { CiscoShellBase } from './CiscoShellBase';
import {
  DEFAULT_LOAD_BALANCE, LOAD_BALANCE_METHODS, selectBundleMemberForFlow,
  type LoadBalanceMethod,
} from '@/network/lacp/loadBalance';
import { privilegeConfigLines } from './cli/CliAuthorization';
import { getPrivilegeRules } from '../router/security/CiscoPrivilegeStore';
import { CommandTrie, formatInvalidInput } from './CommandTrie';
import { isValidIPv4 } from '../../core/ip';
import type { CommandSpec } from '@/cli/CommandTable';
import type { FhrpPlacement } from './cisco/fhrpInterfaceSpecs';
import { ciscoConfigReplayLines } from './cisco/ciscoConfigReplay';
import { trackEntrySpecs, type TrackEntryHost } from './cisco/CiscoTrackCommands';
import { vrfRunningConfigLines, vrfStoreOf, type VrfHost } from './cisco/ciscoVrfStore';
import { vrfInterfaceSpecs, vrfModeSpecs } from './cisco/vrfSpecs';
import { vrfRoutes } from '../../vrf/VrfForwarding';
import type { IpAddressHost } from './cisco/ipAddressInterfaceSpecs';
import type { LoadMtuHost } from './cisco/interfaceLoadMtuSpecs';
import {
  switchPortPhysicalSpecs, type PhysicalPortHost,
} from './cisco/switchPortPhysicalSpecs';
import { routedPortSpecs, type RoutedPortHost } from './cisco/routedPortSpecs';
import { stpInterfaceSpecs, type StpInterfaceHost } from './cisco/stpInterfaceSpecs';
import { dhcpClientFamily, type DhcpClientLeaseView } from '@/cli/commands/dhcp/dhcpClientFamily';
import { arpTimeoutFamily } from '@/cli/commands/arp/arpTimeoutFamily';

const SVI_SANS_SECONDAIRE =
  '% Secondary addresses are not supported on this platform.';
import type { SocleLegend } from './CiscoShellBase';
import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { SpecCollector, AdapterKeyword } from '@/cli/commands/trieAdapter';
import { collectRegistrations, specsFromTrieRegistrations, isCollector }
  from '@/cli/commands/trieAdapter';
import {
  renderInterfaceCounters, type CounterRow,
} from './cisco/ciscoCounterTables';
import type { ISwitchShell } from './ISwitchShell';
import type { Switch, SwitchportConfig } from '../Switch';
import { sviLabel, type SviInterface } from '../SwitchSvi';
import { parseVlanId, VLAN_MIN, VLAN_MAX, type VlanSet } from '../switch/VlanSet';
import {
  STORM_CONTROL_TYPES, parseStormControl, stormControlPercent,
} from './cisco/stormControlSyntax';
import { renderBannerLines } from './cisco/ciscoBannerTokens';
import { stormControlSpecs, type StormControlHost } from './cisco/stormControlSpecs';
import { configVlanSpecs, type ConfigVlanHost } from './cisco/configVlanSpecs';
import {
  testEtherChannelSpecs, type TestEtherChannelHost,
} from './cisco/testEtherChannelSpecs';
import { switchGlobalSpecs, type SwitchGlobalHost } from './cisco/switchGlobalSpecs';
import { snoopingViewSpecs, type SnoopingViewHost } from './cisco/snoopingViewSpecs';
import { snoopingConfigSpecs } from './cisco/snoopingConfigSpecs';
import {
  switchExecViewSpecs, type SwitchExecViewHost,
} from './cisco/switchExecViewSpecs';
import { igmpSnoopingRunningConfigLines } from '../../igmp-snooping/snoopingRunningConfig';
import { pimSnoopingRunningConfigLines } from '../../pim-snooping/snoopingRunningConfig';
import type { PimSnoopingConfig } from '../../pim-snooping/types';
import type { SnoopingConfig } from '../../igmp-snooping/types';
import type { CiscoSwitch } from '../CiscoSwitch';
import type { PromptMap } from './PromptBuilder';
import { CISCO_SWITCH_PROMPTS } from './PromptBuilder';
import { distinctOutput } from './cli/interfaceRange';
import { CLIStateMachine, CISCO_SWITCH_MODES } from './CLIStateMachine';
import { MACAddress, IPAddress, SubnetMask } from '../../core/types';
import { renderSecretField, renderPasswordField, renderCiscoUsernameLines } from './cisco/ciscoPasswordRender';
import { formatCiscoPing, UNKNOWN_TARGET, type ParsedPing } from './cisco/ciscoPing';
import { resolveHostnameFor } from '../NameResolution';
import { echoSpecs, type EchoHost } from './cisco/echoSpecs';
import {
  showInterface, consoleAndAuxLineConfigLines, enableLevelSecretConfigLines,
  ipIntBriefRowsFromPorts, renderIpIntBrief, ipInterfaceBlockFor,
  interfaceAclLines, type InterfaceAclRefs, ipInterfaceControlLines,
  helperAddressLines,
  renderInterfacesDescription, hostsTableLines, serviceFlagLines,
} from './cisco/CiscoShowCommands';
import { orderCiscoConfigBlocks } from './cisco/ciscoConfigSerializer';
import { describeCiscoArguments } from './cisco/ciscoArgumentHelp';
import { stpGlobalSpecs, type StpGlobalHost } from './cisco/stpGlobalSpecs';
import { IPV4_PLACE, valeurGlobaleSpecs } from './cisco/ipGlobalSpecs';
import { clearSwitchSpecs } from './cisco/clearRestantsSpecs';
import { showAdjacencySpec, showTrackSpec } from './cisco/showViewSpecs';
import {
  debugPairsKnownBy, type DebugPair, type DebugSubKeyword,
} from '@/cli/commands/debug/debugFamily';
import { categoryOnPlatform } from '../router/diag/RouterDebugService';
import { buildActorState } from '@/network/lacp/types';
import { etherChannelLimitFamily } from '@/cli/commands/aggregation/etherChannelLimits';
import {
  parseCiscoAce, renderCiscoAce, formatCiscoAclEntry, aceAlreadyListed,
  showAccessListsFrom, isValidIosAclNumber,
  buildNamedStdACLCommands, buildNamedExtACLCommands, standardAclHost, extendedAclHost,
  type NamedAclEditContext,
  runningConfigACLFrom, runningConfigInterfaceACLFrom, IOS_REMARK_MAX,
} from './cisco/CiscoAclCommands';
import { IOS_ACL_NUMBERING } from '../router/ACLEngine';
import { aclHeadSpecs, type AclHeadHost, type AclKind } from './cisco/aclHeadSpecs';
import { macAclSpecs, type MacAclHost } from './cisco/macAclSpecs';
import type { BgpEvpnHost } from '@/cli/commands/bgp/bgpEvpnFamily';
import { evpnFabricFamily, type EvpnFabricHost } from '@/cli/commands/evpn/evpnFabricFamily';
import { bgpEvpnFamily } from '@/cli/commands/bgp/bgpEvpnFamily';
import { bgpSummaryText } from './cisco/CiscoRoutingProtoCommands';
import { errdisableFamily } from '@/cli/commands/errdisable/errdisableFamily';
import { raGuardFamily, RA_GUARD_MODE, type RaGuardHost, type RaGuardVlanAction } from '@/cli/commands/raguard/raGuardFamily';
import { macsecFamily, MKA_POLICY_MODE, MACSEC_KEY_CHAIN_MODE, MACSEC_KEY_MODE, type MacsecHost } from '@/cli/commands/macsec/macsecFamily';
import { isHexBytes } from '../../macsec/MacsecConfig';
import { arpAclSpecs, type ArpAclHost } from './cisco/arpAclSpecs';
import {
  vlanAccessMapSpecs, VLAN_ACCESS_MAP_LEGENDS, type VlanAccessMapHost,
} from './cisco/vlanAccessMapSpecs';
import {
  mstConfigSpecs, MST_CONFIG_LEGENDS, type MstConfigHost,
} from './cisco/mstConfigSpecs';
import { aclStandardSpecs } from './cisco/aclStandardSpecs';
import { aclExtendedSpecs } from './cisco/aclExtendedSpecs';
import { aclSubmodeSpecs, avecNumeroDeSequence } from './cisco/aclSubmodeSpecs';
import { renderMacAce, type MacAce } from '../switch/MacAccessList';
import { CISCO_ERRORS, resolveCiscoInterfaceName } from './cli-utils';
import {
  estTypeSansNumero, typesInterfaceEnMotsCles, NOM_INTERFACE_TAPE,
  INTERFACE_RANGE_KEYWORD, interfaceRangeKeyword,
  DUPLEX_PLACE, SPEED_PLACE,
} from './cisco/CiscoConfigCommands';
import { getNtpAgent, getSnmpService } from '../../equipment/RouterServiceCapabilities';
import { fhrpRunningConfigLines } from '../../fhrp/runningConfig';
import { fhrpViewOf, formatArpTimeout } from './cisco/CiscoShowCommands';
import { hsrpMaxGroup } from '../../hsrp/types';
import {
  buildIdentityConfigCommands, getSecurityConfig, classMapSubmodeSpecs, policyMapSubmodeSpecs,
  policyClassSubmodeSpecs, securityShowSpecs,
  type CiscoSecurityShellContext,
} from './cisco/CiscoSecurityCommands';
import { mapSpecs, type MapHost } from './cisco/mapSpecs';
import {
  showSwitchVersion, showIpTraffic, iosClockConfigLines, ciscoShortInterfaceName,
} from './cisco/CiscoCommonShow';
import type { LoggingCommandContext } from './cisco/CiscoLoggingCommands';
import { dhcpPoolSpecs } from './cisco/CiscoDhcpCommands';
import { compactVlanList, parseVlanList } from './cli/vlanList';

/** La distance administrative d'une route statique sur IOS. */
const IOS_STATIC_DISTANCE = 1;
import { renderIpRouteTable, staticRouteTail } from './cisco/CiscoShowCommands';
import type { RouteTableHost } from './cisco/CiscoShowCommands';
import {
  ROUTE_FILTER_CODES, bestRoutesPerPrefix, filterRouteTableByCode, renderRouteEntryDetail,
} from './cisco/CiscoOspfCommands';
import {
  dhcpRunningConfigLines, dhcpSnoopingInterfaceLines, dhcpSnoopingRunningConfigLines,
} from '../../dhcp/dhcpRunningConfig';
import type { CiscoShellContext } from './cisco/CiscoConfigCommands';
import type { Router } from '../Router';
import { vrrpVirtualMac } from '../../vrrp/types';
import { hsrpVirtualMac, effectivePriority as hsrpEffectivePriority } from '../../hsrp/types';
import { effectiveWeighting as glbpEffectiveWeighting } from '../../glbp/types';
import { effectivePriority as vrrpEffectivePriority } from '../../vrrp/types';
import type { VrrpGroupRuntime } from '../../vrrp/types';
import type { HsrpGroupRuntime } from '../../hsrp/types';
import type { GlbpGroupRuntime } from '../../glbp/types';
import { iosSviName } from '../inspection/InterfaceStatusView';
import { UDLD_DEFAULT_HELLO_SEC } from '../../udld/types';
import {
  parseFhrpShowArgs, fhrpShowMatches, fhrpInterfaceResolver, fhrpShowSpecs,
  HSRP_SHOW_GRAMMAR, VRRP_SHOW_GRAMMAR, GLBP_SHOW_GRAMMAR,
} from './cisco/fhrpShowFilter';
import type { FhrpShowGrammar, FhrpShowSelection } from './cisco/fhrpShowFilter';
import { TrackObjectRegistry } from '../switch/TrackObjectRegistry';
import { CliInvalidInput, CliIncomplete } from './cli/CliDiagnostic';
import { describeCiscoSwitchArguments } from './cisco/ciscoArgumentHelp';
import { renderTable, renderTableText, FIXED_TABLE, padToWidth } from './cli/TextTable';
import {
  INTERFACE_STATUS_COLUMNS, INTERFACE_STATUS_STYLE, INTERFACE_STATUS_NAME_WIDTH,
  type InterfaceStatusRow,
  SPANNING_TREE_COLUMNS, SPANNING_TREE_STYLE, type SpanningTreePortRow,
  MAC_TABLE_COLUMNS, MAC_TABLE_STYLE, SECURE_MAC_COLUMNS, STP_BRIDGE_COLUMNS, STP_BRIDGE_STYLE,
  type SecureMacRow, type StpBridgeRow,
} from './cisco/ciscoTableLayouts';
import {
  SOCLE, COMMUTATEUR_SEUL, appliquerContinuations, toutesLesSuites,
} from './cisco/ciscoContinuations';
import type { ContinuationTable } from './cisco/ciscoContinuations';
import {
  mstConfigDigest, vlansMappedToInstanceZero,
} from '@/network/stp/MstConfigId';

/** CLI Mode (FSM State) */
export type CLIMode =
  | 'user' | 'privileged' | 'config' | 'config-if' | 'config-vlan'
  | 'config-mst' | 'config-line' | 'config-acl' | 'config-dhcp'
  | 'config-std-nacl' | 'config-ext-nacl' | 'config-ext-macl'
  | 'config-ra-guard' | 'config-mka-policy' | 'config-keychain-macsec' | 'config-keychain-macsec-key'
  | 'config-access-map' | 'config-archive' | 'config-archive-log'
  | 'config-time-range'
  | 'config-ssh-pubkey' | 'config-ssh-pubkey-user' | 'config-ssh-pubkey-server' | 'config-ssh-pubkey-data'
  | 'config-pubkey-chain' | 'config-pubkey-key' | 'config-pubkey-data'
  | 'config-cmap' | 'config-pmap' | 'config-pmap-c'
  | 'config-router' | 'config-router-af'
  | 'config-evpn-evi' | 'config-vlan-config' | 'config-if-nve';

/**
 * Raised when a command needs a protocol this switch does not run.
 *
 * This shell also drives `GenericSwitch`, an unmanaged switch, which has
 * none of the Cisco protocol agents (`CiscoSwitch` is the only device
 * that creates them). Every command that read one crashed with
 * `getXxxAgent is not a function` — twelve of them, `vlan <id>` among
 * them, and one throw left the CLI stuck in a mode it could not leave.
 *
 * A dedicated error type, caught in exactly one place (`execute`), is
 * what lets the `require*` accessors below sit inline in forty handlers
 * without each one growing its own guard — and being a named type rather
 * than a blanket `catch`, it cannot swallow a real bug.
 */
class UnsupportedOnThisSwitchError extends Error {}

/** @see CiscoShellBase.isControlFlowError */
function isUnsupportedOnThisSwitch(e: unknown): boolean {
  return e instanceof UnsupportedOnThisSwitchError;
}

/**
 * Un entier dans ses bornes, ou le caret d'IOS a l'endroit du mot.
 *
 * `revision 70000` et `instance 5000 vlan 10` etaient acceptes puis
 * silencieusement ignores par un `isNaN` qui ne regardait que la forme :
 * la region MST prenait alors une revision que le voisin ne verra
 * jamais, et deux commutateurs cessaient d'etre dans la meme region sans
 * qu'un seul message le dise.
 */
function entierBorne(jeton: string, min: number, max: number): number {
  if (!/^\d+$/.test(jeton)) throw new CliInvalidInput({ token: jeton });
  const valeur = Number(jeton);
  if (valeur < min || valeur > max) throw new CliInvalidInput({ token: jeton });
  return valeur;
}

const MAC_TABLE_FILTERS: ReadonlyArray<{ keyword: string; description: string }> = [
  { keyword: 'address', description: 'A specific MAC address' },
  { keyword: 'count', description: 'MAC address count' },
  { keyword: 'dynamic', description: 'Dynamic MAC entries' },
  { keyword: 'interface', description: 'Entries for a given interface' },
  { keyword: 'multicast', description: 'Multicast MAC entries' },
  { keyword: 'static', description: 'Static MAC entries' },
  { keyword: 'vlan', description: 'Entries for a given VLAN' },
];

const CLEAR_MAC_TABLE_FILTERS: ReadonlyArray<{ keyword: string; description: string }> = [
  { keyword: 'dynamic', description: 'Dynamically learnt' },
  { keyword: 'interface', description: 'Interface configuration' },
  { keyword: 'vlan', description: 'VLAN configuration' },
];

const STP_VLAN_NUMBER: ArgumentSpec = {
  name: 'vlan', type: 'INT', optional: true, range: [1, 4094],
  description: 'VLAN number',
};

const STP_VLAN_VIEWS: ReadonlyArray<{ keyword: string; description: string }> = [
  { keyword: 'bridge', description: 'Bridge information' },
  { keyword: 'detail', description: 'Detailed output' },
  { keyword: 'root', description: 'Root bridge' },
];

const EXEC: readonly string[] = ['user', 'privileged'];

/** IOS's own abbreviations in the `State` column of `show lacp internal`. */
const IOS_LACP_STATE: Readonly<Record<string, string>> = {
  bundled: 'bndl',
  standby: 'hot-sby',
  standalone: 'indep',
  expired: 'susp',
  sync: 'susp',
  collecting: 'susp',
  distributing: 'susp',
};

function arpInspectionInterfaceLines(config: ArpInspectionConfig, portName: string): string[] {
  const rate = config.rateLimits.get(portName);
  return [
    ...(config.trustedPorts.has(portName) ? [' ip arp inspection trust'] : []),
    ...(rate ? [` ip arp inspection limit rate ${rate}`] : []),
  ];
}

function capitalised(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function iosLacpState(state: string): string {
  return IOS_LACP_STATE[state] ?? state;
}

function hex(value: number): string {
  return `0x${value.toString(16).toUpperCase()}`;
}

const LACP_MODES: Readonly<Record<string, readonly string[]>> = {
  'lacp rate': ['config-if'],
  'lacp port-priority': ['config-if'],
  'show lacp': EXEC,
  'show pagp': EXEC,
};

const UDLD_MODES: Readonly<Record<string, readonly string[]>> = {
  'udld port': ['config-if'],
  'show udld': EXEC,
};

const MONITOR_MODES: Readonly<Record<string, readonly string[]>> = {
  'show monitor': EXEC,
  'show monitor session': EXEC,
};

/*
 * Les deux priorites LACP declarent leur plage pour l'ANNONCER : le
 * gestionnaire la refuse deja dans les mots d'IOS (« % Invalid value;
 * valid range is 1 to 65535 »), et laisser la regle generique parler
 * la premiere remplacerait ce message par un caret muet.
 */
const AGREGATION_PLACES: Readonly<Record<string, ArgumentSpec>> = {
  'lacp system-priority': {
    name: 'priorite', type: 'INT', range: [1, 65535], rangeIsAdvisory: true,
    description: 'LACP system priority',
  },
  'lacp port-priority': {
    name: 'priorite', type: 'INT', range: [1, 65535], rangeIsAdvisory: true,
    description: 'LACP port priority',
  },
  'lacp rate': {
    name: 'rate', type: 'ENUM', description: 'LACPDU transmission rate',
    values: [
      { keyword: 'fast', description: 'Send LACPDUs every second' },
      { keyword: 'normal', description: 'Send LACPDUs every 30 seconds' },
    ],
  },
  /*
   * Les sept methodes etaient acceptees et annoncees NULLE PART : `?`
   * ne rendait que `<cr>`, si bien qu'une valeur qu'on peut taper
   * n'etait trouvable que dans la documentation — ce que `?` existe
   * justement pour eviter. Le gestionnaire les refusait deja hors de
   * cette liste ; il ne lui manquait que sa declaration.
   */
  'port-channel load-balance': {
    name: 'methode', type: 'ENUM', description: 'Load-balancing method',
    values: [
      { keyword: 'dst-ip', description: 'Destination IP address' },
      { keyword: 'dst-mac', description: 'Destination MAC address' },
      { keyword: 'src-dst-ip', description: 'Source and destination IP address' },
      { keyword: 'src-dst-mac', description: 'Source and destination MAC address' },
      { keyword: 'src-dst-port', description: 'Source and destination TCP/UDP port' },
      { keyword: 'src-ip', description: 'Source IP address' },
      { keyword: 'src-mac', description: 'Source MAC address' },
    ],
  },
};

const DAI_CHEMINS: ReadonlySet<string> = new Set([
  'ip arp inspection vlan', 'ip arp inspection validate', 'ip arp inspection filter',
  'errdisable recovery cause arp-inspection', 'errdisable recovery cause bpduguard',
  'errdisable recovery cause psecure-violation',
  'errdisable recovery interval',
  'ip arp inspection trust', 'ip arp inspection limit rate',
  'clear ip arp inspection statistics',
]);

const DAI_MODES: Readonly<Record<string, readonly string[]>> = {
  'ip arp inspection trust': ['config-if'],
  'ip arp inspection limit rate': ['config-if'],
  'clear ip arp inspection statistics': ['user', 'privileged'],
};

const DAI_PLACES: Readonly<Record<string, ArgumentSpec>> = {
  'ip arp inspection vlan': {
    name: 'vlans', type: 'REST', description: 'VLAN range', literal: 'WORD',
  },
  'errdisable recovery interval': {
    name: 'secondes', type: 'INT', range: [30, 86400],
    description: 'Timer interval in seconds',
  },
  'ip arp inspection limit rate': {
    name: 'rate', type: 'INT', range: [0, 2048], description: 'Packets per second',
  },
};

const VTP_PLACES: Readonly<Record<string, ArgumentSpec>> = {
  'vtp domain': { name: 'nom', type: 'WORD', description: 'The ascii name for the VTP administrative domain' },
  'vtp password': { name: 'secret', type: 'WORD', description: 'The ascii password for the VTP administrative domain' },
  'vtp mode': {
    name: 'mode', type: 'ENUM', description: 'VTP device mode',
    values: [
      { keyword: 'client', description: 'Set the device to client mode' },
      { keyword: 'off', description: 'Set the device to off mode' },
      { keyword: 'server', description: 'Set the device to server mode' },
      { keyword: 'transparent', description: 'Set the device to transparent mode' },
    ],
  },
  'vtp version': {
    name: 'version', type: 'INT', range: [1, 3], description: 'Set the administrative domain VTP version number',
  },
};

const DOT1X_MODES: Readonly<Record<string, readonly string[]>> = {
  'dot1x system-auth-control': ['config'],
  'show dot1x': ['user', 'privileged'],
};

const DOT1X_PLACES: Readonly<Record<string, ArgumentSpec>> = {
  'dot1x pae': {
    name: 'role', type: 'ENUM', description: '802.1X PAE role',
    values: [
      { keyword: 'authenticator', description: 'Set the port as an IEEE 802.1X authenticator' },
      { keyword: 'supplicant', description: 'Set the port as an IEEE 802.1X supplicant' },
    ],
  },
  'dot1x port-control': {
    name: 'mode', type: 'ENUM', description: '802.1X port control mode',
    values: [
      { keyword: 'auto', description: 'Authorise the port through 802.1X' },
      { keyword: 'force-authorized', description: 'Force the port authorised' },
      { keyword: 'force-unauthorized', description: 'Force the port unauthorised' },
    ],
  },
};

const CONFIG_IF_AUTRES: ReadonlySet<string> = new Set([
  'shutdown', 'no shutdown', 'description', 'no description',
  'duplex', 'speed', 'channel-group', 'no channel-group',
  'mls qos trust cos', 'mls qos trust dscp', 'no mls qos trust', 'mls qos cos',
  'ip dhcp snooping trust', 'ip dhcp snooping limit rate',
  'l2protocol-tunnel', 'private-vlan mapping', 'srr-queue',
]);

/**
 * Les places de `mac address-table`, declarees plutot que subies.
 *
 * La queue est libre parce que chaque forme a sa propre grammaire — un
 * VLAN et une interface pour une entree statique, l'un OU l'autre pour
 * l'apprentissage — et que les gestionnaires les lisent deja ; ce que
 * la declaration apporte, c'est de NOMMER ce qui peut suivre, la ou une
 * place anonyme laissait l'operateur deviner.
 */
const MAC_TABLE_PLACES: Readonly<Record<string, readonly ArgumentSpec[]>> = {
  'mac address-table aging-time': [{
    name: 'secondes', type: 'INT', range: [0, 1000000],
    description: 'Aging time in seconds, 0 to disable aging',
  }],
  'mac address-table static': [{
    name: 'reste', type: 'REST', literal: 'H.H.H',
    description: 'MAC address, then its VLAN and interface',
    alternatives: [
      { keyword: 'vlan', description: 'VLAN of the entry' },
      { keyword: 'interface', description: 'Interface of the entry' },
    ],
  }],
  'mac address-table learning': [{
    name: 'reste', type: 'REST', optional: true, literal: 'LINE',
    description: 'Where learning applies',
    alternatives: [
      { keyword: 'vlan', description: 'Learning on a VLAN' },
      { keyword: 'interface', description: 'Learning on an interface' },
    ],
  }],
};

const VLAN_PLACE = (name: string, description: string): ArgumentSpec =>
  ({ name, type: 'VLAN_ID', description });

const FORME_LISTE_VLAN = /^\d+(-\d+)?(,\d+(-\d+)?)*$/;

const VLAN_LIST_PLACE = (name: string, description: string): ArgumentSpec =>
  ({ name, type: 'WORD', literal: 'WORD', description, pattern: FORME_LISTE_VLAN });

const VOICE_VLAN_MODES = [
  { keyword: 'dot1p', description: 'Tag traffic with 802.1p priority' },
  { keyword: 'none', description: 'Do not tell the telephone which VLAN to use' },
  { keyword: 'untagged', description: 'Untagged voice traffic' },
] as const;

type VoiceVlanMode = typeof VOICE_VLAN_MODES[number]['keyword'];

function voiceVlanMode(word: string): VoiceVlanMode | null {
  const trouve = VOICE_VLAN_MODES.find((m) => m.keyword === word.toLowerCase());
  return trouve ? trouve.keyword : null;
}

const SWITCHPORT_PLACES: Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[]>> = {
  'switchport access vlan': VLAN_PLACE('vlan', 'VLAN of the access port'),
  'switchport trunk native vlan': VLAN_PLACE('vlan', 'Native VLAN of the trunk'),
  'switchport voice vlan': {
    name: 'vlan', type: 'WORD', description: 'Voice VLAN of the port',
    alternatives: [
      { keyword: `<${VLAN_MIN}-${VLAN_MAX}>`, description: 'Voice VLAN of the port' },
      ...VOICE_VLAN_MODES,
    ],
  },
  'channel-group': {
    name: 'groupe', type: 'INT', range: [1, 64], description: 'Channel group number',
  },
  'switchport trunk encapsulation': {
    name: 'encapsulation', type: 'ENUM', description: 'Trunking encapsulation',
    values: [
      { keyword: 'dot1q', description: 'Interface uses only 802.1q trunking encapsulation' },
      { keyword: 'isl', description: 'Interface uses only ISL trunking encapsulation' },
      { keyword: 'negotiate', description: 'Device negotiates the trunking encapsulation' },
    ],
  },
  duplex: DUPLEX_PLACE,
  speed: SPEED_PLACE,
  'l2protocol-tunnel': {
    name: 'protocole', type: 'ENUM', description: 'Protocol to tunnel',
    values: [
      { keyword: 'cdp', description: 'Cisco Discovery Protocol' },
      { keyword: 'lldp', description: 'Link Layer Discovery Protocol' },
      { keyword: 'stp', description: 'Spanning Tree Protocol' },
      { keyword: 'vtp', description: 'VLAN Trunking Protocol' },
    ],
  },
  'mls qos cos': {
    name: 'cos', type: 'INT', range: [0, 7],
    description: 'Class of service value applied to untrusted ingress traffic',
  },
  'private-vlan mapping':
    VLAN_LIST_PLACE('secondaires', 'Secondary VLANs mapped to this primary VLAN SVI'),
  'switchport private-vlan host-association': [
    VLAN_PLACE('primaire', 'Primary private VLAN of the host port'),
    VLAN_PLACE('secondaire', 'Secondary private VLAN of the host port'),
  ],
  'switchport private-vlan mapping': [
    VLAN_PLACE('primaire', 'Primary private VLAN of the promiscuous port'),
    VLAN_LIST_PLACE('secondaires', 'Secondary VLANs mapped to the promiscuous port'),
  ],
  'switchport private-vlan mapping trunk': [
    VLAN_PLACE('primaire', 'Primary private VLAN of the promiscuous trunk'),
    VLAN_LIST_PLACE('secondaires', 'Secondary VLANs mapped to the promiscuous trunk'),
  ],
  'switchport private-vlan association trunk': [
    VLAN_PLACE('primaire', 'Primary private VLAN of the isolated trunk'),
    VLAN_PLACE('secondaire', 'Secondary private VLAN of the isolated trunk'),
  ],
  'switchport vlan mapping': [
    VLAN_PLACE('client', 'Customer VLAN carried into the service VLAN'),
    VLAN_PLACE('service', 'Service VLAN the customer VLAN is mapped to'),
  ],
  'srr-queue': {
    name: 'reglage', type: 'REST', literal: 'LINE',
    description: 'Shaped Round Robin queue settings, kept as written',
  },
};

const VLAN_LIST_KEYWORDS: readonly AdapterKeyword[] = [
  { keyword: 'add', description: 'Add VLANs to the current list' },
  { keyword: 'all', description: 'All VLANs' },
  { keyword: 'except', description: 'All VLANs except the following' },
  { keyword: 'none', description: 'No VLANs' },
  { keyword: 'remove', description: 'Remove VLANs from the current list' },
];

const SWITCHPORT_KEYWORDS: Readonly<Record<string, readonly AdapterKeyword[]>> = {
  'channel-group': [{
    keyword: 'mode', description: 'Etherchannel mode of this interface',
    afterArguments: true,
    argument: {
      name: 'mode', type: 'ENUM', description: 'Etherchannel mode',
      values: [
        { keyword: 'active', description: 'Enable LACP unconditionally' },
        { keyword: 'auto', description: 'Enable PAgP only if a PAgP device is detected' },
        { keyword: 'desirable', description: 'Enable PAgP unconditionally' },
        { keyword: 'on', description: 'Enable Etherchannel only' },
        { keyword: 'passive', description: 'Enable LACP only if a LACP device is detected' },
      ],
    },
  }],
  'switchport trunk allowed vlan': VLAN_LIST_KEYWORDS,
  'switchport trunk pruning vlan': VLAN_LIST_KEYWORDS,
};

type ListeVlan = { ids: number[] } | { erreur: string };

/**
 * La liste de VLAN d'une commande, lue UNE fois pour `vlan` et `no vlan`.
 *
 * Les deux avaient leur lecture, et elles ne bornaient pas la meme
 * chose : la creation refusait `4095` et les VLAN reserves, la
 * suppression n'ecartait que ce qui n'est pas un nombre — donc
 * `no vlan 4095` repondait « VLAN 4095 not found », ce qui decrit un
 * VLAN absent la ou l'identifiant lui-meme n'existe pas, et
 * `no vlan 10,20` n'en supprimait qu'un, le premier, en silence.
 */
function analyserListeVlan(args: readonly string[]): ListeVlan {
  if (args.length < 1) return { erreur: CISCO_ERRORS.INCOMPLETE };
  const parsed = parseVlanList(args.join(''));
  if (parsed === null) return { erreur: '% Invalid VLAN ID' };
  const ids = [...parsed].sort((a, b) => a - b);
  if (ids.some(i => i >= 1002 && i <= 1005)) {
    return { erreur: '% VLANs 1002-1005 are reserved for legacy FDDI/Token Ring use' };
  }
  return { ids };
}

const FIRST_CHANNEL_PORT_NUMBER = 56;
const VLAN_BRIEF_PORTS_PER_LINE = 4;
const VLAN_BRIEF_PORTS_COLUMN = 48;

const LEGACY_VLANS: readonly { readonly id: number; readonly name: string; readonly type: string; readonly stp: string; readonly bridgeMode: string }[] = [
  { id: 1002, name: 'fddi-default', type: 'fddi', stp: '-', bridgeMode: '-' },
  { id: 1003, name: 'token-ring-default', type: 'tr', stp: '-', bridgeMode: '-' },
  { id: 1004, name: 'fddinet-default', type: 'fdnet', stp: 'ieee', bridgeMode: '-' },
  { id: 1005, name: 'trnet-default', type: 'trnet', stp: 'ibm', bridgeMode: '-' },
];

function vlanBriefRow(id: number, name: string, status: string, ports: readonly string[]): string[] {
  const head = `${padToWidth(String(id), 5)}${padToWidth(name, 33)}${padToWidth(status, 10)}`;
  const rows: string[] = [];
  for (let at = 0; at === 0 || at < ports.length; at += VLAN_BRIEF_PORTS_PER_LINE) {
    rows.push(`${at === 0 ? head : ' '.repeat(VLAN_BRIEF_PORTS_COLUMN)}${ports.slice(at, at + VLAN_BRIEF_PORTS_PER_LINE).join(', ')}`);
  }
  return rows;
}

const CATALYST_INTERFACE_TYPES: readonly { keyword: string; description: string }[] = [
  { keyword: 'FastEthernet', description: 'FastEthernet IEEE 802.3' },
  { keyword: 'GigabitEthernet', description: 'GigabitEthernet IEEE 802.3z' },
  { keyword: 'TenGigabitEthernet', description: 'TenGigabitEthernet IEEE 802.3ae' },
  { keyword: 'Loopback', description: 'Loopback interface' },
  { keyword: 'Port-channel', description: 'Ethernet Channel of interfaces' },
  { keyword: 'Vlan', description: 'Catalyst VLANs' },
  INTERFACE_RANGE_KEYWORD,
];

const PORT_SECURITY_PLACES: Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[]>> = {
  'switchport port-security maximum': {
    name: 'maximum', type: 'INT', range: [1, 3072],
    description: 'Maximum addresses',
  },
  'switchport port-security violation': {
    name: 'violation', type: 'ENUM', description: 'Security violation mode',
    values: [
      { keyword: 'protect', description: 'Security violation protect mode' },
      { keyword: 'restrict', description: 'Security violation restrict mode' },
      { keyword: 'shutdown', description: 'Security violation shutdown mode' },
    ],
  },
  'switchport port-security mac-address': {
    name: 'adresse', type: 'MAC_ADDR', description: '48 bit mac address',
    alternatives: [
      { keyword: 'H.H.H', description: '48 bit mac address' },
      { keyword: 'sticky', description: 'Configure dynamic secure addresses as sticky' },
    ],
  },
  'switchport port-security aging time': {
    name: 'minutes', type: 'INT', range: [0, 1440],
    description: 'Aging time in minutes',
  },
  'switchport port-security aging type': {
    name: 'type', type: 'ENUM', description: 'Aging type',
    values: [
      { keyword: 'absolute', description: 'Absolute aging (default)' },
      { keyword: 'inactivity', description: 'Aging based on inactivity time period' },
    ],
  },
};

const PORT_SECURITY_KEYWORDS: Readonly<Record<string, readonly AdapterKeyword[]>> = {
  'switchport port-security mac-address': [
    {
      keyword: 'sticky', description: 'Configure dynamic secure addresses as sticky',
      argument: {
        name: 'adresse', type: 'MAC_ADDR', optional: true,
        description: '48 bit mac address',
      },
    },
  ],
  'no switchport port-security mac-address': [
    {
      keyword: 'sticky', description: 'Configure dynamic secure addresses as sticky',
      argument: {
        name: 'adresse', type: 'MAC_ADDR', optional: true,
        description: '48 bit mac address',
      },
    },
  ],
};

function stpVlanSpecs(action: (args: string[]) => string): CommandSpec[] {
  const words = ['show', 'spanning-tree', 'vlan'];
  const exec = ['user', 'privileged'];
  const lire = (args: Record<string, string>): string =>
    String(args[STP_VLAN_NUMBER.name] ?? '').trim();

  const specs: CommandSpec[] = [{
    id: words.join('-'),
    path: [...words, STP_VLAN_NUMBER],
    description: 'STP for a VLAN',
    modes: exec, minPrivilege: 1,
    run: ((_session: unknown, args: Record<string, string>) => {
      const vlan = lire(args);
      return action(vlan.length === 0 ? [] : [vlan]);
    }) as CommandSpec['run'],
  }];

  for (const vue of STP_VLAN_VIEWS) {
    specs.push({
      id: [...words, vue.keyword].join('-'),
      path: [...words, STP_VLAN_NUMBER, vue.keyword],
      description: vue.description,
      modes: exec, minPrivilege: 1,
      run: ((_session: unknown, args: Record<string, string>) =>
        action([lire(args), vue.keyword])) as CommandSpec['run'],
    });
  }
  return specs;
}

const privilegeSelonModes = (
  modesParChemin: Readonly<Record<string, readonly string[]>>,
) => (path: string): number | undefined => {
  const nu = path.replace(/^no /, '');
  if (!nu.startsWith('show ')) return undefined;
  return modesParChemin[nu]?.includes('user') ? 1 : undefined;
};

interface SwitchTries {
  config: CommandTrie;
  configIf: CommandTrie;
  privileged: CommandTrie;
  user: CommandTrie;
}

export class CiscoSwitchShell extends CiscoShellBase<CiscoSwitch> implements ISwitchShell {
  override versionText(): string {
    return showSwitchVersion(this.d());
  }

  override runningConfigText(): string {
    return masterKeyNotice(this.d()) + this.filtrerConfigurationParNiveau(this.buildRunningConfig(this.d()));
  }

  override runningConfigInterfaceText(argument: string): string {
    if (argument.trim().length === 0) return '% Incomplete command.';
    const name = this.resolveInterfaceName(argument)
      ?? this.virtualInterfaceName(argument) ?? argument;
    return this.blocConfigInterface(name);
  }

  /** Ce shell rend la table avec ses filtres — la base ne doit pas la masquer. */
  protected providesOwnMacAddressTableView(): boolean {
    return true;
  }

  /** A `require*` refusal is a signal for `execute` below, not a crash. */
  protected override isControlFlowError(err: unknown): boolean {
    return isUnsupportedOnThisSwitch(err);
  }

  // ─── Switch-specific state ───────────────────────────────────────
  private selectedVrfName: string | null = null;

  setSelectedVRF(name: string): void { this.selectedVrfName = name; }
  private selectedVlan: number | null = null;
  private namesOneVlan = true;
  private hsrpVersionByIface = new Map<string, 1 | 2>();
  private trackObjects = new TrackObjectRegistry();

  // ─── FSM (switch-specific mode hierarchy) ────────────────────────
  protected readonly fsm = new CLIStateMachine<CLIMode>('user', CISCO_SWITCH_MODES, 'user', 'privileged');

  // ─── Additional tries (beyond base's user/privileged/config/configIf) ─
  private configVlanTrie = new CommandTrie();
  private configMstTrie = new CommandTrie();
  private configArchiveTrie = new CommandTrie();
  private configArchiveLogTrie = new CommandTrie();
  private configDhcpTrie = new CommandTrie();
  private selectedDhcpPool: string | null = null;

  protected override selectDhcpPool(nom: string | null): void {
    this.selectedDhcpPool = nom;
  }

  // STP state (switch-only, L2)
  private stpMode = 'pvst';
  private ifStp = new Map<string, Map<string, string>>();
  private ifExtra = new Map<string, string[]>();
  /**
   * `config-acl` ne sert plus qu'aux ACL ARP.
   *
   * Il servait AUSSI les listes IP, standard et etendue confondues : une
   * liste standard y proposait donc les protocoles et `evaluate`, qui
   * n'appartiennent qu'a une etendue. Les listes IP ont desormais leurs
   * deux arbres, batis par le meme code que ceux du routeur.
   */
  private configAclTrie = new CommandTrie();
  private configStdNaclTrie = new CommandTrie();
  private configExtMaclTrie = new CommandTrie();
  private configMacsecModeTrie = new CommandTrie();
  private configRaGuardTrie = new CommandTrie();
  private selectedRaGuardPolicy: string | null = null;
  private selectedMkaPolicy: string | null = null;
  private selectedMacsecChain: string | null = null;
  private selectedMacsecKey: string | null = null;
  private selectedMacAcl: string | null = null;
  private configExtNaclTrie = new CommandTrie();
  private selectedAcl: string | null = null;
  private selectedAclType: 'standard' | 'extended' = 'extended';
  private selectedArpAcl: string | null = null;
  private configAccessMapTrie = new CommandTrie();
  private configTimeRangeTrie = new CommandTrie();
  private selectedAccessMap: { name: string; seq: number } | null = null;

  constructor() {
    super();
    this.initializeCommands();
    // IOS ne nomme pas ses arguments, il les TYPE. Cette table etait
    // posee sur le seul shell du routeur, si bien qu'un Catalyst
    // repondait `WORD  Set a banner` la ou IOS liste `motd`, `login`,
    // `exec`, `incoming` — la commande marchait et ne se laissait pas
    // decouvrir. Les tries qu'un commutateur n'a pas (processus de
    // routage, route-map, time-range, track) recoivent des arbres
    // jetables : decrire un argument sur un arbre que rien ne consulte
    // ne coute rien et evite d'avoir DEUX tables a tenir.
    const inutilise = () => new CommandTrie();
    // Les suites d'un noeud glouton sont DECLAREES, plus derivees du
    // texte source de son gestionnaire. Les arbres sont releves sur
    // l'objet lui-meme : les nommer a la main en aurait oublie, et un
    // arbre oublie est un mode entier prive de ses suites.
    appliquerContinuations(this.tousLesArbres(), SOCLE, COMMUTATEUR_SEUL);
    describeCiscoArguments({
      config: this.configTrie,
      configIf: this.configIfTrie,
      configLine: this.configLineTrie,
      configDhcp: this.configDhcpTrie,
      privileged: this.privilegedTrie,
      configStdNacl: this.configStdNaclTrie,
      configExtNacl: this.configExtNaclTrie,
      configRouter: inutilise(),
      configRouterOspf: inutilise(),
      configRouteMap: inutilise(),
      configTrack: inutilise(),
      configRouterOnly: inutilise(),
    });
    describeCiscoSwitchArguments({
      config: this.configTrie,
      configIf: this.configIfTrie,
      configLine: this.configLineTrie,
      configVlan: this.configVlanTrie,
    });
  }

  // ─── Protocol agents this switch may not have ────────────────────
  //
  // An unmanaged switch runs none of these, so the honest answer to
  // `show vtp status` or `switchport mode dynamic auto` on one is IOS's
  // own answer for a command the platform does not have — not a table
  // describing a protocol nobody is speaking, and not a crash.

  private optionalAgent<T>(getter: string): T | null {
    const dev = this.d() as unknown as Record<string, (() => T) | undefined>;
    return dev[getter]?.call(dev) ?? null;
  }
  private requireAgent<T>(getter: string): T {
    const agent = this.optionalAgent<T>(getter);
    if (!agent) throw new UnsupportedOnThisSwitchError(getter);
    return agent;
  }

  private optionalVtp(): import('../../vtp/VtpAgent').VtpAgent | null {
    return this.optionalAgent('getVtpAgent');
  }
  private optionalDtp(): import('../../dtp/DtpAgent').DtpAgent | null {
    return this.optionalAgent('getDtpAgent');
  }
  private requireVtp(): import('../../vtp/VtpAgent').VtpAgent {
    return this.requireAgent('getVtpAgent');
  }
  private requireDtp(): import('../../dtp/DtpAgent').DtpAgent {
    return this.requireAgent('getDtpAgent');
  }
  private requireStp(): import('../../stp/StpAgent').StpAgent {
    return this.requireAgent('getStpAgent');
  }
  private requireLacp(): import('../../lacp/LacpAgent').LacpAgent {
    return this.requireAgent('getLacpAgent');
  }
  private requireUdld(): import('../../udld/UdldAgent').UdldAgent {
    return this.requireAgent('getUdldAgent');
  }
  private requireIgmpSnooping(): import('../../igmp-snooping/IgmpSnoopingAgent').IgmpSnoopingAgent {
    return this.requireAgent('getIgmpSnoopingAgent');
  }
  private requirePimSnooping(): import('../../pim-snooping/PimSnoopingAgent').PimSnoopingAgent {
    return this.requireAgent('getPimSnoopingAgent');
  }

  // ─── ISwitchShell ────────────────────────────────────────────────

  protected override loadStartupConfigAtBoot(sw: CiscoSwitch): boolean {
    const saved = sw.getStartupConfig();
    if (saved === null || this.bootIgnoresStartupConfig(sw)) return false;
    this.beginExecSession(15);
    for (const line of ciscoConfigReplayLines(saved)) this.execute(sw, line);
    return true;
  }

  execute(sw: CiscoSwitch, input: string): string {
    const dbg = (sw as unknown as { getDebugService?: () => { subscribe(l: (line: string) => void): () => void; isStpEnabled(): boolean } }).getDebugService?.();
    this.attachDebugSource(dbg);
    if (input.trim() === '' && !this.isCollectingBanner()) return this.drainDebugConsole();
    const before = dbg?.isStpEnabled() ? new Map(sw._getSTPStates()) : null;
    let out: string;
    try {
      out = this.isSpreadOverRange(input)
        ? distinctOutput(this.spreadOverRange(sw, input) as string[])
        : (this.executeOnDevice(sw, input) as string);
    } catch (e) {
      // The one place a `require*` refusal becomes an answer. IOS's own
      // wording for a command the platform does not have — an unmanaged
      // switch has no VTP, no DTP, no EtherChannel to configure.
      if (!(e instanceof UnsupportedOnThisSwitchError)) throw e;
      return CISCO_ERRORS.INVALID_INPUT;
    }
    if (before) {
      const events = this.stpDebugEvents(sw, before);
      if (events) out = out ? `${out}\n${events}` : events;
    }
    return out;
  }

  private stpDebugEvents(sw: CiscoSwitch, before: Map<string, import('../../devices/Switch').STPPortState>): string {
    const stamp = new Date(sw.getSystemClockMs()).toISOString().slice(11, 19);
    const lines: string[] = [];
    for (const [port, state] of sw._getSTPStates()) {
      if (before.get(port) === state) continue;
      const cfg = sw.getSwitchportConfig(port);
      const vlan = cfg && cfg.mode !== 'trunk' ? cfg.accessVlan : 1;
      lines.push(`*${stamp}: STP: VLAN${String(vlan).padStart(4, '0')} ${this.abbreviateInterface(port)} -> ${state}`);
    }
    return lines.join('\n');
  }

  getPrompt(sw: CiscoSwitch): string {
    return this.buildDevicePrompt(sw);
  }

  override getMode(): CLIMode { return this.mode as CLIMode; }

  resetCliMode(): void {
    this.mode = 'user';
    this.selectedInterface = null;
    this.selectedInterfaceRange = [];
    this.interfaceRangeMode = false;
    this.selectedVlan = null;
    this.selectedAcl = null;
    this.selectedArpAcl = null;
    this.selectedDhcpPool = null;
    this.selectedAccessMap = null;
  }

  getSelectedInterface(): string | null { return this.selectedInterface; }
  getSelectedInterfaceRange(): string[] { return [...this.selectedInterfaceRange]; }

  // ─── Per-vty state snapshot / swap (mirrors CiscoIOSShell — the switch
  // shell is likewise a single instance shared by every open terminal) ──

  snapshotVtyState(): import('./vty/CliShellSession').VtySnapshot {
    return {
      mode: this.mode,
      selectedInterface: this.selectedInterface,
      selectedInterfaceRange: [...this.selectedInterfaceRange],
      interfaceRangeMode: this.interfaceRangeMode,
      selectedVlan: this.selectedVlan,
      selectedArpAcl: this.selectedArpAcl,
      selectedAccessMap: this.selectedAccessMap,
      selectedMqcName: null,
      selectedPortGroup: null,
      selectedRoutingProto: null,
      selectedTrack: null,
      selectedIpSla: null,
      selectedRouteMap: null,
      selectedDHCPPool: this.selectedDhcpPool,
      selectedACL: this.selectedAcl,
      selectedACLType: this.selectedAclType,
      selectedISAKMPPriority: null,
      selectedTransformSet: null,
      selectedCryptoMap: null,
      selectedCryptoMapSeq: null,
      selectedCryptoMapIsDynamic: false,
      selectedIPSecProfile: null,
      selectedIKEv2Proposal: null,
      selectedIKEv2Policy: null,
      selectedIKEv2Keyring: null,
      selectedIKEv2KeyringPeer: null,
      selectedIKEv2Profile: null,
      terminalLength: this.terminalLength,
      terminalWidth: this.terminalWidth,
      terminalMonitor: this.terminalMonitor,
      terminalMonitorExplicit: this.terminalMonitorExplicit,
      terminalDebugging: this.terminalMonitor,
      privilegeLevel: this.currentPrivilegeLevel,
      activeParserView: this.activeParserView,
      sessionUser: this.utilisateurDeSession(),
      historySize: this.terminalHistorySize,
      cmdHistory: [...this.cmdHistory],
    };
  }

  applyVtyState(s: import('./vty/CliShellSession').VtySnapshot): void {
    this.mode = s.mode as CLIMode;
    this.currentPrivilegeLevel = s.privilegeLevel;
    this.activeParserView = s.activeParserView ?? null;
    this.adopterUtilisateurDeSession(s.sessionUser ?? null);
    this.selectedInterface = s.selectedInterface;
    this.selectedInterfaceRange = [...s.selectedInterfaceRange];
    this.interfaceRangeMode = s.interfaceRangeMode ?? false;
    this.selectedVlan = s.selectedVlan;
    this.selectedArpAcl = s.selectedArpAcl;
    this.selectedAccessMap = s.selectedAccessMap as typeof this.selectedAccessMap;
    this.selectedDhcpPool = s.selectedDHCPPool;
    this.selectedAcl = s.selectedACL;
    this.selectedAclType = s.selectedACLType ?? 'extended';
    this.terminalLength = s.terminalLength;
    this.terminalWidth = s.terminalWidth;
    this.terminalMonitor = s.terminalMonitor;
    this.terminalMonitorExplicit = s.terminalMonitorExplicit ?? false;
    this.cmdHistory = [...s.cmdHistory];
  }

  // ─── Abstract Method Implementations ─────────────────────────────

  protected getPromptMap(): PromptMap { return CISCO_SWITCH_PROMPTS; }

  /**
   * `write memory` sur un Catalyst ecrit `Building configuration...`
   * avant `[OK]`, exactement comme sur un routeur — la meme commande
   * rendait deux textes selon la plateforme, alors qu'IOS n'en a qu'un.
   */
  protected onSave(): string {
    const out = this.d().writeMemory();
    this.archiveAfterSave();
    return out === '[OK]' ? `${masterKeyNotice(this.d())}Building configuration...\n[OK]` : out;
  }

  private readonly configRadiusServerTrie = new CommandTrie();
  private readonly configTacacsServerTrie = new CommandTrie();
  private readonly configAaaGroupTrie = new CommandTrie();
  private selectedRadiusServer: string | null = null;
  private selectedTacacsServer: string | null = null;
  private selectedAaaGroup: string | null = null;
  private readonly configCmapTrie = new CommandTrie();
  private readonly configRouterTrie = new CommandTrie();
  private readonly configPmapTrie = new CommandTrie();
  private readonly configPmapClassTrie = new CommandTrie();
  private selectedClassMap: string | null = null;
  private selectedPolicyMap: string | null = null;
  private selectedPolicyClass: string | null = null;

  protected getActiveTrie(): CommandTrie {
    switch (this.mode) {
      case 'user':        return this.userTrie;
      case 'privileged':  return this.privilegedTrie;
      case 'config':      return this.configTrie;
      case 'config-if':   return this.configIfTrie;
      case 'config-vlan': return this.configVlanTrie;
      case 'config-mst':  return this.configMstTrie;
      case 'config-archive':     return this.configArchiveTrie;
      case 'config-archive-log': return this.configArchiveLogTrie;
      case 'config-line': return this.configLineTrie;
      // Un Catalyst connait les CLI Views tout autant qu'un routeur. Sans
      // ce cas, `parser view NOC` creait la vue et `secret`/`commands`
      // tombaient sur l'arbre UTILISATEUR : on obtenait une vue qui
      // existe, ne peut rien contenir, et dans laquelle on peut entrer.
      case 'config-view': return this.configViewTrie;
      case 'config-acl':  return this.configAclTrie;
      case 'config-std-nacl': return this.configStdNaclTrie;
      case 'config-ext-macl': return this.configExtMaclTrie;
      case 'config-ra-guard': return this.configRaGuardTrie;
      case 'config-mka-policy':
      case 'config-keychain-macsec':
      case 'config-keychain-macsec-key': return this.configMacsecModeTrie;
      case 'config-ext-nacl': return this.configExtNaclTrie;
      case 'config-dhcp': return this.configDhcpTrie;
      case 'config-access-map': return this.configAccessMapTrie;
      case 'config-time-range': return this.configTimeRangeTrie;
      case 'config-radius-server': return this.configRadiusServerTrie;
      case 'config-tacacs-server': return this.configTacacsServerTrie;
      case 'config-aaa-group':     return this.configAaaGroupTrie;
      case 'config-cmap':          return this.configCmapTrie;
      case 'config-router':
      case 'config-router-af':
      case 'config-evpn-evi':
      case 'config-vlan-config':
      case 'config-if-nve':        return this.configRouterTrie;
      case 'config-pmap':          return this.configPmapTrie;
      case 'config-pmap-c':        return this.configPmapClassTrie;
      default:            return this.userTrie;
    }
  }

  protected clearFields(fields: string[]): void {
    for (const f of fields) {
      if (f === 'selectedInterface') this.selectedInterface = null;
      if (f === 'selectedInterfaceRange') { this.selectedInterfaceRange = []; this.interfaceRangeMode = false; }
      if (f === 'selectedVlan') this.selectedVlan = null;
      if (f === 'selectedAcl') { this.selectedAcl = null; this.selectedArpAcl = null; }
      if (f === 'selectedDhcpPool') this.selectedDhcpPool = null;
      if (f === 'selectedAccessMap') this.selectedAccessMap = null;
      if (f === 'selectedRadiusServer') this.selectedRadiusServer = null;
      if (f === 'selectedTacacsServer') this.selectedTacacsServer = null;
      if (f === 'selectedAaaGroup') this.selectedAaaGroup = null;
      if (f === 'selectedClassMap') this.selectedClassMap = null;
      if (f === 'selectedPolicyMap') this.selectedPolicyMap = null;
      if (f === 'selectedPolicyClass') this.selectedPolicyClass = null;
      if (f === 'selectedMkaPolicy') this.selectedMkaPolicy = null;
      if (f === 'selectedRaGuardPolicy') this.selectedRaGuardPolicy = null;
      if (f === 'selectedMacsecChain') this.selectedMacsecChain = null;
      if (f === 'selectedMacsecKey') this.selectedMacsecKey = null;
    }
  }

  // ─── Switch-Specific Command Registration ─────────────────────────

  protected registerDeviceCommands(): void {
    // ── User mode ──

    // ── Privileged mode ──
    this.registerPrivilegedCommands();

    // ── Config mode ──
    this.registerConfigCommands();

    // ── Config-if mode ──
    this.registerConfigIfCommands(this.configIfTrie);

    // ── Spanning Tree (L2, switch-only) ──
    this.registerStpCommands();

    // ── VACL + DAI (switch-only) ──

    this.registerDaiCommands({
      config: this.configTrie, configIf: this.configIfTrie,
      privileged: this.privilegedTrie, user: this.userTrie,
    });
    this.registerPortSecurityCommands();
    this.registerVtpCommands(this.configTrie);
    this.registerUdldCommands({
      config: this.configTrie, configIf: this.configIfTrie,
      privileged: this.privilegedTrie, user: this.userTrie,
    });
    this.registerIgmpSnoopingCommands();
    this.registerPimSnoopingCommands();
    this.registerMonitorSessionCommands({
      config: this.configTrie, configIf: this.configIfTrie,
      privileged: this.privilegedTrie, user: this.userTrie,
    });
    buildNamedStdACLCommands(this.configStdNaclTrie, this.namedAclEditContext());
    buildNamedExtACLCommands(this.configExtNaclTrie, this.namedAclEditContext());
    this.registerL3Commands();
    this.registerShowCompletionKeywords();
  }

  private registerDaiCommands(trie: SwitchTries): void {
    // ── Global ── ip arp inspection vlan <list>
    trie.config.registerGreedy('ip arp inspection vlan', 'Enable DAI on VLAN(s)', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      const vlans = parseVlanList(args.join(''));
      if (vlans === null) return '% Invalid VLAN ID';
      const cfg = this.d()._getArpInspectionConfig();
      for (const v of vlans) cfg.vlans.add(v);
      return '';
    });
    trie.config.registerGreedy('no ip arp inspection vlan', 'Disable DAI on VLAN(s)', (args) => {
      const vlans = parseVlanList(args.join(''));
      if (vlans === null) return '% Invalid VLAN ID';
      const cfg = this.d()._getArpInspectionConfig();
      for (const v of vlans) cfg.vlans.delete(v);
      return '';
    });
    trie.config.registerGreedy('ip arp inspection validate', 'Extra DAI checks', (args) => {
      const cfg = this.d()._getArpInspectionConfig();
      for (const tok of args) {
        const k = tok.toLowerCase();
        if (k === 'src-mac') cfg.validate.srcMac = true;
        else if (k === 'dst-mac') cfg.validate.dstMac = true;
        else if (k === 'ip') cfg.validate.ip = true;
      }
      return '';
    });
    trie.config.registerGreedy('no ip arp inspection validate', 'Clear DAI checks', (args) => {
      const cfg = this.d()._getArpInspectionConfig();
      if (args.length === 0) {
        cfg.validate.srcMac = false; cfg.validate.dstMac = false; cfg.validate.ip = false;
      } else for (const tok of args) {
        const k = tok.toLowerCase();
        if (k === 'src-mac') cfg.validate.srcMac = false;
        else if (k === 'dst-mac') cfg.validate.dstMac = false;
        else if (k === 'ip') cfg.validate.ip = false;
      }
      return '';
    });
    trie.config.registerGreedy('ip arp inspection filter', 'Apply ARP ACL to VLAN(s)', (args) => {
      // ip arp inspection filter <acl> vlan <list> [static]
      const aclName = args[0]; const vlanIdx = args.indexOf('vlan');
      if (!aclName || vlanIdx < 1) return CISCO_ERRORS.INCOMPLETE;
      const list = args[vlanIdx + 1];
      if (!list) return CISCO_ERRORS.INCOMPLETE;
      const isStatic = args[vlanIdx + 2]?.toLowerCase() === 'static';
      const vlans = parseVlanList(list);
      if (vlans === null) return '% Invalid VLAN ID';
      const cfg = this.d()._getArpInspectionConfig();
      for (const v of vlans) cfg.vlanAclFilters.set(v, { aclName, staticMode: isStatic });
      return '';
    });
    trie.config.registerGreedy('errdisable recovery cause arp-inspection',
      'Auto-recover DAI err-disabled ports', () => {
        const cfg = this.d()._getArpInspectionConfig();
        if (cfg.errDisableRecoverySec <= 0) this.d()._setArpRecoverySec(30);
        return '';
      });
    trie.config.registerGreedy('errdisable recovery cause bpduguard',
      'Auto-recover BPDU Guard err-disabled ports', () => {
        const sw = this.d();
        if (sw._getBpduGuardRecoverySec?.() === 0) sw._setBpduGuardRecoverySec?.(30);
        return '';
      });
    trie.config.registerGreedy('errdisable recovery cause psecure-violation',
      'Auto-recover ports err-disabled by port-security', () => {
        if (this.d()._getPsecRecoverySec() <= 0) this.d()._setPsecRecoverySec(30);
        return '';
      });
    trie.config.registerGreedy('no errdisable recovery cause arp-inspection',
      'Stop auto-recovering DAI err-disabled ports', () => {
        this.d()._setArpRecoverySec(0);
        return '';
      });
    trie.config.registerGreedy('no errdisable recovery cause bpduguard',
      'Stop auto-recovering BPDU Guard err-disabled ports', () => {
        this.d()._setBpduGuardRecoverySec?.(0);
        return '';
      });
    trie.config.registerGreedy('no errdisable recovery cause psecure-violation',
      'Stop auto-recovering port-security err-disabled ports', () => {
        this.d()._setPsecRecoverySec(0);
        return '';
      });
    trie.config.registerGreedy('errdisable recovery interval',
      'Auto-recovery interval (sec)', (args) => {
        const n = parseInt(args[0] ?? '', 10);
        if (isNaN(n) || n <= 0) return '';
        // IOS keeps one interval for every cause, not one per cause.
        this.d()._setArpRecoverySec(n);
        this.d().errdisableAgent?.setRecoveryInterval(n);
        const sw = this.d();
        if ((sw._getBpduGuardRecoverySec?.() ?? 0) > 0) sw._setBpduGuardRecoverySec?.(n);
        return '';
      });

    // ── Interface ── trust + limit rate
    trie.configIf.register('ip arp inspection trust', 'Trust port for DAI', () => {
      const cfg = this.d()._getArpInspectionConfig();
      return this.applyToSelectedInterfaces(p => { cfg.trustedPorts.add(p); return ''; });
    });
    trie.configIf.register('no ip arp inspection trust', 'Untrust port for DAI', () => {
      const cfg = this.d()._getArpInspectionConfig();
      return this.applyToSelectedInterfaces(p => { cfg.trustedPorts.delete(p); return ''; });
    });
    trie.configIf.registerGreedy('ip arp inspection limit rate', 'Per-port pps cap', (args) => {
      const r = parseInt(args[0] ?? '', 10);
      if (isNaN(r) || r < 0) return '% Invalid rate value';
      const cfg = this.d()._getArpInspectionConfig();
      return this.applyToSelectedInterfaces(p => { cfg.rateLimits.set(p, r); return ''; });
    });

    // ── Show ──

    // ── clear / recovery ──
    trie.privileged.register('clear ip arp inspection statistics',
      'Reset DAI counters', () => { this.d()._resetArpInspectionStats(); return ''; });
    // Quatre noeuds INTERMEDIAIRES nes de l'enregistrement de chemins
    // plus profonds, donc sans description propre : `?` les offrait nus.
    // Ils n'etaient visibles que depuis l'EXEC d'un Catalyst, que le
    // garde-fou des descriptions ne parcourait pas ; `do ?` les expose
    // desormais depuis la configuration, ou il passe.
    trie.privileged.describeNode('show errdisable', 'Error-disable configuration');
    trie.privileged.describeNode('show queuing', 'Show queueing configuration');
  }

  private bgpEvpnHost(): BgpEvpnHost {
    const bgp = () => this.d().getSwitchBgp();
    const config = () => bgp().engine.getConfig();
    const neighborConfig = (address: string) => {
      let entry = config().neighbors.get(address);
      if (entry === undefined) { entry = { ip: address, activated: false }; config().neighbors.set(address, entry); }
      return entry;
    };
    const converge = (): string => { if (bgp().engine.isEnabled()) bgp().engine.converge(); return ''; };
    const withProcess = (action: () => string): string =>
      this.d().hasSwitchBgp() ? action() : CISCO_ERRORS.INVALID_INPUT;
    return {
      openProcess: (asn) => {
        if (this.d().hasSwitchBgp() && config().asn !== asn) return `BGP is already running; AS is ${config().asn}`;
        if (!this.d().hasSwitchBgp()) bgp().start(asn);
        this.mode = 'config-router';
        return '';
      },
      removeProcess: () => { if (this.d().hasSwitchBgp()) bgp().stop(); return ''; },
      setRouterId: (address) => { config().routerId = address; return converge(); },
      setNeighborRemoteAs: (address, asn) => { neighborConfig(address).remoteAs = asn; return converge(); },
      setNeighborUpdateSource: (address, interfaceName) => {
        const resolved = this.resolveInterfaceName(interfaceName);
        if (!resolved) return CISCO_ERRORS.INVALID_INPUT;
        neighborConfig(address).updateSource = resolved;
        return converge();
      },
      setNeighborShutdown: (address, shutdown) => { neighborConfig(address).shutdown = shutdown; return converge(); },
      removeNeighbor: (address) => { config().neighbors.delete(address); return converge(); },
      openEvpnFamily: () => { this.bgpFamilyVrf = null; this.mode = 'config-router-af'; return ''; },
      openVrfFamily: (vrf) => {
        if (!vrfStoreOf(this.d() as unknown as VrfHost).has(vrf)) return `% VRF ${vrf} is not configured`;
        this.bgpFamilyVrf = vrf;
        this.mode = 'config-router-af';
        return '';
      },
      setVrfAdvertisesEvpn: (on) => {
        if (this.bgpFamilyVrf === null) return '% Invalid input detected at \'^\' marker.';
        this.d().evpnFabric.setVrfAdvertising(this.bgpFamilyVrf, on);
        this.resyncEvpn();
        return '';
      },
      closeEvpnFamily: () => { this.bgpFamilyVrf = null; this.mode = 'config-router'; return ''; },
      activateNeighbor: (address, active) => {
        const entry = neighborConfig(address);
        const changed = entry.evpn !== active;
        entry.evpn = active;
        entry.activated = active || entry.activated;
        if (changed) bgp().engine.renegotiatePeers((ip) => ip === address);
        return converge();
      },
      setRouteReflectorClient: (address, client) => {
        const entry = neighborConfig(address);
        if (client && entry.remoteAs !== config().asn) return CISCO_ERRORS.INVALID_INPUT;
        if ((entry.reflectorClient === true) === client) return '';
        entry.reflectorClient = client;
        bgp().engine.renegotiatePeers((_ip, cfg) => cfg.evpn === true);
        return converge();
      },
      setNextHopUnchanged: (address, paths) => { neighborConfig(address).nextHopUnchanged = paths; return converge(); },
      setRewriteTargetAsn: (on) => { bgp().setRewriteTargetAsn(on); bgp().engine.renegotiatePeers((_ip, cfg) => cfg.evpn === true); return converge(); },
      setClusterId: (id) => { config().clusterId = id; bgp().engine.renegotiatePeers(() => true); return converge(); },
      setRetainRouteTargetAll: (on) => { bgp().setRetainRouteTargetAll(on); return ''; },
      showEvpnSummary: () => this.d().hasSwitchBgp() && (bgp().settle(), true)
        ? bgpSummaryText(bgp().engine as never, (entry) => entry.evpn === true,
          (ip) => bgp().engine.evpnBgpSpeaker()?.receivedCount(ip) ?? 0)
        : '',
      showEvpnRoutes: (routeType) => this.renderEvpnRoutes(routeType),
      showEvpnNeighbors: (address) => withProcess(() => this.renderEvpnNeighbors(address)),
    };
  }

  private evpnFabricRunningConfigLines(sw: CiscoSwitch): string[] {
    const fabric = sw.evpnFabric;
    if (fabric === undefined) return [];
    const lines: string[] = [];
    for (const instance of fabric.instanceList()) {
      lines.push('!', `l2vpn evpn instance ${instance.id} vlan-based`);
      if (instance.encapsulation === 'vxlan') lines.push(' encapsulation vxlan');
    }
    for (const binding of fabric.bindingList()) lines.push('!', `vlan configuration ${binding.vlan}`, ` member evpn-instance ${binding.evi} vni ${binding.vni}`);
    if (fabric.isNveDefined()) {
      lines.push('!', 'interface nve1');
      if (fabric.nveSource() !== null) lines.push(` source-interface ${fabric.nveSource()}`);
      if (fabric.hostReachabilityBgp()) lines.push(' host-reachability protocol bgp');
      for (const member of fabric.memberList()) lines.push(` member vni ${member.vni} ingress-replication`);
      for (const member of fabric.l3MemberList()) lines.push(` member vni ${member.vni} vrf ${member.vrf}`);
    }
    return lines;
  }

  private bgpRunningConfigLines(sw: CiscoSwitch): string[] {
    if (sw.hasSwitchBgp?.() !== true) return [];
    const bgp = sw.getSwitchBgp();
    const config = bgp.engine.getConfig();
    const lines = ['!', `router bgp ${config.asn}`];
    if (config.routerId !== undefined) lines.push(` bgp router-id ${config.routerId}`);
    if (config.clusterId !== undefined) lines.push(` bgp cluster-id ${config.clusterId}`);
    for (const [ip, neighbor] of config.neighbors) {
      if (neighbor.remoteAs !== undefined) lines.push(` neighbor ${ip} remote-as ${neighbor.remoteAs}`);
      if (neighbor.updateSource !== undefined) lines.push(` neighbor ${ip} update-source ${neighbor.updateSource}`);
      if (neighbor.shutdown === true) lines.push(` neighbor ${ip} shutdown`);
    }
    const evpnNeighbors = [...config.neighbors.values()].filter((neighbor) => neighbor.evpn === true);
    if (evpnNeighbors.length > 0 || bgp.retainsAllRouteTargets() || bgp.rewritesTargetAsn()) {
      lines.push(' !', ' address-family l2vpn evpn');
      for (const { ip, reflectorClient, nextHopUnchanged } of evpnNeighbors) {
        lines.push(`  neighbor ${ip} activate`, ...(reflectorClient === true ? [`  neighbor ${ip} route-reflector-client`] : []), ...(nextHopUnchanged === undefined ? [] : [`  neighbor ${ip} next-hop-unchanged${nextHopUnchanged === 'all' ? ' allpaths' : ''}`]));
      }
      if (bgp.retainsAllRouteTargets()) lines.push('  retain route-target all');
      if (bgp.rewritesTargetAsn()) lines.push('  rewrite-evpn-rt-asn');
      lines.push(' exit-address-family');
    }
    for (const vrf of sw.evpnFabric.advertisingVrfList()) lines.push(' !', ` address-family ipv4 vrf ${vrf}`, '  advertise l2vpn evpn', ' exit-address-family');
    return lines;
  }

  private selectedVlanConfiguration: number | null = null;
  private selectedEvpnInstance: number | null = null;

  private evpnFabricHost(): EvpnFabricHost {
    const fabric = () => this.d().evpnFabric;
    return {
      openInstance: (id) => { fabric().ensureInstance(id); this.selectedEvpnInstance = id; this.mode = 'config-evpn-evi'; return ''; },
      removeInstance: (id) => { fabric().removeInstance(id); return ''; },
      setEncapsulationVxlan: () => {
        if (this.selectedEvpnInstance !== null) fabric().ensureInstance(this.selectedEvpnInstance).encapsulation = 'vxlan';
        return '';
      },
      openVlanConfiguration: (vlan) => { this.selectedVlanConfiguration = vlan; this.mode = 'config-vlan-config'; return ''; },
      bindEvpnInstance: (evi, vni) => {
        if (!fabric().hasInstance(evi)) return `% EVPN instance ${evi} is not configured`;
        if (this.selectedVlanConfiguration !== null) fabric().bind(this.selectedVlanConfiguration, evi, vni);
        this.resyncEvpn();
        return '';
      },
      unbindEvpnInstance: () => { if (this.selectedVlanConfiguration !== null) fabric().unbind(this.selectedVlanConfiguration); this.resyncEvpn(); return ''; },
      openNve: () => { fabric().defineNve(); this.mode = 'config-if-nve'; return ''; },
      removeNve: () => { fabric().removeNve(); this.resyncEvpn(); return ''; },
      setNveSource: (interfaceName) => {
        const typed = interfaceName.replace(/\s+/g, '').toLowerCase();
        const resolved = this.d().l3AddressPorts().map(([name]) => name).find((name) => name.toLowerCase() === typed) ?? this.resolveInterfaceName(interfaceName);
        if (!resolved) return CISCO_ERRORS.INVALID_INPUT;
        fabric().setNveSource(resolved);
        this.resyncEvpn();
        return '';
      },
      setHostReachabilityBgp: (on) => { fabric().setHostReachabilityBgp(on); this.resyncEvpn(); return ''; },
      addNveMember: (vni) => { fabric().addMember(vni); this.resyncEvpn(); return ''; },
      addNveVrfMember: (vni, vrf) => {
        if (!vrfStoreOf(this.d() as unknown as VrfHost).has(vrf)) return `% VRF ${vrf} is not configured`;
        fabric().addL3Member(vni, vrf); this.resyncEvpn(); return '';
      },
      removeNveVrfMember: (vni) => { fabric().removeL3Member(vni); this.resyncEvpn(); return ''; },
      removeNveMember: (vni) => { fabric().removeMember(vni); this.resyncEvpn(); return ''; },
      showNveVni: () => this.renderNveVni(),
      showNvePeers: () => this.renderNvePeers(),
      showNveInterface: (detail) => this.renderNveInterface(detail),
    };
  }

  private bgpFamilyVrf: string | null = null;

  private resyncEvpn(): void {
    this.d().markOverlayDirty?.();
    if (this.d().hasSwitchBgp()) this.d().getSwitchBgp().resyncEvpn();
  }

  private renderNveInterface(detail: boolean): string {
    const fabric = this.d().evpnFabric;
    if (!fabric.isNveDefined()) return '';
    const address = this.d().evpnVtepAddress();
    const source = fabric.nveSource();
    const lines = [
      `Interface: nve1, State: Admin Up, Oper ${address === null ? 'Down' : 'Up'}`,
      'Encapsulation: Vxlan',
      `source-interface: ${source ?? 'not configured'}${address === null ? '' : ` (primary:${address} vrf:0)`}`,
    ];
    if (detail) lines.push('Pkts In   Bytes In   Pkts Out  Bytes Out', '0         0          0         0');
    return lines.join('\n');
  }

  private renderNveVni(): string {
    const fabric = this.d().evpnFabric;
    if (!fabric.isNveDefined()) return '';
    const up = this.d().evpnVtepAddress() !== null;
    const rows = ['Interface  VNI        Multicast-group VNI state  Mode  VLAN  cfg vrf'];
    for (const binding of fabric.bindingList()) {
      if (!fabric.memberList().some((member) => member.vni === binding.vni)) continue;
      rows.push(`${'nve1'.padEnd(11)}${String(binding.vni).padEnd(11)}${'N/A'.padEnd(16)}${(up ? 'Up' : 'Down').padEnd(11)}${'L2CP'.padEnd(6)}${String(binding.vlan).padEnd(6)}${'CLI'.padEnd(4)}N/A`);
    }
    return rows.join('\n');
  }

  private renderNvePeers(): string {
    if (!this.d().hasSwitchBgp()) return '';
    const bgp = this.d().getSwitchBgp();
    bgp.settle();
    const fabric = this.d().evpnFabric;
    const rows = ['Interface  VNI        Type Peer-IP          RMAC/Num_RTs   eVNI     state flags UP time'];
    for (const remote of bgp.evpnRoutes()) {
      if (remote.route.routeType !== 3 || !remote.imported) continue;
      const binding = fabric.bindingList().find((candidate) => remote.routeTargets.includes(fabric.routeTargetOf(bgp.engine.asn, candidate.evi)));
      if (binding === undefined) continue;
      rows.push(`${'nve1'.padEnd(11)}${String(binding.vni).padEnd(11)}${'L2CP'.padEnd(5)}${remote.route.originatorIp.padEnd(17)}${'1'.padEnd(15)}${String(binding.vni).padEnd(9)}${'UP'.padEnd(6)}${'N/A'.padEnd(6)}N/A`);
    }
    return rows.join('\n');
  }

  private renderEvpnRoutes(routeType: number | null): string {
    if (!this.d().hasSwitchBgp()) return '';
    const bgp = this.d().getSwitchBgp();
    bgp.settle();
    const rows = [
      ...bgp.localEvpn().map((local) => ({ route: local.route, nextHop: '0.0.0.0', origin: 'local' })),
      ...bgp.evpnRoutes().map((remote) => ({ route: remote.route, nextHop: remote.nextHop, origin: remote.peerIp })),
    ].filter((row) => routeType === null || row.route.routeType === routeType);
    if (rows.length === 0) return '';
    const lines = [
      `BGP table version is ${rows.length}, local router ID is ${bgp.engine.getRouterId()}`,
      'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,',
      '              r RIB-failure, S Stale, m multipath, b backup-path, f RT-Filter,',
      '              x best-external, a additional-path, c RIB-compressed,',
      '              t secondary path, L long-lived-stale,',
      'Origin codes: i - IGP, e - EGP, ? - incomplete',
      'RPKI validation codes: V valid, I invalid, N Not found',
      '',
      '     Network          Next Hop            Metric LocPrf Weight Path',
    ];
    for (const row of rows) {
      const route = row.route;
      const text = route.routeType === 2
        ? `[2][${route.rd}][${route.esi.replace(/:/g, '')}][${route.ethernetTag}][48][${route.mac}][${route.ip === undefined ? 0 : 32}][${route.ip ?? ''}]/${route.ip === undefined ? 20 : 24}`
        : route.routeType === 3
          ? `[3][${route.rd}][${route.ethernetTag}][32][${route.originatorIp}]/17`
          : `[5][${route.rd}][${route.ethernetTag}][${route.prefixLength}][${route.network}]/17`;
      lines.push(` *>i  ${text}`, `                    ${row.nextHop.padEnd(20)}`);
    }
    return lines.join('\n');
  }

  private renderEvpnNeighbors(address: string | null): string {
    const bgp = this.d().getSwitchBgp();
    bgp.settle();
    const lines: string[] = [];
    for (const view of bgp.engine.getNeighbors()) {
      if (address !== null && view.id !== address) continue;
      const cfg = bgp.engine.hasNeighbor(view.id);
      if (cfg?.evpn !== true) continue;
      lines.push(`BGP neighbor is ${view.id}, remote AS ${cfg.remoteAs ?? 0}, ${cfg.remoteAs === bgp.engine.asn ? 'internal' : 'external'} link`,
        `  BGP state = ${view.state}`, '  For address family: L2VPN E-VPN',
        `  Prefixes received ${bgp.engine.evpnBgpSpeaker()?.receivedCount(view.id) ?? 0}`);
    }
    return lines.join('\n');
  }

  private qosSpecs(): CommandSpec[] {
    const context = this.identitySubmodeContext();
    const security = () => getSecurityConfig(this.d());
    const host: MapHost = {
      ouvrirClassMap: (nom, _sorte, matchAll) => {
        security().ensureClassMap(nom, 'qos', matchAll);
        this.selectedClassMap = nom;
        this.mode = 'config-cmap';
        return '';
      },
      retirerClassMap: (nom) => { security().removeClassMap(nom); return ''; },
      ouvrirPolicyMap: (nom) => {
        security().ensurePolicyMap(nom, 'qos');
        this.selectedPolicyMap = nom;
        this.mode = 'config-pmap';
        return '';
      },
      retirerPolicyMap: (nom) => { security().removePolicyMap(nom); return ''; },
    };
    const notFirewall = (spec: CommandSpec): boolean =>
      !spec.id.includes('inspect') && !['drop', 'pass', 'compression', 'fair-queue'].includes(String(spec.path[0]));
    const shows = new Set(['show policy-map', 'show class-map']);
    const ports = (): string[] => this.selectedInterfaceRange.length > 0
      ? this.selectedInterfaceRange : this.selectedInterface === null ? [] : [this.selectedInterface];
    const attach = (direction: string, policy: string | null, name?: string): string => {
      if (policy !== null && !security().policyMaps.has(policy)) return `Policy map ${policy} not configured`;
      for (const port of ports()) {
        const target = this.d().getPort(port);
        if (direction === 'input') target?.setInputServicePolicy(policy);
        else target?.setOutputServicePolicy(policy);
        if (direction === 'input' && policy === null) this.d().getServicePolicyPolicer().reset(port);
      }
      return name === undefined ? '' : '';
    };
    const direction: ArgumentSpec = {
      name: 'direction', type: 'ENUM', description: 'Policy direction',
      values: [
        { keyword: 'input', description: 'Assign policy-map to the input of an interface' },
        { keyword: 'output', description: 'Assign policy-map to the output of an interface' },
      ],
    };
    const interfaceSpecs: CommandSpec[] = [{
      id: 'if-service-policy', modes: ['config-if'], minPrivilege: 15,
      path: ['service-policy', direction, { name: 'policy', type: 'WORD', description: 'Policy-map name' }],
      description: 'Attach a policy map to an input or output of an interface',
      undoDescription: 'Detach a policy map from an interface',
      run: (_session, args) => attach(args.direction, args.policy),
      undo: (_session, args) => attach(args.direction, null),
    }, {
      id: 'show-policy-map-interface', modes: ['user', 'privileged'], minPrivilege: 1,
      path: ['show', 'policy-map', 'interface', { name: 'interface', type: 'REST', optional: true, description: 'Interface the policy map is attached to' }],
      description: 'Display the policy maps attached to an interface',
      run: (_session, args) => this.renderServicePolicyInterface(args.interface ?? ''),
    }];
    return [
      ...interfaceSpecs,
      ...mapSpecs(() => host).filter(notFirewall),
      ...classMapSubmodeSpecs(context),
      ...policyMapSubmodeSpecs(context).filter(notFirewall),
      ...policyClassSubmodeSpecs(context).filter(notFirewall),
      ...securityShowSpecs(() => this.d() as unknown as Router).filter((spec) => shows.has(spec.path.filter((word): word is string => typeof word === 'string').join(' '))),
    ];
  }

  private renderServicePolicyInterface(typed: string): string {
    const wanted = typed.trim() === '' ? null : this.resolveInterfaceName(typed.trim());
    const lines: string[] = [];
    for (const portName of this.d().getPortNames()) {
      if (wanted !== null && portName !== wanted) continue;
      const port = this.d().getPort(portName);
      const policyName = port?.getInputServicePolicy() ?? null;
      const outputName = port?.getOutputServicePolicy() ?? null;
      if (policyName === null && outputName === null) continue;
      lines.push(` ${ciscoShortInterfaceName(portName)}`, '');
      if (outputName !== null) lines.push(`  Service-policy output: ${outputName}`, '');
      if (policyName === null) continue;
      lines.push(...servicePolicyInputLines(getSecurityConfig(this.d()), this.d().getServicePolicyPolicer(), portName, policyName));
      lines.push('');
    }
    return lines.join('\n');
  }

  private vlanAccessMapHost(): VlanAccessMapHost {
    const regle = () => {
      if (!this.selectedAccessMap) return null;
      return this.d().setVlanAccessMapRule(
        this.selectedAccessMap.name, this.selectedAccessMap.seq);
    };
    const champ = (famille: 'ip' | 'mac') =>
      (famille === 'ip' ? 'matchIpAcls' : 'matchMacAcls') as
        'matchIpAcls' | 'matchMacAcls';
    return {
      poserAction: (action) => {
        const r = regle();
        if (r) r.action = action;
        return '';
      },
      ajouterListes: (famille, noms) => {
        const r = regle();
        if (r) r[champ(famille)] = [...(r[champ(famille)] ?? []), ...noms];
        return '';
      },
      retirerListes: (famille, noms) => {
        const r = regle();
        if (!r) return '';
        const restantes = (r[champ(famille)] ?? []).filter((n) => !noms.includes(n));
        if (restantes.length === 0) delete r[champ(famille)];
        else r[champ(famille)] = restantes;
        return '';
      },
    };
  }

  private arpAclHost(): ArpAclHost {
    const listeCourante = () => {
      if (!this.selectedArpAcl) return null;
      return this.d()._getArpAccessLists().get(this.selectedArpAcl) ?? null;
    };
    return {
      ouvrirListe: (nom) => {
        const map = this.d()._getArpAccessLists();
        if (!map.has(nom)) map.set(nom, { name: nom, entries: [] });
        this.selectedArpAcl = nom;
        this.selectedAcl = null;
        return '';
      },
      ajouterEntree: (action, senderIp, senderMac, ligne) => {
        const acl = listeCourante();
        if (!acl) return '';
        acl.entries.push({ action, senderIp, senderMac: senderMac === null ? null : new MACAddress(senderMac).toString().toLowerCase(), raw: ligne });
        return '';
      },
      retirerEntree: (ligne) => {
        const acl = listeCourante();
        if (!acl) return '';
        const index = acl.entries.findIndex((e) => e.raw === ligne);
        if (index >= 0) acl.entries.splice(index, 1);
        return '';
      },
    };
  }

  private registerPortSecurityCommands(): void {
    this.registerPortSecurityOn(this.configIfTrie);
    this.registerSviAddressingCommands();
  }

  private registerPortSecurityOn(trie: CommandTrie): void {
    const parseMac = (s: string): MACAddress | null => {
      try { return new MACAddress(s); } catch { return null; }
    };

    // ── enable / disable ──
    trie.register('switchport port-security', 'Enable port-security', () =>
      this.applyToSelectedInterfaces(p => {
        const port = this.d().getPort(p); if (port) port.getPortSecurity().enable();
        return '';
      }));
    trie.register('no switchport port-security', 'Disable port-security', () =>
      this.applyToSelectedInterfaces(p => {
        const port = this.d().getPort(p); if (port) port.getPortSecurity().disable();
        return '';
      }));

    // ── maximum ──
    trie.registerGreedy('switchport port-security maximum',
      'Max secure MAC addresses', (args) => {
        const n = parseInt(args[0] ?? '', 10);
        if (isNaN(n) || n < 1) return '% Invalid maximum value';
        return this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p); if (port) port.getPortSecurity().setMaxMACAddresses(n);
          return '';
        });
      });

    // ── violation mode ──
    trie.registerGreedy('switchport port-security violation',
      'Violation mode', (args) => {
        const m = (args[0] ?? '').toLowerCase();
        if (m !== 'shutdown' && m !== 'restrict' && m !== 'protect') return '% Invalid mode';
        return this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p);
          if (port) port.getPortSecurity().setViolationMode(m as 'shutdown' | 'restrict' | 'protect');
          return '';
        });
      });

    // ── mac-address (static + sticky toggle + sticky <mac>) ──
    trie.registerGreedy('switchport port-security mac-address',
      'Configure secure MAC', (args) => {
        if (args.length === 0) return CISCO_ERRORS.INCOMPLETE;
        if (args[0].toLowerCase() === 'sticky') {
          if (args.length === 1) {
            return this.applyToSelectedInterfaces(p => {
              const port = this.d().getPort(p); if (port) port.getPortSecurity().enableSticky();
              return '';
            });
          }
          const mac = parseMac(args[1]); if (!mac) return `% Invalid MAC "${args[1]}"`;
          return this.applyToSelectedInterfaces(p => {
            const port = this.d().getPort(p); if (port) port.getPortSecurity().addStickyMAC(mac, this.d().getSwitchportConfig(p)?.accessVlan);
            return '';
          });
        }
        const mac = parseMac(args[0]); if (!mac) return `% Invalid MAC "${args[0]}"`;
        return this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p); if (port) port.getPortSecurity().addStaticMAC(mac, this.d().getSwitchportConfig(p)?.accessVlan);
          return '';
        });
      });
    trie.registerGreedy('no switchport port-security mac-address',
      'Remove secure MAC', (args) => {
        if (args.length === 0) return CISCO_ERRORS.INCOMPLETE;
        if (args[0].toLowerCase() === 'sticky' && args.length === 1) {
          return this.applyToSelectedInterfaces(p => {
            const port = this.d().getPort(p); if (port) port.getPortSecurity().disableSticky();
            return '';
          });
        }
        const target = args[args.length - 1];
        const mac = parseMac(target); if (!mac) return `% Invalid MAC "${target}"`;
        return this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p); if (port) port.getPortSecurity().removeMAC(mac);
          return '';
        });
      });

    // ── aging ──
    trie.registerGreedy('switchport port-security aging time',
      'Aging window (minutes)', (args) => {
        const n = parseInt(args[0] ?? '', 10);
        if (isNaN(n) || n < 0) return '% Invalid aging time';
        return this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p); if (port) port.getPortSecurity().setAgingTimeMin(n);
          return '';
        });
      });
    trie.registerGreedy('switchport port-security aging type',
      'Aging strategy', (args) => {
        const t = (args[0] ?? '').toLowerCase();
        if (t !== 'absolute' && t !== 'inactivity') return '% Invalid aging type';
        return this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p); if (port) port.getPortSecurity().setAgingType(t as 'absolute' | 'inactivity');
          return '';
        });
      });
    trie.register('switchport port-security aging static',
      'Apply aging to static entries', () =>
        this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p); if (port) port.getPortSecurity().setAgingStatic(true);
          return '';
        }));
    trie.register('no switchport port-security aging static',
      'Exempt static entries from aging', () =>
        this.applyToSelectedInterfaces(p => {
          const port = this.d().getPort(p); if (port) port.getPortSecurity().setAgingStatic(false);
          return '';
        }));

  }

  private registerSviAddressingCommands(): void {
    // ── SVI (management Vlan interface) L3 addressing ──
    // L2-only switch: physical ports cannot hold an IP. A management SVI
    // (interface Vlan N) may, mirroring a real Layer-2 switch.

    // La PACL — `ip access-group` sur un port du commutateur — était
    // REFUSÉE, alors que le plan de données la lit depuis toujours
    // (`Switch.portAclPermits` interroge `getVaclEngine()` à chaque
    // trame) : le moteur, la liaison et le filtrage existaient, il
    // manquait la commande qui les relie.


    this.privilegedTrie.describeNode('clear port-security', 'Clear secure MAC entries');
    // `describeNode` sort en silence sur un noeud absent : l'appel doit
    // SUIVRE l'enregistrement qui cree le noeud intermediaire.
  }

  private clearPortSecurity(genre: string, iface: string | null): string {
    const portFilter = iface === null ? null : this.resolveInterfaceName(iface);
    if (iface !== null && portFilter === null) {
      throw new CliInvalidInput({ token: iface });
    }
    for (const [name, p] of this.d()._getPortsInternal()) {
      if (portFilter && name !== portFilter) continue;
      const sec = p.getPortSecurity();
      if (genre === 'all') sec.clearAll();
      else if (genre === 'dynamic') sec.clearDynamic();
      else if (genre === 'sticky') sec.clearSticky();
      else if (genre === 'configured') { sec.clearSticky(); sec.clearDynamic(); }
    }
    return '';
  }

  // ─── Port-Security Display ────────────────────────────────────────

  private renderPortSecurityLines(port: import('../../hardware/Port').Port): string[] {
    const sec = port.getPortSecurity();
    if (!sec.isEnabled()) return [];
    const out: string[] = ['switchport port-security'];
    if (sec.getMaxMACAddresses() !== 1) {
      out.push(`switchport port-security maximum ${sec.getMaxMACAddresses()}`);
    }
    if (sec.getViolationMode() !== 'shutdown') {
      out.push(`switchport port-security violation ${sec.getViolationMode()}`);
    }
    if (sec.isStickyEnabled()) {
      out.push('switchport port-security mac-address sticky');
    }
    for (const e of sec.getEntries()) {
      if (e.type === 'sticky') {
        out.push(`switchport port-security mac-address sticky ${this.formatMacCisco(e.mac)}`);
      } else if (e.type === 'static') {
        out.push(`switchport port-security mac-address ${this.formatMacCisco(e.mac)}`);
      }
    }
    if (sec.getAgingTimeMin() > 0) {
      out.push(`switchport port-security aging time ${sec.getAgingTimeMin()}`);
    }
    if (sec.getAgingType() !== 'absolute') {
      out.push(`switchport port-security aging type ${sec.getAgingType()}`);
    }
    if (sec.getAgingStatic()) out.push('switchport port-security aging static');
    return out;
  }

  private dtpAdminLabel(m: import('../../dtp/types').DtpAdminMode): string {
    switch (m) {
      case 'access': return 'ACCESS';
      case 'trunk': return 'TRUNK';
      case 'dynamic-auto': return 'DYN-AUTO';
      case 'dynamic-desirable': return 'DYN-DESIRABLE';
    }
  }

  private nonegotiateConflict(portName: string): string {
    return `Command rejected: Conflict between 'nonegotiate' and 'dynamic' status on this interface: ${this.abbreviateInterface(portName)}`;
  }

  private setDynamicMode(portName: string, mode: 'dynamic-auto' | 'dynamic-desirable'): string {
    const dtp = this.requireDtp();
    if (dtp.isNonegotiate(portName)) return this.nonegotiateConflict(portName);
    dtp.setAdminMode(portName, mode);
    return '';
  }

  private formatMacCisco(mac: MACAddress): string {
    return mac.toCiscoString();
  }

  private showPortSecurityOverview(sw: CiscoSwitch): string {
    const rule = '-'.repeat(75);
    const lines = [
      'Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action',
      '                (Count)       (Count)          (Count)',
      rule,
    ];
    let totalAddresses = 0;
    for (const [name, port] of sw._getPortsInternal()) {
      const sec = port.getPortSecurity();
      if (!sec.isEnabled()) continue;
      lines.push(
        this.abbreviateInterface(name).padStart(11)
        + String(sec.getMaxMACAddresses()).padStart(15)
        + String(sec.getEntries().length).padStart(13)
        + String(sec.getViolationCount()).padStart(19)
        + capitalised(sec.getViolationMode()).padStart(17),
      );
      totalAddresses += sec.getEntries().length;
    }
    lines.push(
      rule,
      '',
      `Total Addresses in System: ${totalAddresses}`,
    );
    return lines.join('\n');
  }

  private showPortSecurityInterface(sw: CiscoSwitch, ifaceArg: string): string {
    const name = this.resolveInterfaceName(ifaceArg) ?? ifaceArg;
    const port = sw.getPort(name);
    if (!port) return `% Invalid interface "${ifaceArg}"`;
    const sec = port.getPortSecurity();
    const errd = sw._getPsecErrDisabledPorts().has(name);
    const lastSource = sec.getLastSource();
    const status = !sec.isEnabled() ? 'Disabled' :
                   errd ? 'Secure-shutdown' :
                   port.getIsUp() ? 'Secure-up' : 'Secure-down';
    return [
      `Port Security              : ${sec.isEnabled() ? 'Enabled' : 'Disabled'}`,
      `Port Status                : ${status}`,
      `Violation Mode             : ${capitalised(sec.getViolationMode())}`,
      `Aging Time                 : ${sec.getAgingTimeMin()} mins`,
      `Aging Type                 : ${capitalised(sec.getAgingType())}`,
      `SecureStatic Address Aging : ${sec.getAgingStatic() ? 'Enabled' : 'Disabled'}`,
      `Maximum MAC Addresses      : ${sec.getMaxMACAddresses()}`,
      `Total MAC Addresses        : ${sec.getEntries().length}`,
      `Configured MAC Addresses   : ${sec.getEntries().filter(e => e.type === 'static').length}`,
      `Sticky MAC Addresses       : ${sec.getEntries().filter(e => e.type === 'sticky').length}`,
      `Last Source Address:Vlan   : ${lastSource === null ? '0000.0000.0000:0' : `${this.formatMacCisco(lastSource.mac)}:${lastSource.vlan}`}`,
      `Security Violation Count   : ${sec.getViolationCount()}`,
    ].join('\n');
  }

  private showPortSecurityAddress(sw: CiscoSwitch): string {
    const rows: SecureMacRow[] = [];
    for (const [name, port] of sw._getPortsInternal()) {
      const sec = port.getPortSecurity();
      if (!sec.isEnabled()) continue;
      for (const e of sec.getEntries()) {
        rows.push({
          vlan: e.vlan,
          mac: this.formatMacCisco(e.mac),
          type: e.type === 'static' ? 'SecureConfigured' : e.type === 'sticky' ? 'SecureSticky' : 'SecureDynamic',
          port: this.abbreviateInterface(name),
          age: sec.getAgingTimeMin() > 0 ? `${sec.getAgingTimeMin()}m` : '-',
        });
      }
    }
    const lines = [
      '          Secure Mac Address Table',
      '------------------------------------------------------------------------',
      ...renderTable(rows, SECURE_MAC_COLUMNS, MAC_TABLE_STYLE),
    ];
    const n = rows.length;
    lines.push('');
    lines.push(`Total Addresses: ${n}`);
    return lines.join('\n');
  }

  private registerVtpCommands(trie: CommandTrie): void {
    trie.registerGreedy('vtp domain', 'Set VTP domain', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      this.requireVtp().setDomain(args[0]);
      return '';
    });
    trie.registerGreedy('vtp mode', 'Set VTP mode', (args) => {
      const m = (args[0] ?? '').toLowerCase();
      if (m !== 'server' && m !== 'client' && m !== 'transparent' && m !== 'off') {
        return '% Invalid VTP mode';
      }
      this.requireVtp().setMode(m);
      return '';
    });
    trie.registerGreedy('vtp password', 'Set VTP password', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      this.requireVtp().setPassword(args[0]);
      return '';
    });
    trie.registerGreedy('vtp version', 'Set VTP version', (args) => {
      const v = parseInt(args[0] ?? '', 10);
      if (v !== 1 && v !== 2 && v !== 3) return '% Invalid VTP version';
      this.requireVtp().setVersion(v as 1 | 2 | 3);
      return '';
    });
    trie.register('vtp pruning', 'Enable VTP pruning', () => {
      this.requireVtp().setPruning(true);
      return '';
    });
    trie.register('no vtp pruning', 'Disable VTP pruning', () => {
      this.requireVtp().setPruning(false);
      return '';
    });

  }

  private registerUdldCommands(trie: SwitchTries): void {
    trie.configIf.registerGreedy('udld port', 'UDLD per-port configuration', (args) => {
      const m = (args[0] ?? '').toLowerCase();
      if (m !== '' && m !== 'aggressive') throw new CliInvalidInput({ token: args[0] });

      const mode = m === 'aggressive' ? 'aggressive' : 'normal';
      for (const p of this.selectedPortsForConfigIf()) {
        this.requireUdld().setPortMode(p, mode);
      }
      return '';
    });
    trie.configIf.register('no udld port', 'Disable UDLD on this port', () => {
      const ports = this.selectedPortsForConfigIf();
      for (const p of ports) this.requireUdld().setPortMode(p, 'disabled');
      return '';
    });
    for (const t of [trie.user, trie.privileged]) {
      t.registerGreedy('show udld', 'Display UDLD state', (args) => {
        const agent = this.requireUdld();
        const target = args[0];
        if (args[1] !== undefined) throw new CliInvalidInput({ token: args[1] });
        let ports = agent.listPorts();
        if (target !== undefined) {
          const nom = this.resolvePortName(target);
          if (nom === null) throw new CliInvalidInput({ token: target });
          ports = ports.filter((p) => p.port === nom);
        }
        if (ports.length === 0) return '';
        const lines: string[] = [];
        for (const rt of ports) {
          lines.push(`Interface ${rt.port}`);
          lines.push(`---`);
          lines.push(`Port enable administrative configuration setting: ${rt.mode === 'disabled' ? 'Disabled' : 'Enabled'}`);
          lines.push(`Port enable operational state: ${rt.mode === 'disabled' ? 'Disabled' : 'Enabled / in ' + rt.mode + ' mode'}`);
          lines.push(`Current bidirectional state: ${rt.state === 'bidirectional' ? 'Bidirectional' : rt.state}`);
          lines.push(`Current operational state: ${rt.state}`);
          const neighbors = agent.getNeighborsFor(rt.port);
          lines.push(`Message interval: ${agent.getConfig().helloIntervalSec}`);
          lines.push(`Time out interval: ${agent.getConfig().messageTimeoutSec}`);
          for (const n of neighbors) {
            lines.push(`Entry 1`);
            lines.push(`Expiration time: ${agent.getConfig().messageTimeoutSec}`);
            lines.push(`Device ID: ${n.remoteDeviceId}`);
            lines.push(`Current neighbor state: ${rt.state}`);
            lines.push(`Device name: ${n.remoteHostname}`);
            lines.push(`Port ID: ${n.remotePortId}`);
            lines.push(`Neighbor echo 1 device: ${n.echo[0]?.deviceId ?? 'none'}`);
            lines.push(`Neighbor echo 1 port: ${n.echo[0]?.portId ?? 'none'}`);
            lines.push(`Message interval: ${n.helloIntervalSec}`);
          }
        }
        return lines.join('\n');
      });
    }
  }

  /** `ip igmp snooping vlan <n> mrouter interface <port>`. */
  private applyStaticMrouter(vlan: number, rest: string[], on: boolean): string {
    const idx = rest.findIndex(s => s.toLowerCase() === 'interface');
    const spec = idx >= 0 ? rest.slice(idx + 1).join(' ') : rest.join(' ');
    if (!spec) return CISCO_ERRORS.INCOMPLETE;
    const port = this.resolvePortName(spec);
    if (!port) return `% Invalid interface ${spec}`;
    this.requireIgmpSnooping().setStaticRouterPort(vlan, port, on);
    return '';
  }

  /**
   * `ip igmp snooping [vlan <n>] querier [address <ip> | query-interval <s>]`.
   * A bare `querier` toggles the role; the sub-keywords only ever set
   * parameters, so `no ... querier address` clears the address rather than
   * disabling the querier — same as IOS.
   */
  private applySnoopingQuerier(vlan: number | null, rest: string[], on: boolean): string {
    const agent = this.requireIgmpSnooping();
    const kw = rest[0];
    if (kw === 'address') {
      agent.setQuerierAddress(on ? rest[1] : null);
      return '';
    }
    if (kw === 'query-interval') {
      agent.setQuerierInterval(on ? parseInt(rest[1] ?? '', 10) : 60);
      return '';
    }
    if (kw !== undefined) return CISCO_ERRORS.INVALID_INPUT;
    agent.setQuerierEnabled(vlan, on);
    return '';
  }

  /** `[no] ip pim snooping [vlan <n>]` — global or per-VLAN. */
  private applyPimSnooping(args: string[], on: boolean): string {
    const agent = this.requirePimSnooping();
    const a = args.map(s => s.toLowerCase());
    if (a.length === 0) { agent.setEnabled(on); return ''; }
    if (a[0] !== 'vlan') throw new CliInvalidInput({ token: args[0] });
    if (a[1] === undefined) throw new CliIncomplete();

    const vlan = parseVlanId(a[1]);
    if (vlan === null) throw new CliInvalidInput({ token: args[1] });
    if (a[2] !== undefined) throw new CliInvalidInput({ token: args[2] });

    agent.setVlanEnabled(vlan, on);
    return '';
  }

  private showPimSnooping(args: string[]): string {
    const agent = this.requirePimSnooping();
    const cfg = agent.getConfig();
    if (args.includes('neighbor')) {
      const rows = ['Vlan      Neighbor            Port', '----      --------            ----'];
      for (const v of agent.listVlans()) {
        for (const n of v.neighbors.values()) {
          rows.push(`${padToWidth(String(v.vlan), 10)}${padToWidth(n.neighborIp, 20)}${n.port}`);
        }
      }
      return rows.join('\n');
    }
    if (args.includes('group')) {
      const rows = ['Vlan      Group               Port List', '----      -----               ---------'];
      for (const { vlan, group } of agent.listGroups()) {
        rows.push(`${padToWidth(String(vlan), 10)}${padToWidth(group.groupAddress, 20)}${[...group.members.keys()].join(', ')}`);
      }
      return rows.join('\n');
    }
    const lines: string[] = [];
    lines.push('Global runtime status: ' + (cfg.enabled ? 'enabled' : 'disabled'));
    lines.push('');
    for (const v of agent.listVlans()) {
      lines.push(`Vlan ${v.vlan}`);
      lines.push(`--------`);
      lines.push(` PIM snooping                : ${cfg.enabled && v.enabled ? 'Enabled' : 'Disabled'}`);
      lines.push(` PIMv2 Hello messages        : ${v.neighbors.size} neighbor(s)`);
      lines.push(` Number of user enabled ports: ${v.routerPorts.size}`);
      lines.push(` Number of groups            : ${v.groups.size}`);
    }
    return lines.join('\n');
  }

  private registerPimSnoopingCommands(): void {
  }

  private applyIgmpSnooping(args: string[], on: boolean): string {
    const agent = this.requireIgmpSnooping();
    const a = args.map(s => s.toLowerCase());
    if (a.length === 0) { agent.setEnabled(on); return ''; }
    if (a[0] === 'querier') return this.applySnoopingQuerier(null, a.slice(1), on);
    if (a[0] !== 'vlan') throw new CliInvalidInput({ token: args[0] });
    if (a[1] === undefined) throw new CliIncomplete();

    const vlan = parseVlanId(a[1]);
    if (vlan === null) throw new CliInvalidInput({ token: args[1] });
    if (a[2] === 'immediate-leave') { agent.setImmediateLeave(vlan, on); return ''; }
    if (a[2] === 'mrouter') return this.applyStaticMrouter(vlan, args.slice(3), on);
    if (a[2] === 'querier') return this.applySnoopingQuerier(vlan, a.slice(3), on);
    if (a[2] !== undefined) throw new CliInvalidInput({ token: args[2] });

    agent.setVlanEnabled(vlan, on);
    return '';
  }

  private registerIgmpSnoopingCommands(): void {
  }

  private snoopingViewHost(): SnoopingViewHost {
    return {
      igmpSnoopingGlobal: (vlan) =>
        this.showIgmpSnoopingGlobal(vlan === undefined ? [] : [vlan]),
      igmpSnoopingGroups: (vlan) =>
        this.showIgmpSnoopingGroups(vlan === undefined ? [] : ['vlan', vlan]),
      igmpSnoopingMrouter: () => this.showIgmpSnoopingMrouter(),
      igmpSnoopingQuerier: () => this.showIgmpSnoopingQuerier(),
      pimSnooping: (words) => this.showPimSnooping(words.map((s) => s.toLowerCase())),
    };
  }

  /** L'en-tete que les trois vues globales partagent. */
  private igmpSnoopingHeader(): string[] {
    const cfg = this.requireIgmpSnooping().getConfig();
    return [
      'Global IGMP Snooping configuration:',
      '-----------------------------------------',
      `IGMP snooping              : ${cfg.enabled ? 'Enabled' : 'Disabled'}`,
      'IGMPv3 snooping            : Disabled',
      'Report suppression         : Enabled',
      'TCN solicit query          : Disabled',
      'Robustness variable        : 2',
      'Last member query count    : 2',
      'Last member query interval : 1000',
    ];
  }

  private showIgmpSnoopingGroups(args: readonly string[]): string {
    const agent = this.requireIgmpSnooping();
    const vi = args.indexOf('vlan');
    const filtre = vi >= 0 ? parseVlanId(args[vi + 1]) ?? undefined : undefined;
    const rows = ['Vlan      Group               Type    Version  Port List'];
    for (const { vlan, group } of agent.listGroups(filtre)) {
      const ports = Array.from(group.members.keys()).join(', ');
      rows.push(
        `${padToWidth(String(vlan), 10)}${padToWidth(group.groupAddress, 20)}igmp    v2       ${ports}`);
    }
    return rows.join('\n');
  }

  private showIgmpSnoopingMrouter(): string {
    const agent = this.requireIgmpSnooping();
    const rows = ['Vlan    ports', '----    -----'];
    for (const v of agent.listVlans()) {
      const ports = Array.from(v.routerPorts)
        .map(p => `${p}(${v.staticRouterPorts.has(p) ? 'static' : 'dynamic'})`)
        .join(', ');
      rows.push(`${padToWidth(String(v.vlan), 8)}${ports}`);
    }
    return rows.join('\n');
  }

  private showIgmpSnoopingQuerier(): string {
    const agent = this.requireIgmpSnooping();
    const cfg = agent.getConfig();
    const lines = this.igmpSnoopingHeader();
    for (const v of agent.listVlans()) {
      const src = agent.querierSourceIp(v.vlan);
      const admin = cfg.querierEnabled || v.querierEnabled;
      lines.push(``);
      lines.push(`Vlan ${v.vlan}: IGMP snooping querier status`);
      lines.push(`--------------------------------------------`);
      lines.push(`Admin state                    : ${admin ? 'Enabled' : 'Disabled'}`);
      lines.push(`Admin version                  : 2`);
      lines.push(`Operational state              : ${agent.isQuerierOperational(v.vlan) ? 'Enabled' : 'Disabled'}`);
      lines.push(`Querier address                : ${src ?? '0.0.0.0'}`);
      lines.push(`Query interval                 : ${cfg.querierIntervalSec}`);
      lines.push(`Max response time              : ${Math.round(cfg.querierMaxRespTimeDs / 10)}`);
    }
    return lines.join('\n');
  }

  private showIgmpSnoopingGlobal(args: readonly string[]): string {
    const agent = this.requireIgmpSnooping();
    if (args.length > 0 && parseVlanId(args[0]) === null) {
      throw new CliInvalidInput({ token: args[0] });
    }
    const lines = this.igmpSnoopingHeader();
    lines.push(``);
    lines.push(`Vlan ${[...agent.listVlans()].map(v => v.vlan).join(',') || '<none>'}:`);
    return lines.join('\n');
  }

  private forgetStpLine(port: string, knob: string): void {
    const lines = this.ifStp.get(port);
    if (!lines) return;
    lines.delete(knob);
    if (lines.size === 0) this.ifStp.delete(port);
  }

  private registerStpCommands(): void {
    this.registerStpInterface();
  }

  /**
   * `spanning-tree` GLOBALE est passee au socle : voir
   * `cisco/stpGlobalSpecs.ts`. Ce qui vivait ici etait un gestionnaire
   * glouton qui avalait ses onze mots-cles, plus un SECOND
   * enregistrement pour `spanning-tree mst` qui ne validait rien, plus
   * un troisieme pour `no spanning-tree` — trois corps pour une famille.
   */
  private stpGlobalHost(): StpGlobalHost {
    return {
      stpAgent: () => this.requireStp(),
      applyStpMode: (mode) => {
        this.stpMode = mode;
        const m = mode.toLowerCase();
        this.requireStp().setMode(
          m === 'mst' ? 'mstp' : m === 'rapid-pvst' ? 'rstp' : 'stp');
      },
      enterMstConfiguration: () => {
        this.requireStp().discardMstRegion();
        this.mode = 'config-mst';
      },
    };
  }

  private registerStpInterface(): void {

    // show spanning-tree summary | mst configuration | interface <if>
  }

  private mstConfigHost(): MstConfigHost {
    const agent = () => this.stpAgentOf(this.d());
    const vlanList = (list: string): ListeVlan => analyserListeVlan([list.replace(/\s+/g, '')]);
    return {
      poserNom: (nom) => { agent()?.setMstName(nom); return ''; },
      effacerNom: () => { agent()?.setMstName(''); return ''; },
      poserRevision: (revision) => { agent()?.setMstRevision(revision); return ''; },
      effacerRevision: () => { agent()?.setMstRevision(0); return ''; },
      associerVlans: (instance, vlans) => {
        const parsed = vlanList(vlans);
        if ('erreur' in parsed) return parsed.erreur;
        agent()?.mapMstInstance(instance, parsed.ids);
        return '';
      },
      dissocierVlans: (instance, vlans) => {
        const parsed = vlanList(vlans);
        if ('erreur' in parsed) return parsed.erreur;
        agent()?.unmapMstVlans(instance, parsed.ids);
        return '';
      },
      retirerInstance: (instance) => { agent()?.unmapMstInstance(instance); return ''; },
      abandonner: () => {
        agent()?.discardMstRegion();
        this.mode = 'config';
        return '';
      },
      regionEnService: () => this.showMstConfig(),
      regionEnAttente: () => this.showMstConfig(false, true),
    };
  }

  private validerRegionMst(): void {
    const agent = this.stpAgentOf(this.d());
    if (!agent?.isMstRegionPendingActivation()) return;
    agent.commitMstRegion();
    this.requireVtp().onLocalMstChange();
  }

  protected override cmdExit(): string {
    if (this.mode === 'config-mst') this.validerRegionMst();
    return super.cmdExit();
  }

  protected override cmdEnd(): string {
    if (this.mode === 'config-mst') this.validerRegionMst();
    return super.cmdEnd();
  }

  private dhcpPoolContext(): CiscoShellContext {
    return {
      r: () => this.d() as unknown as Router,
      setMode: (m: string) => { this.mode = m as CLIMode; },
      getSelectedDHCPPool: () => this.selectedDhcpPool,
      setSelectedDHCPPool: (p: string | null) => { this.selectedDhcpPool = p; },
    } as unknown as CiscoShellContext;
  }

  private stpShowSpecs(): CommandSpec[] {
    const register = (collector: SpecCollector) =>
      this.registerStpShowCommands(collector as unknown as CommandTrie);

    const specs = specsFromTrieRegistrations(register, {
      modes: ['user', 'privileged'],
      minPrivilege: 1,
      skip: (path) => path === 'show spanning-tree vlan',
      restDescriptionFor: (path) => ({
        'show spanning-tree interface': 'Interface name',
        'show spanning-tree mst': 'Instance number, or configuration',
      })[path],
      restLiteralFor: (path) => ({
        'show spanning-tree interface': 'WORD',
        'show spanning-tree mst': '<0-4094>',
      })[path],
    });

    const vlan = collectRegistrations(register)
      .find((entry) => entry.path === 'show spanning-tree vlan');
    return vlan ? [...specs, ...stpVlanSpecs(vlan.action)] : specs;
  }

  private vlanVtpShowSpecs(): CommandSpec[] {
    const exec = ['user', 'privileged'];
    return [
      ...specsFromTrieRegistrations(
        (collector) => this.registerVlanShowCommands(collector as unknown as CommandTrie),
        {
          modes: exec, minPrivilege: 1,
          restDescriptionFor: (path) => ({
            'show vlan id': 'VLAN number',
            'show vlan name': 'VLAN name',
          })[path],
          restLiteralFor: (path) => path === 'show vlan id' ? '<1-4094>' : 'WORD',
        },
      ),
      ...specsFromTrieRegistrations(
        (collector) => this.registerVtpShowCommands(collector as unknown as CommandTrie),
        { modes: exec, minPrivilege: 1 },
      ),
      {
        id: 'vtp-primary',
        path: ['vtp', 'primary', {
          name: 'force', type: 'ENUM', optional: true,
          description: 'Force the takeover without confirmation',
          values: [{ keyword: 'force', description: 'Do not ask for confirmation' }],
        }],
        description: 'Force this switch to become the VTP Primary Server',
        modes: ['privileged'], minPrivilege: 15,
        run: (_session, args) =>
          this.requireVtp().becomePrimary(String(args.force ?? '') === 'force').message,
      },
    ];
  }

  private l2TableSpecs(): CommandSpec[] {
    const exec = ['user', 'privileged'];
    return [
      ...specsFromTrieRegistrations(
        (collector) => this.registerDaiShowCommands(collector as unknown as CommandTrie),
        {
          modes: exec, minPrivilege: 1,
          restDescriptionFor: (path) => ({
            'show ip arp inspection vlan': 'VLAN number, or a range',
            'show ip device tracking': 'Interface name, or an address',
          })[path],
          restLiteralFor: (path) => ({
            'show ip arp inspection vlan': '<1-4094>',
            'show ip device tracking': 'WORD',
          })[path],
          keywordsFor: (path) => path === 'show dtp'
            ? [{ keyword: 'interface', description: 'Interface configuration' }]
            : undefined,
        },
      ),
      ...specsFromTrieRegistrations(
        (collector) => this.registerMacTableCommands(collector as unknown as CommandTrie),
        {
          modes: exec, minPrivilege: 1,
          skip: (path) => path.startsWith('clear '),
          keywordsFor: (path) => path === 'show mac address-table'
            ? MAC_TABLE_FILTERS : undefined,
        },
      ),
      ...specsFromTrieRegistrations(
        (collector) => this.registerMacTableCommands(collector as unknown as CommandTrie),
        {
          modes: ['privileged'], minPrivilege: 15,
          skip: (path) => !path.startsWith('clear '),
          keywordsFor: (path) => path === 'clear mac address-table'
            ? CLEAR_MAC_TABLE_FILTERS : undefined,
        },
      ),
    ];
  }

  protected override identitySubmodeContext(): CiscoSecurityShellContext {
    return {
      r: () => this.d() as unknown as Router,
      setMode: (m: string) => { this.mode = m as CLIMode; },
      setRadiusServer: (n: string | null) => { this.selectedRadiusServer = n; },
      getRadiusServer: () => this.selectedRadiusServer,
      setTacacsServer: (n: string | null) => { this.selectedTacacsServer = n; },
      getTacacsServer: () => this.selectedTacacsServer,
      setAaaGroup: (n: string | null) => { this.selectedAaaGroup = n; },
      getAaaGroup: () => this.selectedAaaGroup,
      setClassMap: (n: string | null) => { this.selectedClassMap = n; },
      getClassMap: () => this.selectedClassMap,
      setPolicyMap: (n: string | null) => { this.selectedPolicyMap = n; },
      getPolicyMap: () => this.selectedPolicyMap,
      setPolicyClass: (n: string | null) => { this.selectedPolicyClass = n; },
      getPolicyClass: () => this.selectedPolicyClass,
    } as unknown as CiscoSecurityShellContext;
  }

  protected override placementFhrp(
    protocole: 'HSRP' | 'VRRP' | 'GLBP',
  ): FhrpPlacement {
    const vlan = this.sviVlanId(this.selectedInterface ?? '');
    if (vlan !== null) return { iface: `Vlanif${vlan}` };
    const internal = this.selectedInterface === null ? null : this.d().routedVlanOf(this.selectedInterface);
    return internal === null
      ? { refus: `% ${protocole} is valid on SVI (Vlan) and routed interfaces only.` }
      : { iface: `Vlanif${internal}` };
  }

  selectedInterfaceName(): string | null { return this.selectedInterface ?? null; }

  setInterfaceArpTimeout(iface: string, seconds: number | null): void {
    const vlan = this.l3VlanId(iface);
    if (vlan !== null) this.d().setSviArpTimeout(vlan, seconds);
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
    return this.d().getDhcpClientAgent().leases().map((l) => ({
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

  private dot1xPaeSpecs(): CommandSpec[] {
    const role: ArgumentSpec = {
      name: 'role', type: 'ENUM', description: '802.1X PAE role',
      values: [
        { keyword: 'authenticator', description: 'Set the port as authenticator' },
        { keyword: 'both', description: 'Set the port as both supplicant and authenticator' },
        { keyword: 'supplicant', description: 'Set the port as supplicant' },
      ],
    };
    const agent = () => this.d().getDot1xAgent();
    return [{
      id: 'config-if-dot1x-pae',
      path: ['dot1x', 'pae', role],
      description: 'Set the PAE role of this interface',
      undoDescription: 'Remove the PAE role from this interface',
      modes: ['config-if'], minPrivilege: 15,
      run: (_session, args) => {
        if (args.role !== 'authenticator') {
          return '% Only the authenticator role is supported '
            + '(no supplicant implementation).';
        }
        return this.applyToSelectedInterfaces((portName) => {
          agent().setPortMode(portName, 'disabled');
          return '';
        });
      },
      undo: () => this.applyToSelectedInterfaces((portName) => {
        agent().removePort(portName);
        return '';
      }),
    }];
  }

  private stpInterfaceHost(): StpInterfaceHost {
    return {
      targetInterfaces: () => this.selectedInterface
        ? [this.selectedInterface] : this.selectedInterfaceRange,
      interfacesOfTheLine: () => this.interfacesNamedByRange.length > 0
        ? this.interfacesNamedByRange : this.stpInterfaceHost().targetInterfaces(),
      stpAgent: () => this.requireStp(),
      recordStpLine: (iface, knob, line) => {
        const lines = this.ifStp.get(iface) ?? new Map<string, string>();
        lines.set(knob, line);
        this.ifStp.set(iface, lines);
      },
      forgetStpLine: (iface, knob) => this.forgetStpLine(iface, knob),
    };
  }

  private portPhysiqueHost(): PhysicalPortHost {
    return {
      refusePortPhysique: () =>
        this.selectedInterface !== null
          && this.sviVlanId(this.selectedInterface) !== null
          ? CISCO_ERRORS.INVALID_INPUT : null,
      recordInterfaceLine: (ligne) => this.enregistrerLigneInterface(ligne),
      removeInterfaceLine: (prefixe) => {
        const ifs = this.selectedInterface
          ? [this.selectedInterface] : this.selectedInterfaceRange;
        for (const i of ifs) {
          const l = this.ifExtra.get(i);
          if (l) this.ifExtra.set(i, l.filter((x) => !x.startsWith(prefixe)));
        }
      },
    };
  }

  protected override ipsecDataPlaneSpecs(): readonly CommandSpec[] {
    return [];
  }

  protected override loadMtuHost(): LoadMtuHost {
    return {
      ...super.loadMtuHost(),
      refuseOnSelected: (commande) =>
        commande === 'load-interval' && this.selectedInterface !== null
          && this.sviVlanId(this.selectedInterface) !== null
          ? CISCO_ERRORS.INVALID_INPUT : null,
      onInterfaceLine: (ligne) => this.enregistrerLigneInterface(ligne),
    };
  }

  private enregistrerLigneInterface(ligne: string): void {
    const ifs = this.selectedInterface
      ? [this.selectedInterface] : this.selectedInterfaceRange;
    const verbe = ligne.split(' ').slice(0, 3).join(' ');
    for (const i of ifs) {
      const l = (this.ifExtra.get(i) ?? []).filter(
        (existante) => existante.split(' ').slice(0, 3).join(' ') !== verbe);
      l.push(ligne);
      this.ifExtra.set(i, l);
    }
  }

  private routedPortHost(): RoutedPortHost {
    return {
      setSelectedPortsRouted: (routed) => {
        const refusals: string[] = [];
        for (const name of this.selectedInterfaceRange) {
          if (!this.d().getPort(name) || !this.d().getSwitchportConfig(name)) {
            refusals.push(CISCO_ERRORS.INVALID_INPUT);
            continue;
          }
          this.d().setRoutedPort(name, routed);
        }
        return refusals.join('\n');
      },
    };
  }

  protected override executeOnTrie(cmdPart: string): string {
    return this.routedPortRefusal(cmdPart) ?? super.executeOnTrie(cmdPart);
  }

  private routedPortRefusal(command: string): string | null {
    if (this.mode !== 'config-if') return null;
    const words = command.trim().split(/\s+/);
    const negated = words[0]?.toLowerCase() === 'no';
    const head = (negated ? words[1] : words[0])?.toLowerCase() ?? '';
    const operands = words.length - (negated ? 2 : 1);
    if (head.length < 2 || !'switchport'.startsWith(head) || operands < 1) return null;
    const routed = this.selectedInterfaceRange.some((name) => this.d().routedVlanOf(name) !== null);
    return routed ? CISCO_ERRORS.INVALID_INPUT : null;
  }

  private l3VlanId(iface: string): number | null {
    return this.sviVlanId(iface) ?? this.d().routedVlanOf(iface);
  }

  protected override ipAddressHost(): IpAddressHost {
    const vlan = (): number | null => this.l3VlanId(this.selectedInterface ?? '');
    const surSvi = (appliquer: (n: number) => string): string => {
      const n = vlan();
      return n === null
        ? '% IP addresses may not be configured on L2 links.'
        : appliquer(n);
    };
    return {
      setPrimaryAddress: (adresse, masque) => surSvi((n) => {
        this.d().getDhcpClientAgent().disable(`Vlan${n}`);
        this.d().configureSviIp(n, new IPAddress(adresse), new SubnetMask(masque));
        return '';
      }),
      setSecondaryAddress: () => surSvi(() => SVI_SANS_SECONDAIRE),
      clearAddress: () => surSvi((n) => {
        this.d().getDhcpClientAgent().disable(`Vlan${n}`);
        this.d().clearSviIp(n);
        return '';
      }),
      clearSecondaryAddress: () => surSvi(() => SVI_SANS_SECONDAIRE),
      setNegotiatedAddress: () => surSvi(() => CISCO_ERRORS.INVALID_INPUT),
    };
  }

  protected override resolveTrackedForFhrp(raw: string): string {
    return this.trackObjects.resolve(raw) ?? this.resolveInterfaceName(raw) ?? raw;
  }

  /**
   * Ce qu'un COMMUTATEUR fait d'un objet suivi.
   *
   * Il n'a ni table de routage complete ni moteur IP SLA, donc il ne
   * retient que les deux formes d'interface et refuse les autres — un
   * objet qui n'observe rien vaut moins qu'une commande absente. La
   * DECLARATION, elle, est celle du routeur : meme plage, meme
   * grammaire, meme refus du mot de trop.
   */
  private trackEntryHost(): TrackEntryHost {
    return {
      define: (def) => {
        if (def.type !== 'interface-line' && def.type !== 'interface-routing') {
          return CISCO_ERRORS.INVALID_INPUT;
        }
        const iface = this.resolveInterfaceName(def.iface ?? '') ?? def.iface ?? '';
        this.trackObjects.set(
          def.id, iface,
          def.type === 'interface-routing' ? 'ip-routing' : 'line-protocol');
        return '';
      },
      remove: (id) => { this.trackObjects.delete(id); },
    };
  }

  private namedAclEditContext(): NamedAclEditContext {
    return {
      engine: () => this.d().getVaclEngine(),
      getSelectedACL: () => this.selectedAcl,
    };
  }

  private raGuardHost(): RaGuardHost {
    const service = () => this.d().getRaGuard();
    const interfaces = (): string[] => this.selectedInterfaceRange.length > 0
      ? this.selectedInterfaceRange : this.selectedInterface === null ? [] : [this.selectedInterface];
    const policy = () => (this.selectedRaGuardPolicy === null ? undefined : service().getPolicy(this.selectedRaGuardPolicy));
    return {
      enterPolicy: (name) => { service().ensurePolicy(name); this.selectedRaGuardPolicy = name; this.mode = RA_GUARD_MODE as CLIMode; return ''; },
      removePolicy: (name) => { service().removePolicy(name); return ''; },
      setDeviceRole: (role) => { const p = policy(); if (p) p.deviceRole = role; return ''; },
      setTrustedPort: (trusted) => { const p = policy(); if (p) p.trustedPort = trusted; return ''; },
      attach: (name, action, vlanText) => {
        if (name !== null && service().getPolicy(name) === undefined) return CISCO_ERRORS.INVALID_INPUT;
        const parsed = vlanText === null ? new Set<number>() : this.parseVlanList(vlanText);
        const vlans = parsed === null ? null : [...parsed];
        if (vlans === null) return CISCO_ERRORS.INVALID_INPUT;
        for (const port of interfaces()) {
          if (action === null || action === 'all') service().attach(port, name, { kind: 'all' });
          else if (action === 'none') service().attach(port, name, { kind: 'none' });
          else if (action === 'except') service().attach(port, name, { kind: 'except', vlans: new Set(vlans) });
          else service().attach(port, name, service().mergeScope(port, action, vlans));
        }
        return '';
      },
      detach: () => { for (const port of interfaces()) service().detach(port); return ''; },
      showPolicy: (name) => {
        const names = name === undefined ? service().policyNames() : [name];
        const known = names.filter(n => service().getPolicy(n) !== undefined);
        if (known.length === 0) return '';
        return known.map(n => service().renderPolicy(n, port => this.abbreviateInterface(port))).join('\n');
      },
    };
  }

  private macsecHost(): MacsecHost {
    const store = () => this.d().getMacsecConfig();
    const interfaces = (): string[] => this.selectedInterfaceRange.length > 0
      ? this.selectedInterfaceRange : this.selectedInterface === null ? [] : [this.selectedInterface];
    const eachInterface = (change: (name: string) => void): string => {
      for (const name of interfaces()) { change(name); this.d().refreshMacsec(name); }
      return '';
    };
    const refreshAll = (): string => { this.d().refreshMacsec(); return ''; };
    const policy = () => (this.selectedMkaPolicy === null ? undefined : store().policies.get(this.selectedMkaPolicy));
    const key = () => (this.selectedMacsecChain === null || this.selectedMacsecKey === null
      ? undefined : store().keyChains.get(this.selectedMacsecChain)?.keys.get(this.selectedMacsecKey));
    return {
      enterKeyChain: (name) => { store().ensureKeyChain(name); this.selectedMacsecChain = name; this.mode = MACSEC_KEY_CHAIN_MODE as CLIMode; return ''; },
      removeKeyChain: (name) => { store().keyChains.delete(name); return refreshAll(); },
      enterKey: (id) => {
        if (!isHexBytes(id, 32)) return '% Invalid key identifier: 2 to 64 hexadecimal digits are expected.';
        if (this.selectedMacsecChain === null) return '';
        store().ensureKey(this.selectedMacsecChain, id);
        this.selectedMacsecKey = id.toLowerCase();
        this.mode = MACSEC_KEY_MODE as CLIMode;
        return '';
      },
      removeKey: (id) => { if (this.selectedMacsecChain !== null) store().keyChains.get(this.selectedMacsecChain)?.keys.delete(id.toLowerCase()); return refreshAll(); },
      setKeyAlgorithm: (algorithm) => { const k = key(); if (k) k.algorithm = algorithm; return refreshAll(); },
      setKeyString: (hex) => {
        if (!isHexBytes(hex, 32) || (hex.length !== 32 && hex.length !== 64)) return '% Invalid key string: 32 or 64 hexadecimal digits are expected.';
        const k = key();
        if (k) k.keyString = hex.toLowerCase();
        return refreshAll();
      },
      enterPolicy: (name) => { store().ensurePolicy(name); this.selectedMkaPolicy = name; this.mode = MKA_POLICY_MODE as CLIMode; return ''; },
      removePolicy: (name) => { store().policies.delete(name); return refreshAll(); },
      setCipherSuite: (suite) => { const p = policy(); if (p) p.cipherSuite = suite ?? 'gcm-aes-128'; return refreshAll(); },
      setKeyServerPriority: (priority) => { const p = policy(); if (p) p.keyServerPriority = priority ?? 0; return refreshAll(); },
      setSakRekey: (seconds) => { const p = policy(); if (p) p.sakRekeySeconds = seconds; return refreshAll(); },
      setInterfaceMacsec: (enabled) => eachInterface((name) => { store().portSettings(name).enabled = enabled; }),
      setInterfaceAccessControl: (mode) => eachInterface((name) => { store().portSettings(name).accessControl = mode ?? 'must-secure'; }),
      setInterfaceReplayWindow: (window) => eachInterface((name) => { store().portSettings(name).replayWindow = window ?? 0; }),
      setInterfaceMkaPolicy: (name) => eachInterface((port) => { store().portSettings(port).policy = name; }),
      setInterfaceKeyChain: (name) => eachInterface((port) => { store().portSettings(port).pskChain = name; }),
      showSessions: () => this.renderMkaSessions(),
      showSummary: () => this.renderMkaSummary(),
      showPolicy: (name) => this.renderMkaPolicies(name),
      showMacsecSummary: () => this.renderMacsecSummary(),
      showStatistics: (name) => this.renderMacsecStatistics(name),
    };
  }

  private renderMkaSessions(): string {
    const agent = this.d().getMkaAgent();
    const sessions = agent.portNames().map((name) => agent.session(name)!);
    const secured = sessions.filter((s) => s.status === 'Secured').length;
    const lines = [
      `Total MKA Sessions....... ${sessions.length}`,
      `      Secured Sessions... ${secured}`,
      `      Pending Sessions... ${sessions.length - secured}`,
    ];
    if (sessions.length === 0) return lines.join('\n');
    const sci = (s: { mac: string; port: number } | null): string => (s === null ? '-' : `${this.formatMacCisco(new MACAddress(s.mac))}/${s.port.toString(16).padStart(4, '0')}`);
    lines.push('', '='.repeat(100), 'Interface     Local-TxSCI         Policy-Name      Inherited         Key-Server',
      'Port-ID       Peer-RxSCI          MACsec-Peers     Status            CKN', '='.repeat(100));
    for (const s of sessions) {
      lines.push(`${this.abbreviateInterface(s.port).padEnd(13)} ${sci(s.localSci).padEnd(19)} ${s.policy.padEnd(16)} ${'NO'.padEnd(17)} ${s.keyServer ? 'YES' : 'NO'}`,
        `${String(s.localSci.port).padEnd(13)} ${sci(s.peerSci).padEnd(19)} ${String(s.peers).padEnd(16)} ${s.status.padEnd(17)} ${s.ckn}`);
    }
    return lines.join('\n');
  }

  private renderMkaSummary(): string {
    const agent = this.d().getMkaAgent();
    const lines = ['Interface     Status       Cipher Suite     Key Server'];
    for (const name of agent.portNames()) {
      const s = agent.session(name)!;
      lines.push(`${this.abbreviateInterface(name).padEnd(13)} ${s.status.padEnd(12)} ${s.cipherSuite.toUpperCase().padEnd(16)} ${s.keyServer ? 'YES' : 'NO'}`);
    }
    return lines.join('\n');
  }

  private renderMkaPolicies(name: string | undefined): string {
    const store = this.d().getMacsecConfig();
    const names = name === undefined ? ['*DEFAULT POLICY*', ...store.policies.keys()] : [name];
    const out: string[] = [];
    for (const policyName of names) {
      if (policyName !== '*DEFAULT POLICY*' && !store.policies.has(policyName)) return `% MKA policy ${policyName} not found`;
      const policy = store.policies.get(policyName);
      out.push(`MKA Policy defined with policy name: ${policyName}`, '',
        `  Key Server Priority: ${policy?.keyServerPriority ?? 0}`,
        `  SAK Rekey Interval: ${policy?.sakRekeySeconds ?? 0}`,
        `  Cipher Suite: ${(policy?.cipherSuite ?? 'gcm-aes-128').toUpperCase()}`, '');
    }
    return out.join('\n').trimEnd();
  }

  private renderMacsecSummary(): string {
    const agent = this.d().getMkaAgent();
    const lines = ['Interface                   Transmit SC  Receive SC'];
    for (const name of agent.portNames()) {
      const s = agent.session(name)!;
      lines.push(`${name.padEnd(27)} ${String(s.status === 'Secured' ? 1 : 0).padStart(11)} ${String(s.peers).padStart(11)}`);
    }
    return lines.join('\n');
  }

  private renderMacsecStatistics(name: string): string {
    const port = this.resolvePortName(name);
    const counters = port === null ? undefined : this.d().getMkaAgent().counters(port);
    if (port === null || counters === undefined) return `% MACsec is not enabled on ${name}`;
    return [
      `MACsec Statistics for ${port}`,
      `  OutPktsProtected ......... ${counters.outPktsProtected}`,
      `  InPktsOK ................. ${counters.inPktsOk}`,
      `  InPktsBadTag ............. ${counters.inPktsBadTag}`,
      `  InPktsNoSCI .............. ${counters.inPktsNoSci}`,
      `  InPktsLate ............... ${counters.inPktsLate}`,
      `  InPktsNotValid ........... ${counters.inPktsNotValid}`,
      `  InPktsNoTag .............. ${counters.inPktsNoTag}`,
      `  InPktsUntagged ........... ${counters.inPktsUntagged}`,
    ].join('\n');
  }

  private macAclHost(): MacAclHost {
    const listes = () => this.d()._getMacAccessLists();
    const courante = () => {
      const nom = this.selectedMacAcl;
      return nom === null ? undefined : listes().get(nom);
    };
    return {
      enterList: (nom) => {
        if (!listes().has(nom)) listes().set(nom, { name: nom, entries: [] });
        this.selectedMacAcl = nom;
        this.mode = 'config-ext-macl';
        return '';
      },
      removeList: (nom) => { listes().delete(nom); return ''; },
      addEntry: (ace) => {
        const liste = courante();
        if (!liste) return '';
        const texte = renderMacAce(ace);
        if (!liste.entries.some((e: MacAce) => renderMacAce(e) === texte)) {
          liste.entries.push(ace);
        }
        return '';
      },
      removeEntry: (ace) => {
        const liste = courante();
        if (!liste) return '';
        const texte = renderMacAce(ace);
        liste.entries = liste.entries.filter((e: MacAce) => renderMacAce(e) !== texte);
        return '';
      },
      bind: (nom) => {
        if (!listes().has(nom)) return `% ACL ${nom} not configured`;
        const port = this.selectedInterface;
        if (!port) return CISCO_ERRORS.INCOMPLETE;
        this.d()._getMacAccessGroups().set(port, nom);
        return '';
      },
      unbind: (nom) => {
        const port = this.selectedInterface;
        if (!port) return CISCO_ERRORS.INCOMPLETE;
        const groupes = this.d()._getMacAccessGroups();
        if (groupes.get(port) === nom) groupes.delete(port);
        return '';
      },
    };
  }

  private aclHeadHost(): AclHeadHost {
    const moteur = () => this.d().getVaclEngine();
    return {
      addNumbered: (id, action, queue) => {
        const type = IOS_ACL_NUMBERING(id);
        const parsed = parseCiscoAce(queue.split(/\s+/).filter(Boolean), type);
        if ('error' in parsed) return parsed.error;
        const acl = moteur().getAccessListsInternal().find(a => a.id === id);
        if (aceAlreadyListed(acl, type, action, parsed.opts)) return '';
        moteur().addAccessListEntry(id, action, parsed.opts);
        return '';
      },
      addNumberedRemark: (id, texte) => {
        moteur().addAccessListEntry(id, 'permit', {
          srcIP: new IPAddress('0.0.0.0'),
          srcWildcard: new SubnetMask('255.255.255.255'),
          remark: texte.slice(0, IOS_REMARK_MAX),
        });
        return '';
      },
      removeNumbered: (id) => { moteur().removeAccessList(id); return ''; },
      enterNamed: (kind, nom) => {
        this.selectedAclType = kind;
        this.selectedAcl = nom;
        moteur().ensureNamedAccessList(nom, kind);
        this.mode = kind === 'standard' ? 'config-std-nacl' : 'config-ext-nacl';
        return '';
      },
      removeNamed: (_kind: AclKind, nom) => {
        moteur().removeNamedAccessList(nom);
        return '';
      },
      resequenceNamed: (nom, debut, pas) =>
        moteur().resequenceNamedACL(nom, debut, pas)
          ? '' : `% Access-list ${nom} not found`,
    };
  }

  protected override socleSpecs(): readonly CommandSpec[] {
    return [
      ...super.socleSpecs(),
      ...trackEntrySpecs(() => this.trackEntryHost(), ['config']),
      ...aclHeadSpecs(() => this.aclHeadHost()),
      ...avecNumeroDeSequence(
        aclStandardSpecs(() => standardAclHost(this.namedAclEditContext()))),
      ...avecNumeroDeSequence(
        aclExtendedSpecs(() => extendedAclHost(this.namedAclEditContext()))),
      ...aclSubmodeSpecs('config-std-nacl',
        () => standardAclHost(this.namedAclEditContext())),
      ...aclSubmodeSpecs('config-ext-nacl',
        () => extendedAclHost(this.namedAclEditContext())),
      ...macAclSpecs(() => this.macAclHost()),
      ...macsecFamily(() => this.macsecHost()),
      ...raGuardFamily(() => this.raGuardHost()),
      ...errdisableFamily(() => ({
        setDetection: (keyword, enabled) => this.setErrdisableDetection(keyword, enabled),
        setLinkFlapRecovery: (enabled) => {
          const agent = this.d().errdisableAgent;
          if (agent === undefined) return CISCO_ERRORS.INVALID_INPUT;
          agent.setLinkFlapRecovery(enabled);
          return '';
        },
        showDetect: () => this.d().errdisableAgent?.detectionLines().join('\n') ?? CISCO_ERRORS.INVALID_INPUT,
      })),
      ...bgpEvpnFamily(() => this.bgpEvpnHost()),
      ...evpnFabricFamily(() => this.evpnFabricHost()),
      ...arpAclSpecs(() => this.arpAclHost()),
      ...vlanAccessMapSpecs(() => this.vlanAccessMapHost()),
      ...this.qosSpecs(),
      ...mstConfigSpecs(() => this.mstConfigHost()),
      ...echoSpecs(() => this.echoHost(), { ipv6: false, traceroute: false }),
      ...switchPortPhysicalSpecs(() => this.portPhysiqueHost()),
      ...routedPortSpecs(() => this.routedPortHost()),
      ...stpInterfaceSpecs(() => this.stpInterfaceHost()),
      ...this.dot1xPaeSpecs(),
      ...dhcpClientFamily(),
      ...arpTimeoutFamily(),
      ...this.stpShowSpecs(),
      ...dhcpPoolSpecs(this.dhcpPoolContext()),
      ...this.vlanVtpShowSpecs(),
      ...this.l2TableSpecs(),
      ...this.portSecuritySpecs(),
      ...this.switchportL2Specs(),
      ...stormControlSpecs(() => this.stormControlHost()),
      ...configVlanSpecs(() => this.configVlanHost()),
      ...testEtherChannelSpecs(() => this.testEtherChannelHost()),
      ...switchGlobalSpecs(() => this.switchGlobalHost()),
      ...vrfModeSpecs(() => ({ selectedVrf: () => this.selectedVrfName === null ? undefined : vrfStoreOf(this.d() as unknown as VrfHost).get(this.selectedVrfName) })),
      ...vrfInterfaceSpecs(() => this.vrfInterfaceHost(), ['config-if']),
      ...snoopingViewSpecs(() => this.snoopingViewHost()),
      ...snoopingConfigSpecs(() => ({
        applyIgmp: (mots, on) => this.applyIgmpSnooping([...mots], on),
        applyPim: (mots, on) => this.applyPimSnooping([...mots], on),
      })),
      ...switchExecViewSpecs(() => this.switchExecViewHost()),
      ...this.dot1xSpecs(),
      ...this.vtpConfigSpecs(),
      ...this.daiSpecs(),
      ...this.aggregationSpecs(),
      ...etherChannelLimitFamily(),
      ...this.interfaceEntrySpecs(),
      ...this.vlanEntrySpecs(),
      ...this.macTableSpecs(),
      ...stpGlobalSpecs(() => this.stpGlobalHost()),
      ...this.fhrpShowSpecs(),
      ...this.showViewSpecs(),
      ...clearSwitchSpecs(() => ({
        resolveInterface: (name) => this.resolveInterfaceName(name) ?? null,
        recoverErrDisable: (port) => {
          this.d()._clearArpInspectionErrDisable(port);
          this.d()._clearPsecErrDisable(port);
          this.d()._clearBpduGuardErrDisable?.(port);
          this.d().errdisableAgent?.clear(port);
        },
        clearPortSecurity: (genre, iface) => this.clearPortSecurity(genre, iface),
      })),
      ...valeurGlobaleSpecs('ip-default-gateway', ['ip', 'default-gateway'],
        'Set the management default gateway', IPV4_PLACE,
        (v) => { this.d()._setDefaultGateway(v ?? ''); }),
    ];
  }

  /*
   * `interface <nom>` s'ecrivait DEUX fois sur ce commutateur comme sur
   * le routeur, et les deux avaient diverge de la meme facon : la copie
   * du sous-mode n'appelait pas `ensureSvi`, donc `interface Vlan10`
   * tapee depuis une autre interface selectionnait un SVI que personne
   * n'avait cree, et ne bornait pas le numero, donc `interface Vlan5000`
   * y etait acceptee alors que la meme frappe est refusee un mode plus
   * haut.
   */
  private registerInterfaceEntry(trie: CommandTrie): void {
    trie.registerGreedy('interface', 'Select an interface to configure', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;

      if (args[0].toLowerCase() === 'range') {
        return this.enterInterfaceRange(args.slice(1));
      }

      const virt = this.virtualInterfaceName(args.join(' '));
      if (virt) {
        const vlan = this.sviVlanId(virt);
        if (vlan !== null) {
          if (vlan < 1 || vlan > 4094) return CISCO_ERRORS.INVALID_INPUT;
          this.d().ensureSvi(vlan);
        }
        this.selectedInterface = virt;
        this.selectedInterfaceRange = [virt];
        this.interfaceRangeMode = false;
        this.mode = 'config-if';
        return '';
      }

      const portName = this.resolveInterfaceName(args.join(''));
      if (!portName || !this.d().getPort(portName)) {
        // Un TYPE sans numero est un nom INCOMPLET, pas un nom invalide.
        // L'aide vient de proposer `FastEthernet` : lui repondre que ce
        // nom n'existe pas la dementirait, alors qu'il manque seulement
        // le numero. Le routeur repond deja ainsi.
        if (args.length === 1 && estTypeSansNumero(args[0])) return CISCO_ERRORS.INCOMPLETE;
        return `% Invalid interface name "${args.join(' ')}"`;
      }
      this.selectedInterface = portName;
      this.selectedInterfaceRange = [portName];
      this.interfaceRangeMode = false;
      this.mode = 'config-if';
      return '';
    });
    trie.addCompletionKeywords('interface',
      CATALYST_INTERFACE_TYPES.map(t => ({ ...t, leadingOnly: true })));
  }

  private interfaceEntrySpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => this.registerInterfaceEntry(collector as unknown as CommandTrie),
      {
        modes: ['config', 'config-if', 'config-subif'], minPrivilege: 15,
        argumentFor: () => ({
          name: 'interface', type: 'REST', description: 'Interface to configure',
          pattern: NOM_INTERFACE_TAPE,
          literal: 'IFACE', alternatives: CATALYST_INTERFACE_TYPES,
        }),
        keywordsFor: () => [
          ...typesInterfaceEnMotsCles(CATALYST_INTERFACE_TYPES),
          interfaceRangeKeyword(CATALYST_INTERFACE_TYPES.filter(({ keyword }) => keyword.endsWith('Ethernet'))),
        ],
      });
  }

  private aggregationSpecs(): CommandSpec[] {
    const partager = (
      enregistrer: (t: SwitchTries) => void,
    ) => (collector: SpecCollector) => {
      const un = collector as unknown as CommandTrie;
      enregistrer({ config: un, configIf: un, privileged: un, user: new CommandTrie() });
    };

    const famille = (
      enregistrer: (t: SwitchTries) => void,
      modesParChemin: Readonly<Record<string, readonly string[]>>,
    ): CommandSpec[] => specsFromTrieRegistrations(partager(enregistrer), {
      modes: ['config'], minPrivilege: 15,
      undoFromNegatedPaths: true,
      modesFor: (path) => modesParChemin[path.replace(/^no /, '')],
      minPrivilegeFor: privilegeSelonModes(modesParChemin),
      argumentFor: (path) => AGREGATION_PLACES[path],
      keywordsFor: toutesLesSuites,
    });

    return [
      ...famille((t) => this.registerLacp(t), LACP_MODES),
      ...famille((t) => this.registerUdldCommands(t), UDLD_MODES),
      ...famille((t) => this.registerMonitorSessionCommands(t), MONITOR_MODES),
    ];
  }

  private daiSpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => {
        const partage = collector as unknown as CommandTrie;
        this.registerDaiCommands({
          config: partage, configIf: partage, privileged: partage,
          user: new CommandTrie(),
        });
      },
      {
        modes: ['config'], minPrivilege: 15,
        undoFromNegatedPaths: true,
        skip: (path) => !DAI_CHEMINS.has(path.replace(/^no /, '')),
        modesFor: (path) => DAI_MODES[path.replace(/^no /, '')],
        minPrivilegeFor: privilegeSelonModes(DAI_MODES),
        argumentFor: (path) => DAI_PLACES[path],
      },
    );
  }

  private vtpConfigSpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => this.registerVtpCommands(collector as unknown as CommandTrie),
      {
        modes: ['config'], minPrivilege: 15,
        undoFromNegatedPaths: true,
        argumentFor: (path) => VTP_PLACES[path],
      },
    );
  }

  private dot1xSpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => {
        const partage = collector as unknown as CommandTrie;
        this.registerDot1x({ config: partage, configIf: partage, privileged: partage });
      },
      {
        modes: ['config-if'], minPrivilege: 15,
        undoFromNegatedPaths: true,
        modesFor: (path) => DOT1X_MODES[path.replace(/^no /, '')],
        minPrivilegeFor: privilegeSelonModes(DOT1X_MODES),
        argumentFor: (path) => DOT1X_PLACES[path],
        keywordsFor: toutesLesSuites,
      },
    );
  }

  private switchportL2Specs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => this.registerConfigIfCommands(collector as unknown as CommandTrie),
      {
        modes: ['config-if'], minPrivilege: 15,
        undoFromNegatedPaths: true,
        skip: (path) => !/^(no )?switchport /.test(path) && !CONFIG_IF_AUTRES.has(path),
        argumentFor: (path) => SWITCHPORT_PLACES[path] ?? undefined,
        restDescriptionFor: (path) => path === 'description'
          ? 'Up to 240 characters describing this interface' : undefined,
        keywordsFor: (path) => SWITCHPORT_KEYWORDS[path] ?? toutesLesSuites(path),
      },
    );
  }

  private portSecuritySpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => this.registerPortSecurityOn(collector as unknown as CommandTrie),
      {
        modes: ['config-if'], minPrivilege: 15,
        undoFromNegatedPaths: true,
        skip: (path) => path.startsWith('ip '),
        argumentFor: (path) => PORT_SECURITY_PLACES[path] ?? null,
        keywordsFor: (path) => PORT_SECURITY_KEYWORDS[path],
      },
    );
  }

  protected override socleLegends(): SocleLegend[] {
    return [
      ...super.socleLegends(),
      [['show', 'spanning-tree', 'pathcost'], 'Path cost method'],
      /*
       * Un noeud sans commande herite de la description de son premier
       * descendant : `private-vlan` s'annoncait donc par les mots de son
       * association, c'est-a-dire par UNE de ses branches pour le nom de
       * TOUTES.
       */
      [['private-vlan'], 'Configure the private VLAN role or association'],
      ...VLAN_ACCESS_MAP_LEGENDS.map(
        ([chemin, legende, modes]) => [chemin, legende, modes] as SocleLegend),
      ...MST_CONFIG_LEGENDS.map(
        ([chemin, legende, modes]) => [chemin, legende, modes] as SocleLegend),
      [['errdisable'], 'Error disable recovery configuration'],
      [['errdisable', 'recovery'], 'Configure error disable recovery'],
      [['errdisable', 'recovery', 'cause'],
        'Cause of the err-disable condition to recover from'],
    ];
  }

  private registerMacTableCommands(t: CommandTrie): void {
    t.registerGreedy('show mac address-table', 'Display MAC address table', (args) => {
      const a = args.map(x => x.toLowerCase());
      if (a[0] === 'count') return this.showMACAddressTableCount(this.d());
      if (a[0] === 'aging-time') return this.showMACAddressTableAgingTime(this.d());
      const filter: { vlan?: number; port?: string; address?: string; type?: 'static' | 'dynamic' } = {};
      let i = 0;
      if (a[i] === 'dynamic' || a[i] === 'static') { filter.type = a[i] as 'static' | 'dynamic'; i++; }
      else if (a[i] === 'multicast') i++;
      if (a[i] === 'vlan' && a[i + 1] && /^\d+$/.test(a[i + 1])) filter.vlan = parseInt(a[i + 1], 10);
      else if (a[i] === 'interface' && args[i + 1]) {
        const pn = this.resolveInterfaceName(args.slice(i + 1).join(' '));
        if (!pn) return `% Invalid interface`;
        filter.port = pn;
      }
      else if (a[i] === 'address' && args[i + 1]) {
        if (MACAddress.tryParse(args[i + 1]) === null) throw new CliInvalidInput({ token: args[i + 1] });
        filter.address = args[i + 1];
      }
      return this.showMACAddressTable(this.d(), Object.keys(filter).length ? filter : undefined);
    });

    t.registerGreedy('clear mac address-table', 'Clear MAC address table entries', (args) => {
      const a = args.map(x => x.toLowerCase());
      let i = 0;
      if (a[i] === 'dynamic') i++;
      const filter: { vlan?: number; port?: string } = {};
      if (a[i] === 'vlan' && a[i + 1] && /^\d+$/.test(a[i + 1])) {
        filter.vlan = parseInt(a[i + 1], 10);
      } else if (a[i] === 'interface' && args[i + 1]) {
        const pn = this.resolveInterfaceName(args[i + 1]);
        if (!pn) return `% Invalid interface name "${args[i + 1]}"`;
        filter.port = pn;
      }
      this.d().clearDynamicMACEntries(Object.keys(filter).length ? filter : undefined);
      return '';
    });

  }

  private registerDaiShowCommands(t: CommandTrie): void {
    t.registerGreedy('show dtp', 'Display DTP information', (args) => {
      const dtp = this.requireDtp();
      const ports = this.d().getPortNames();
      if (args[0]?.toLowerCase() === 'interface' && args[1]) {
        const name = this.resolveInterfaceName(args.slice(1).join(' ')) ?? args.slice(1).join(' ');
        if (!this.d().getPort(name)) return `% Invalid interface "${args.slice(1).join(' ')}"`;
        const s = dtp.getPortState(name);
        return [
          `DTP information for ${name}:`,
          `  TOS/TAS/TNS:                            ${s.operationalMode === 'trunk' ? 'TRUNK' : 'ACCESS'}/${this.dtpAdminLabel(s.adminMode)}/NONE`,
          `  TOT/TAT/TNT:                            ${s.trunkEncapsulation.toUpperCase()}/NEGOTIATE/NONE`,
          `  Neighbor address 1:                     ${s.peerMac ?? '000000000000'}`,
          `  Neighbor address 2:                     000000000000`,
          `  Hello timer expiration (sec/state):     0/RUNNING`,
          `  Access timer expiration (sec/state):    never/STOPPED`,
          `  Negotiation timer expiration (sec/st):  never/STOPPED`,
          `  Multidrop timer expiration (sec/state): never/STOPPED`,
          `  FSM state:                              S6:TRUNK`,
        ].join('\n');
      }
      const lines = ['Global DTP information', `  Sending DTP Hello packets every ${dtp.getConfig().helloSec} seconds`, '  Dynamic Trunk timeout is 300 seconds', ''];
      lines.push('Interface       Mode             Status         Negotiation');
      lines.push('--------------- ---------------- -------------- -----------');
      for (const p of ports) {
        const s = dtp.getPortState(p);
        const negotiation = s.adminMode === 'access' || s.nonegotiate ? 'off' : 'on';
        lines.push(
          `${padToWidth(this.abbreviateInterface(p), 16)}${padToWidth(this.dtpAdminLabel(s.adminMode), 17)}` +
          `${padToWidth(s.operationalMode, 15)}${negotiation}`,
        );
      }
      return lines.join('\n');
    });

    t.register('show ip arp inspection', 'Display DAI status', () => this.showArpInspection(this.d()));
    t.registerGreedy('show ip arp inspection vlan', 'Display DAI per VLAN', (args) =>
      this.showArpInspectionVlan(this.d(), args.join(',')));
    t.register('show ip arp inspection statistics', 'Display DAI counters', () =>
      this.showArpInspectionStats(this.d()));
    t.register('show ip arp inspection log', 'Display DAI log buffer', () =>
      this.showArpInspectionLog(this.d()));
    t.register('show ip arp inspection interfaces', 'Display DAI per interface', () =>
      this.showArpInspectionIfs(this.d()));
    t.register('show arp access-list', 'Display ARP ACLs', () => this.showArpAcls(this.d()));
    t.register('show errdisable recovery', 'Display errdisable recovery state', () => this.showErrdisableRecovery());
    t.registerGreedy('show ip device tracking', 'Display IP device tracking table', (args) =>
      this.showIpDeviceTracking(this.d(), args));
  }

  private registerVlanShowCommands(t: CommandTrie): void {
    t.register('show vlan summary', 'Display VLAN count summary', () => {
      const ids = [...this.d().getVLANs().keys()];
      const extended = ids.filter((id) => id >= 1006).length;
      const normal = ids.length - extended;
      return [
        `Number of existing VLANs          : ${ids.length}`,
        `Number of existing VTP VLANs      : ${normal}`,
        `Number of existing extended VLANs : ${extended}`,
      ].join('\n');
    });

    t.register('show vlan brief', 'Display VLAN summary', () => {
      return this.showVlanBrief(this.d());
    });

    t.register('show vlan', 'Display VLAN information', () => {
      return this.showVlanFull(this.d());
    });

    t.registerGreedy('show vlan private-vlan', 'Display private VLAN information', (args) => {
      const type = args[0]?.toLowerCase();
      if (type === 'type') return this.privateVlanTable(this.d()).join('\n');
      if (type !== undefined && type !== 'isolated' && type !== 'community') return "% Invalid input detected at '^' marker.";
      return this.privateVlanTable(this.d(), type).join('\n');
    });

    t.registerGreedy('show vlan id', 'Display a VLAN by id', (args) => {
      const id = parseInt(args[0], 10);
      if (isNaN(id)) return '% Invalid VLAN id';
      return this.showVlanBrief(this.d(), { id });
    });

    t.requireArgs('show vlan name', 1);
    t.registerGreedy('show vlan name', 'Display a VLAN by name', (args) => {
      if (!args[0]) return CISCO_ERRORS.INCOMPLETE;
      return this.showVlanBrief(this.d(), { name: args[0] });
    });

    t.registerGreedy('show vlan access-map', 'Display VLAN access maps',
      (args) => this.showVlanAccessMap(args[0]));
    t.registerGreedy('show vlan filter', 'Display VLAN filters',
      (args) => this.showVlanFilter(args[0]));
  }

  private registerVtpShowCommands(t: CommandTrie): void {
    t.register('show vtp password', 'Display the VTP password', () => {
      const cfg = this.requireVtp().getConfig();
      return cfg.password
        ? `VTP Password: ${cfg.password}`
        : 'The VTP password is not configured.';
    });
    t.register('show vtp status', 'Display VTP status', () => {
      const cfg = this.requireVtp().getConfig();
      const numVlans = this.d().getVLANs().size;
      const deviceId = this.formatMacCisco(new MACAddress(cfg.updaterMac));
      const updaterIp = cfg.lastUpdaterIdentity;
      const modifiedAt = cfg.lastUpdateTimestamp ? this.formatVtpTimestamp(cfg.lastUpdateTimestamp) : '0-0-00 00:00:00';
      return [
        `VTP Version capable             : 1 to 2`,
        `VTP version running             : ${cfg.version}`,
        `VTP Domain Name                 : ${cfg.domain || '<empty>'}`,
        `VTP Pruning Mode                : ${cfg.pruning ? 'Enabled' : 'Disabled'}`,
        `VTP Traps Generation            : Disabled`,
        `Device ID                       : ${deviceId}`,
        `Configuration last modified by ${updaterIp} at ${modifiedAt}`,
        `Local updater ID is ${updaterIp} on interface Vl1 (lowest numbered VLAN interface found)`,
        ``,
        `Feature VLAN:`,
        `--------------`,
        `VTP Operating Mode              : ${cfg.mode.charAt(0).toUpperCase() + cfg.mode.slice(1)}${cfg.version === 3 && cfg.primaryServer ? ', Primary Server' : ''}`,
        `Maximum VLANs supported locally : ${cfg.version === 3 ? 4094 : 1005}`,
        `Number of existing VLANs        : ${numVlans}`,
        `Configuration Revision          : ${cfg.revision}`,
      ].join('\n');
    });
    t.register('show vtp counters', 'Display VTP counters', () => {
      return 'VTP statistics:\nSummary advertisements received    : 0\nSubset advertisements received     : 0\nRequest advertisements received    : 0\nSummary advertisements transmitted : 0\nSubset advertisements transmitted  : 0\nRequest advertisements transmitted : 0\nNumber of config revision errors   : 0\nNumber of config digest errors     : 0';
    });
    t.register('show vtp devices', 'Display VTP devices in the domain', () => {
      const cdp = (this.d() as unknown as { getCdpAgent?: () => import('../../cdp/CdpAgent').CdpAgent }).getCdpAgent?.();
      const switches = (cdp?.getNeighbors() ?? []).filter(n => n.remoteType.startsWith('switch'));
      if (switches.length === 0) {
        return 'Retrieving device ID with revision > 0 from the ring...\nNo device found.';
      }
      const lines = [
        'Retrieving information from the VTP domain...',
        '',
        'Device ID          Platform           Local Interface',
        '----------------   ----------------   ----------------',
      ];
      for (const n of switches) {
        lines.push(`${padToWidth(n.remoteHost, 19)}${padToWidth(n.remotePlatform, 19)}${this.abbreviateInterface(n.localPort)}`);
      }
      return lines.join('\n');
    });
  }

  private registerStpShowCommands(t: CommandTrie): void {
    t.register('show spanning-tree summary', 'STP summary', () => {
      const sw = this.d();
      const agent = (sw as unknown as { getStpAgent?: () => import('../../stp/StpAgent').StpAgent }).getStpAgent?.();
      const stpStates = sw._getSTPStates();
      const ports = sw._getPortsInternal();
      const rootVlans = [...sw.getVLANs().keys()]
        .sort((a, b) => a - b)
        .filter(v => agent?.isRootForVlan(v) ?? false)
        .map(v => `VLAN${String(v).padStart(4, '0')}`);
      const rootForVlan = rootVlans.length ? rootVlans.join(', ') : 'none';
      let blocking = 0, listening = 0, learning = 0, forwarding = 0;
      for (const [name, state] of stpStates) {
        const port = ports.get(name);
        if (!port?.isOperationallyUp()) continue;
        if (state === 'blocking') blocking++;
        else if (state === 'listening') listening++;
        else if (state === 'learning') learning++;
        else if (state === 'forwarding') forwarding++;
      }
      const total = blocking + listening + learning + forwarding;
      const g = agent?.getGlobalStp();
      const onOff = (b: boolean | undefined) => (b ? 'is enabled' : 'is disabled');
      return [
        `Switch is in ${this.stpMode} mode`,
        `Root bridge for: ${rootForVlan}`,
        `Extended system ID           is enabled`,
        `Portfast Default             ${onOff(g?.portfastDefault)}`,
        `PortFast BPDU Guard Default  ${onOff(g?.bpduGuardGlobal)}`,
        `Portfast BPDU Filter Default ${onOff(g?.bpduFilterGlobal)}`,
        `Loopguard Default            ${onOff(g?.loopGuardGlobal)}`,
        `UplinkFast                   ${onOff(g?.uplinkFast)}`,
        `BackboneFast                 ${onOff(g?.backboneFast)}`,
        `Configured Pathcost method used is ${agent?.getPathcostMethod() ?? 'short'}`,
        ``,
        `Name                   Blocking Listening Learning Forwarding STP Active`,
        `---------------------- -------- --------- -------- ---------- ----------`,
        `VLAN0001               ${padToWidth(String(blocking), 8, 'right')} ${padToWidth(String(listening), 9, 'right')} ${padToWidth(String(learning), 8, 'right')} ${padToWidth(String(forwarding), 10, 'right')} ${padToWidth(String(total), 10, 'right')}`,
      ].join('\n');
    });
    t.register('show spanning-tree mst configuration', 'MST region config', () =>
      this.showMstConfig());
    t.register('show spanning-tree mst configuration digest', 'MST region digest', () =>
      this.showMstConfig(true));
    t.registerGreedy('show spanning-tree interface', 'STP for an interface', (a) => {
      const name = this.resolvePortName(a.join(' ')) ?? a.join(' ');
      const lines = [...this.ifStp.get(name)?.values() ?? []];
      return `${name}\n` + (lines.length ? lines.join('\n') : '  (default STP settings)');
    });
    t.register('show spanning-tree', 'Display spanning tree state', () => this.showSpanningTree(this.d()));
    t.register('show spanning-tree detail', 'Detailed STP state', () => this.showStpDetail(this.d()));
    t.register('show spanning-tree root', 'STP root bridge info', () => this.showStpRoot(this.d()));
    t.register('show spanning-tree bridge', 'STP local bridge info', () => this.showStpBridge(this.d()));
    t.register('show spanning-tree blockedports', 'STP blocked ports', () => this.showStpBlockedPorts(this.d()));
    t.registerGreedy('show spanning-tree vlan', 'STP for a VLAN', (a) => {
      const id = parseInt(a[0], 10);
      if (isNaN(id)) return this.showSpanningTree(this.d());
      if (a[1]?.toLowerCase() === 'detail') return this.showStpDetail(this.d(), id);
      if (a[1]?.toLowerCase() === 'bridge') return this.showStpBridge(this.d(), id);
      if (a[1]?.toLowerCase() === 'root') return this.showStpRoot(this.d(), id);
      return this.showSpanningTree(this.d(), id);
    });
    t.register('show spanning-tree summary totals', 'STP summary totals', () =>
      `Switch is in ${this.stpMode} mode\n` +
      `Root bridge for: ${this.stpAgentOf(this.d())?.isRoot() ? 'VLAN0001' : 'none'}\n` +
      `                     Blocking Listening Learning Forwarding STP Active\n` +
      `-------------------- -------- --------- -------- ---------- ----------\n` +
      `1 vlan               ${this.stpSummaryCounts(this.d())}`);
    t.register('show spanning-tree inconsistentports', 'STP inconsistent ports', () => {
      const agent = this.stpAgentOf(this.d());
      const bad: string[] = [];
      for (const [portName] of this.d()._getSTPStates()) {
        if (agent?.isRootInconsistent(portName)) bad.push(this.abbreviateInterface(portName));
      }
      return [
        'Name                 Interface                Inconsistency',
        '-------------------- ------------------------ ------------------',
        ...bad.map((p) => `VLAN0001             ${padToWidth(p, 24)} Root Inconsistent`),
        '',
        `Number of inconsistent ports (segments) in the system : ${bad.length}`,
      ].join('\n');
    });
    t.register('show spanning-tree active', 'STP state on active interfaces', () =>
      this.showSpanningTree(this.d()));
    t.register('show spanning-tree pathcost method', 'STP default path-cost method', () =>
      `Spanning tree default pathcost method used is ${this.stpAgentOf(this.d())?.getPathcostMethod() ?? 'short'}`);
    t.registerGreedy('show spanning-tree mst', 'MST instance state', (a) => {
      if (a[0]?.toLowerCase() === 'configuration') return this.showMstConfig();
      if (!a[0]) return this.showMstInstances();
      const id = parseInt(a[0], 10);
      if (isNaN(id)) return CISCO_ERRORS.INVALID_INPUT;
      return this.showMstInstances(id);
    });
  }


  /**
   * Ce qu'un Catalyst ajoute a la famille `debug` du socle.
   *
   * Elles etaient enregistrees sur le trie a cote d'une famille qui vit
   * au socle — donc l'aide venait d'un cote et l'execution pouvait venir
   * de l'autre. Les declarer ICI leur donne ce qui leur manquait : trois
   * d'entre elles ne prennent AUCUN argument, et le glouton du trie
   * acceptait pourtant `debug link-state zorglub` en silence.
   *
   * `mac-address-table` est l'orthographe heritee de la meme commande ;
   * elle vise le meme drapeau, et la garder est ce qui fait qu'une
   * configuration ancienne se relit.
   */
  protected override debugPairs(): DebugPair[] {
    const svc = () => this.switchDebug();
    const portee = (
      chemin: readonly string[], nom: string, cle: string,
      sousMots: readonly DebugSubKeyword[] = [],
    ): DebugPair => ({
      path: [...chemin], description: `Enable ${nom} debugging`,
      undoDescription: `Disable ${nom} debugging`,
      ...(sousMots.length === 0 ? {} : { subKeywords: sousMots }),
      enable: (args) => svc()?.enableScope(
        sousMots.length === 0 ? cle : `${cle} ${args.join(' ') || 'all'}`) ?? '',
      disable: (args) => svc()?.disableScope(
        sousMots.length === 0 ? cle : `${cle} ${args.join(' ') || 'all'}`) ?? '',
    });

    return [
      ...debugPairsKnownBy(super.debugPairs(), (c) => categoryOnPlatform(c, 'switch')),
      portee(['debug', 'spanning-tree'], 'STP', 'spanning-tree', [
        { keyword: 'all', description: 'All STP debugging', category: 'stp.events' },
        { keyword: 'bpdu', description: 'STP BPDU', category: 'stp.bpdu' },
        { keyword: 'events', description: 'STP events', category: 'stp.events' },
      ]),
      portee(['debug', 'mac', 'address-table'], 'MAC table', 'mac'),
      portee(['debug', 'mac-address-table'], 'MAC table', 'mac'),
      portee(['debug', 'link-state'], 'link-state', 'link'),
    ];
  }

  private switchDebug(): import('../router/diag/RouterDebugService').RouterDebugService | undefined {
    return (this.d() as unknown as { getDebugService?: () => import('../router/diag/RouterDebugService').RouterDebugService }).getDebugService?.();
  }

  private showMstConfig(withDigest = false, enAttente = false): string {
    const agent = this.stpAgentOf(this.d());
    const region = enAttente ? agent?.getPendingMstRegion() : agent?.getMstRegion();
    const instances = region?.instances ?? new Map<number, ReadonlySet<number>>();
    const ml: string[] = [
      'Name      [' + (region?.name ?? '') + ']',
      'Revision  ' + (region?.revision ?? 0) + '     Instances configured ' +
        (instances.size + 1),
    ];
    if (withDigest) {
      ml.push(`Digest              0x${mstConfigDigest(instances)}`);
      return ml.join('\n');
    }
    ml.push(
      '-------------------------------------------------------------',
      'Instance  Vlans mapped',
      '--------  -------------------------------------------------',
      `0         ${compactVlanList(vlansMappedToInstanceZero(instances))}`,
    );
    for (const [id, v] of [...instances].sort((a, b) => a[0] - b[0])) ml.push(`${padToWidth(String(id), 10)}${compactVlanList(v)}`);
    return ml.join('\n');
  }

  private showMstInstances(filter?: number): string {
    const sw = this.d();
    const agent = this.stpAgentOf(sw);
    if (!agent) return '';
    const region = agent.getMstRegion();
    const mac = this.formatMacCisco(new MACAddress(agent.ownBridgeId().mac));
    const ports = sw._getPortsInternal();
    const ids = [0, ...[...region.instances.keys()].sort((a, b) => a - b)];
    const blocks: string[] = [];
    for (const id of ids) {
      if (filter !== undefined && id !== filter) continue;
      const mapped = id === 0
        ? (region.instances.size ? 'all VLANs not explicitly mapped' : '1-4094')
        : (region.instances.get(id) ?? '');
      const prio = agent.getMstInstancePriority(id);
      const block = [
        `##### MST${id}    vlans mapped:   ${mapped}`,
        `Bridge        address ${mac}  priority  ${prio + id} (${prio} sysid ${id})`,
        '',
        'Interface        Role  Sts  Cost      Prio.Nbr  Type',
        '---------------- ----  ---  --------  --------  ----',
      ];
      let idx = 0;
      for (const name of sw.getPortNames()) {
        idx += 1;
        const port = ports.get(name);
        if (!port?.isOperationallyUp()) continue;
        // CIST (0) spans every region port regardless of VLAN mapping;
        // a named MSTI only lists ports actually carrying one of its VLANs.
        if (id !== 0 && !agent.portCarriesVlan(name, id)) continue;
        const role = agent.getPortRoleForInstance(id, name);
        const roleLabel = role === 'root' ? 'Root' : role === 'alternate' ? 'Altn'
          : role === 'backup' ? 'Back' : 'Desg';
        const sts = agent.getForwardStateForInstance(id, name) === 'forwarding' ? 'FWD' : 'BLK';
        const cost = agent.getPortCostForInstance(id, name);
        const linkType = agent.getPortLinkType(name) === 'shared' ? 'Shr' : 'P2p';
        block.push(`${padToWidth(this.abbreviateInterface(name), 17)}${padToWidth(roleLabel, 6)}${padToWidth(sts, 5)}${padToWidth(String(cost), 10)}${padToWidth(`128.${idx}`, 10)}${linkType}`);
      }
      blocks.push(block.join('\n'));
    }
    if (filter !== undefined && blocks.length === 0) {
      return `% MST instance ${filter} is not configured`;
    }
    return blocks.join('\n\n');
  }

  private resolvePortName(input: string): string | null {
    return resolveCiscoInterfaceName(this.d().getPortNames(), input);
  }

  /**
   * `<mac> vlan <n> interface <if>` — rend le triplet, ou le message de
   * refus d'IOS. Le VLAN doit exister et le port aussi : poser une
   * entrée statique vers un port absent créerait un trou noir muet.
   */
  private parseStaticMacArgs(args: string[]):
  { mac: string; vlan: number; port: string; ports: string[] } | string {
    const mac = args[0] ?? '';
    if (!/^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i.test(mac)) {
      return '% Invalid MAC address (expected H.H.H)';
    }
    const iVlan = args.indexOf('vlan');
    const iIf = args.findIndex((a) => a === 'interface');
    if (iVlan < 0 || !args[iVlan + 1]) return CISCO_ERRORS.INCOMPLETE;
    const vlan = parseInt(args[iVlan + 1], 10);
    if (Number.isNaN(vlan) || vlan < 1 || vlan > 4094) return '% Invalid VLAN id';
    if (!this.d().getVLANs().has(vlan)) return `% VLAN ${vlan} does not exist`;
    if (iIf < 0 || !args[iIf + 1]) return CISCO_ERRORS.INCOMPLETE;
    const names: string[] = [];
    for (const word of args.slice(iIf + 1)) {
      if (names.length > 0 && !/\d/.test(names[names.length - 1])) names[names.length - 1] += ` ${word}`;
      else names.push(word);
    }
    const ports: string[] = [];
    for (const name of names) {
      const resolved = this.resolvePortName(name);
      if (!resolved) return `% Invalid interface ${name}`;
      ports.push(resolved);
    }
    if (ports.length > 1 && (parseInt(mac.slice(0, 2), 16) & 1) === 0) {
      return '% Only static multicast addresses can point to multiple interfaces.';
    }
    return { mac: mac.toLowerCase(), vlan, port: ports[0], ports };
  }

  private echoHost(): EchoHost {
    return {
      pingWithoutTarget: () => '% Ping requires a target IP address.',
      runPing: (demande) => this.handlePing(demande),
      tracerouteWithoutTarget: () => '',
      runTraceroute: () => '',
    };
  }

  /**
   * Drive a management-plane ping from an SVI. Uses the shared async pipeline
   * (`_pendingAsync`) and the shared IOS renderer, exactly like the router.
   */
  private resolvePingSourceInterface(source: string): string | { refus: string } {
    const vlan = /^vl(?:an)?(\d+)$/i.exec(source)?.[1];
    if (vlan === undefined) return source;
    const svi = this.d().getSvi(parseInt(vlan, 10));
    if (!svi || !svi.ip) {
      return { refus: `% Source interface Vlan${vlan} has no IP address assigned` };
    }
    return svi.ip.toString();
  }

  private handlePing(parsed: ParsedPing): string {
    let sourceIP = parsed.sourceIP;
    if (sourceIP) {
      const resolved = this.resolvePingSourceInterface(sourceIP);
      if (typeof resolved !== 'string') return resolved.refus;
      sourceIP = resolved;
    }
    const device = this.d();
    this._pendingAsync = resolveHostnameFor(device, parsed.target).then((address) => {
      if (address === null) return UNKNOWN_TARGET;
      return device
        .executePingSequence(new IPAddress(address), parsed.count, parsed.timeoutMs, sourceIP ?? undefined,
          { sizeBytes: parsed.sizeBytes, df: parsed.df })
        .then(results => formatCiscoPing(address, parsed.count, parsed.timeoutMs, results, parsed.sizeBytes,
          { source: sourceIP ?? undefined, df: parsed.df }));
    });
    return '';
  }

  // ─── Privileged Commands ──────────────────────────────────────────

  private registerPrivilegedCommands(): void {

    // `show storm-control` — la configuration était acceptée et
    // rangée (elle revient dans `show running-config interface`), mais
    // aucune vue ne la lisait. Les seuils affichés sont donc les vrais.
    //
    // Ce qui est honnête de dire : la colonne « Current » reste à 0.00%
    // parce qu'il n'existe pas de compteur de débit par port et par type
    // de trafic dans le plan de données. Inventer un pourcentage courant
    // serait la seule façon de mentir ici ; le seuil, lui, est exact.

    this.registerEtherchannelShowRest();
  }

  private showEtherchannel(args: string[]): string {
    {
      const lacp = this.requireLacp();
      const groups = lacp.getAllGroups();
      if (args[0]?.toLowerCase() === 'summary' || args.length === 0) {
        const lines = [
          'Flags:  D - down        P - bundled in port-channel',
          '        I - stand-alone s - suspended',
          '        H - Hot-standby (LACP only)',
          '        R - Layer3      S - Layer2',
          '        U - in use      f - failed to allocate aggregator',
          '',
          '        M - not in use, minimum links not met',
          '        u - unsuitable for bundling',
          '        w - waiting to be aggregated',
          '        d - default port',
          '',
          '',
          `Number of channel-groups in use: ${groups.length}`,
          `Number of aggregators:           ${groups.length}`,
          '',
          'Group  Port-channel  Protocol    Ports',
          '------+-------------+-----------+-----------------------------------------------',
        ];
        const portsPerLine = 3;
        for (const g of groups) {
          const protocol = g.members.every(m => m.mode === 'on') ? '-' : 'LACP';
          const ports = g.members.map(m => {
            const flag = m.bundled ? 'P'
              : this.d().getPort(m.portName)?.isOperationallyUp() !== true ? 'D'
              : m.state === 'standby' ? 'H'
              : m.state === 'standalone' ? 'I' : 's';
            return padToWidth(`${this.abbreviateInterface(m.portName)}(${flag})`, 15);
          });
          const inUse = g.members.some(m => m.bundled) ? 'U' : 'D';
          const bundle = `${this.abbreviateInterface(g.name)}(S${inUse})`;
          const head = `${padToWidth(String(g.id), 7)}${padToWidth(bundle, 16)}${padToWidth(protocol, 10)}`;
          for (let i = 0; i < Math.max(ports.length, 1); i += portsPerLine) {
            const lead = i === 0 ? head : ' '.repeat(head.length);
            lines.push(`${lead}${ports.slice(i, i + portsPerLine).join('')}`.trimEnd());
          }
        }
        return lines.join('\n');
      }
      if (args[0]?.toLowerCase() === 'detail') {
        const out: string[] = [];
        for (const g of groups) {
          out.push(`Group: ${g.id}`);
          out.push(`Port-channels in the group: 1`);
          out.push(`Port-channel: ${g.name}`);
          out.push(`Number of ports = ${g.members.length}`);
          for (const m of g.members) {
            const port = this.d().getPort(m.portName);
            out.push(`  Port: ${m.portName}`);
            out.push(`    Status: ${m.bundled ? 'bundled' : m.state}`);
            const limites = lacp.getGroupLimits(g.id);
            if (m.state === 'standby') {
              out.push(`    Hot-standby (max-bundle ${limites.maxLinks})`);
            }
            out.push(`    Mode: ${m.mode}`);
            out.push(`    Partner: ${m.partner?.systemId ?? 'none'}`);
            out.push(`    Link: ${port?.getIsUp() ? 'up' : 'down'}`);
          }
        }
        return out.length > 0 ? out.join('\n') : 'No EtherChannel groups configured';
      }
      if (args[0]?.toLowerCase() === 'load-balance') {
        return 'EtherChannel Load-Balancing Configuration:\n'
          + `        ${lacp.getLoadBalance()}`;
      }
      if (args[0]?.toLowerCase() === 'port-channel'
        || args[1]?.toLowerCase() === 'port-channel') {
        const vise = /^\d+$/.test(args[0] ?? '') ? Number(args[0]) : null;
        const out: string[] = ['Port-channels in the group:', '----------------------'];
        for (const g of groups) {
          if (vise !== null && g.id !== vise) continue;
          const actifs = g.members.filter(m => m.bundled);
          out.push('');
          out.push(`Port-channel: ${g.name}    (Primary Aggregator)`);
          out.push('');
          out.push(`Age of the Port-channel   = 0d:00h:00m:00s`);
          out.push(`Logical slot/port   = 16/${g.id}   Number of ports = ${actifs.length}`);
          out.push(`Port state          = Port-channel Ag-Inuse`);
          out.push(`Protocol            =   ${actifs.length > 0 && g.members.some(m => m.mode !== 'on') ? 'LACP' : '-'}`);
          out.push(`Port security       = Disabled`);
        }
        return out.length > 2 ? out.join('\n') : 'No EtherChannel groups configured';
      }
      return 'EtherChannel: no detail';
    }
  }

  private registerEtherchannelShowRest(): void {
    // `show interfaces counters [<if>]` — registered on the `counters`
    // node itself (already created, actionless, by the shared `show
    // interfaces counters errors` registration above) so it gets an
    // action too. Without this, `show interfaces` counters` and `...
    // counters <if>` fell into that actionless intermediate node and
    // dead-ended on "% Incomplete command." — the trie's own child-first
    // lookahead (CommandTrie.ts) still routes `... counters errors`
    // through to its own leaf action underneath, unaffected.

    this.privilegedTrie.register('write', 'Save running-config to startup-config', () => {
      return this.d().writeMemory();
    });

  }

  /**
   * Declare the sub-keywords that greedy `show` handlers parse internally
   * so Tab/`?` can complete them (e.g. `show interfaces status`). Purely
   * additive — execution is unchanged. Called at the end of the
   * constructor, after every command family is registered.
   */
  private registerShowCompletionKeywords(): void {
    const t = this.privilegedTrie;
    t.addCompletionKeywords('show interfaces', [
      { keyword: 'status', description: 'Interface line status' },
      { keyword: 'switchport', description: 'Switchport (L2) configuration' },
      { keyword: 'counters', description: 'Interface traffic counters' },
      { keyword: 'description', description: 'Interface descriptions' },
      { keyword: 'trunk', description: 'Trunk ports' },
    ]);
    t.addCompletionKeywords('show mac address-table', [
      { keyword: 'dynamic', description: 'Dynamic MAC entries' },
      { keyword: 'static', description: 'Static MAC entries' },
      { keyword: 'multicast', description: 'Multicast MAC entries' },
      { keyword: 'vlan', description: 'Entries for a given VLAN' },
      { keyword: 'interface', description: 'Entries for a given interface' },
      { keyword: 'address', description: 'A specific MAC address' },
      { keyword: 'count', description: 'MAC address count' },
    ]);
    t.addCompletionKeywords('show etherchannel', [
      { keyword: 'summary', description: 'One-line summary per channel-group' },
      { keyword: 'detail', description: 'Detailed EtherChannel state' },
      { keyword: 'port-channel', description: 'Port-channel information' },
    ]);
    t.addCompletionKeywords('show monitor session', [
      { keyword: 'all', description: 'All SPAN sessions' },
    ]);
  }

  private registerVlanEntry(trie: CommandTrie): void {
    trie.registerGreedy('vlan', 'VLAN configuration', (args) => {
      const lus = analyserListeVlan(args);
      if ('erreur' in lus) return lus.erreur;
      const ids = lus.ids;
      if (ids.some(i => i > 1005) && this.optionalVtp()?.allowsExtendedRangeVlans() === false) {
        return '% Extended-range VLANs require VTP version 3 or transparent mode';
      }
      let created = false;
      for (const id of ids) if (!this.d().getVLAN(id)) { this.d().createVLAN(id); created = true; }
      if (created) this.optionalVtp()?.onLocalVlanChange();
      this.selectedVlan = ids[0];
      this.namesOneVlan = ids.length === 1;
      this.mode = 'config-vlan';
      return '';
    });

    trie.registerGreedy('no vlan', 'Delete a VLAN', (args) => {
      const lus = analyserListeVlan(args);
      if ('erreur' in lus) return lus.erreur;
      if (lus.ids.includes(1)) return '% Default VLAN 1 may not be deleted.';

      const absents: number[] = [];
      let supprime = false;
      for (const id of lus.ids) {
        if (this.d().deleteVLAN(id)) supprime = true;
        else absents.push(id);
      }
      if (supprime) this.optionalVtp()?.onLocalVlanChange();
      return absents.length === 0 ? '' : `% VLAN ${absents[0]} not found.`;
    });
    trie.register('vlan dot1q tag native',
      'Tag the native VLAN on every 802.1Q trunk', () => {
        this.d().setDot1qTagNative(true);
        return '';
      });

    trie.register('no vlan dot1q tag native',
      'Send the native VLAN untagged on 802.1Q trunks', () => {
        this.d().setDot1qTagNative(false);
        return '';
      });

    trie.requireArgs('vlan', 1);
    trie.requireArgs('no vlan', 1);
  }

  private vlanEntrySpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) => this.registerVlanEntry(collector as unknown as CommandTrie),
      {
        modes: ['config', 'config-vlan'], minPrivilege: 15,
        undoFromNegatedPaths: true,
        argumentFor: (path) => (path.startsWith('vlan dot1q') ? null : {
          name: 'ids', type: 'REST', range: [1, 4094], rangeIsAdvisory: true,
          description: 'ISL VLAN IDs 1-4094',
        }),
      });
  }

  // ─── Config Commands ──────────────────────────────────────────────

  protected override renduIpInterface(cible: string): string {
    const args = cible.trim().split(/\s+/).filter(Boolean);
    if (args[0]?.toLowerCase() === 'brief') return this.showIpInterfaceBrief();
    if (args.length === 0) return this.showIpInterfaceAll();
    return this.showIpInterfaceVerbose(args.join(' '));
  }

  private registerMacTableConfig(trie: CommandTrie): void {
    trie.registerGreedy('mac address-table aging-time', 'Set MAC address aging time', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      const seconds = parseInt(args[0], 10);
      if (isNaN(seconds) || seconds < 0) return '% Invalid aging time';
      this.d().setMACAgingTime(seconds);
      return '';
    });

    // `mac address-table static <mac> vlan <n> interface <if>` — le sujet
    // déclaré d'une suite de debug de 346 étapes, et refusé jusqu'ici.
    // Le moteur, lui, était complet : `Switch.addStaticMAC` existe, le
    // type `static` est dans le modèle, et l'apprentissage respecte déjà
    // une entrée statique (elle n'est ni vieillie ni écrasée). Seule la
    // commande manquait (audit 11, §4.2).
    trie.registerGreedy('mac address-table learning', 'Enable MAC learning', (args) => {
      const r = this.parseMacLearningArgs(args);
      if (typeof r === 'string') return r;
      if (r.vlan !== undefined) this.d().setVlanMacLearning(r.vlan, true);
      if (r.iface !== undefined) this.d().setPortMacLearning(r.iface, true);
      return '';
    });
    trie.registerGreedy('no mac address-table learning', 'Disable MAC learning', (args) => {
      const r = this.parseMacLearningArgs(args);
      if (typeof r === 'string') return r;
      if (r.vlan !== undefined) this.d().setVlanMacLearning(r.vlan, false);
      if (r.iface !== undefined) this.d().setPortMacLearning(r.iface, false);
      return '';
    });

    trie.registerGreedy('mac address-table static', 'Add a static MAC entry', (args) => {
      const r = this.parseStaticMacArgs(args);
      if (typeof r === 'string') return r;
      this.d().addStaticMAC(r.mac, r.vlan, r.port, r.ports);
      return '';
    });
    trie.registerGreedy('no mac address-table static', 'Remove a static MAC entry', (args) => {
      const r = this.parseStaticMacArgs(args);
      if (typeof r === 'string') return r;
      this.d().removeStaticMAC(r.mac, r.vlan);
      return '';
    });
  }

  private macTableSpecs(): CommandSpec[] {
    return specsFromTrieRegistrations(
      (collector) =>
        this.registerMacTableConfig(collector as unknown as CommandTrie),
      {
        modes: ['config'], minPrivilege: 15,
        undoFromNegatedPaths: true,
        argumentFor: (path) => MAC_TABLE_PLACES[path.replace(/^no /, '')],
      });
  }

  private registerConfigCommands(): void {
    // hostname is handled by base class (registerCommonConfigCommands)

    this.registerVlanEntry(this.configTrie);

    this.registerInterfaceEntry(this.configTrie);

    this.registerMacTableConfig(this.configTrie);

    // `notification change` demande un piège SNMP à chaque mouvement
    // d'adresse. Le simulateur n'a pas de générateur de piège sur ce
    // chemin ; accepter la commande sans rien envoyer serait une
    // promesse non tenue, alors elle reste refusée.

    // ── Management plane: SSH host keys, domain, default-gateway ──
    // `crypto key generate rsa`, `crypto key zeroize rsa` et
    // `ip ssh version` vivaient ICI, en dur : la premiere ignorait
    // `modulus`/`label`/`usage-keys` et annoncait 512 bits quoi qu'on
    // demande, la deuxieme rendait une phrase sans rien supprimer, et la
    // troisieme ne rangeait rien — `show ip ssh` annoncait donc 1.99
    // apres un `ip ssh version 2` accepte sur la meme machine. Les vraies
    // sont enregistrees avec la famille identite, sur le meme magasin que
    // le routeur.
  }

  private registerMonitorSessionCommands(trie: SwitchTries): void {
    for (const t of [trie.user, trie.privileged]) {
      t.register('show monitor', 'Display SPAN sessions', () => this.showMonitor(null));
      t.registerGreedy('show monitor session', 'Display SPAN session(s)', (args) => {
        if (args.length === 0 || args[0].toLowerCase() === 'all') return this.showMonitor(null);
        const id = parseInt(args[0], 10);
        if (Number.isNaN(id)) return '% Invalid session id.';
        return this.showMonitor(id);
      });
    }
  }

  private handleMonitorSession(args: string[], negate: boolean): string {
    if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
    const id = parseInt(args[0], 10);
    if (Number.isNaN(id) || id < 1 || id > 66) return '% Invalid session id.';
    const dev = this.d();

    if (negate && args.length === 1) {
      return dev.removeMirrorSession(id) ? '' : `% Session ${id} does not exist.`;
    }

    const verb = (args[1] ?? '').toLowerCase();
    if ((verb === 'source' || verb === 'destination') && (args[2] ?? '').toLowerCase() === 'remote') {
      if ((args[3] ?? '').toLowerCase() !== 'vlan' || args[4] === undefined) return CISCO_ERRORS.INCOMPLETE;
      const vlan = parseInt(args[4], 10);
      if (Number.isNaN(vlan) || vlan < 1 || vlan > 4094) return CISCO_ERRORS.INVALID_INPUT;
      if (negate) {
        const removed = verb === 'source' ? dev.removeMirrorRemoteSource(id) : dev.removeMirrorRemoteDestination(id);
        return removed ? '' : `% Session ${id} has no remote ${verb}.`;
      }
      if (verb === 'source') dev.configureMirrorRemoteSource(id, vlan);
      else dev.configureMirrorRemoteDestination(id, vlan);
      return '';
    }
    if (verb === 'source') {
      const ifaceArg = args[2] === 'interface' ? args[3] : null;
      if (!ifaceArg) return CISCO_ERRORS.INCOMPLETE;
      const portName = this.resolveInterfaceName(ifaceArg);
      if (!portName || !dev.getPort(portName)) return `% Invalid interface name "${ifaceArg}"`;
      if (dev.getPortMirror().isDestination(portName)) {
        return `% Cannot add source — ${portName} is already a SPAN destination.`;
      }
      const dirTok = (args[4] ?? 'both').toLowerCase();
      if (dirTok !== 'rx' && dirTok !== 'tx' && dirTok !== 'both') {
        return '% Invalid direction (rx | tx | both).';
      }
      if (negate) return dev.removeMirrorSource(id, portName) ? '' : `% Source ${portName} not configured.`;
      dev.configureMirrorSource(id, portName, dirTok);
      return '';
    }

    if (verb === 'destination') {
      const ifaceArg = args[2] === 'interface' ? args[3] : null;
      if (!ifaceArg) return CISCO_ERRORS.INCOMPLETE;
      const portName = this.resolveInterfaceName(ifaceArg);
      if (!portName || !dev.getPort(portName)) return `% Invalid interface name "${ifaceArg}"`;
      const session = dev.getMirrorSession(id);
      if (session && [...session.sources.keys()].includes(portName)) {
        return `% Cannot set destination — ${portName} is already a source for session ${id}.`;
      }
      if (negate) return dev.removeMirrorDestination(id) ? '' : `% Destination not configured.`;
      dev.configureMirrorDestination(id, portName);
      return '';
    }

    return CISCO_ERRORS.INVALID_INPUT;
  }

  private showMonitor(only: number | null): string {
    const sessions = this.d().listMirrorSessions();
    if (sessions.length === 0) return '';
    if (only === null) {
      return sessions.map((s) => this.d().getPortMirror().formatOne(s.id, ciscoShortInterfaceName)).join('\n\n');
    }
    if (!sessions.find((s) => s.id === only)) return `% Session ${only} does not exist.`;
    return this.d().getPortMirror().formatOne(only, ciscoShortInterfaceName);
  }

  // ─── Config-if Commands ───────────────────────────────────────────

  private registerConfigIfCommands(trie: CommandTrie): void {
    trie.register('switchport protected',
      'Isolate this port from other protected ports', () =>
        this.applyToSelectedInterfaces(portName => {
          this.d().setPortProtected(portName, true);
          return '';
        }));
    trie.register('no switchport protected',
      'Stop isolating this port', () =>
        this.applyToSelectedInterfaces(portName => {
          this.d().setPortProtected(portName, false);
          return '';
        }));

    trie.register('switchport mode access', 'Set interface to access mode', () => {
      return this.applyToSelectedInterfaces(portName =>
        this.d().setSwitchportMode(portName, 'access') ? '' : '% Error'
      );
    });

    trie.register('switchport mode trunk', 'Set interface to trunk mode', () => {
      return this.applyToSelectedInterfaces(portName =>
        this.d().setSwitchportMode(portName, 'trunk') ? '' : '% Error'
      );
    });

    trie.register('switchport mode dot1q-tunnel', '802.1ad QinQ tunnel port (S-VLAN access port)', () => {
      return this.applyToSelectedInterfaces(portName =>
        this.d().setSwitchportMode(portName, 'dot1q-tunnel') ? '' : '% Error'
      );
    });

    trie.register('switchport mode private-vlan host', 'Set interface as a private VLAN host port', () => {
      return this.applyToSelectedInterfaces(portName =>
        this.d().setSwitchportMode(portName, 'access') ? '' : '% Error'
      );
    });

    trie.register('switchport mode private-vlan promiscuous', 'Set interface as a private VLAN promiscuous port', () => {
      return this.applyToSelectedInterfaces(portName =>
        this.d().setSwitchportMode(portName, 'access') ? '' : '% Error'
      );
    });

    trie.registerGreedy('switchport mode private-vlan trunk', 'Set interface as a private VLAN trunk port', (args) => {
      const kind = args[0]?.toLowerCase();
      if (kind !== undefined && kind !== 'promiscuous' && kind !== 'host') {
        return CISCO_ERRORS.INVALID_INPUT;
      }
      return this.applyToSelectedInterfaces(portName =>
        this.d().setSwitchportMode(portName, 'trunk') ? '' : '% Error'
      );
    });

    trie.registerGreedy('switchport private-vlan mapping trunk',
      'Map a promiscuous trunk to primary/secondary private VLANs', (args) => {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        const primary = parseInt(args[0], 10);
        if (isNaN(primary)) return '% Invalid VLAN ID';
        const secondarySet = this.parseVlanList(args[1]);
        if (!secondarySet) return '% Invalid VLAN list';
        const secondaries = [...secondarySet];
        return this.applyToSelectedInterfaces(portName => {
          const res = this.d().configurePvlanPromiscuousTrunk(portName, primary, secondaries);
          return res.ok ? '' : `% ${res.error}`;
        });
      });

    trie.registerGreedy('switchport private-vlan association trunk',
      'Associate an isolated trunk with its primary/secondary private VLAN', (args) => {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        const primary = parseInt(args[0], 10);
        const secondary = parseInt(args[1], 10);
        if (isNaN(primary) || isNaN(secondary)) return '% Invalid VLAN ID';
        return this.applyToSelectedInterfaces(portName => {
          const res = this.d().configurePvlanIsolatedTrunk(portName, primary, secondary);
          return res.ok ? '' : `% ${res.error}`;
        });
      });

    trie.registerGreedy('switchport private-vlan host-association',
      'Associate a host port with its primary/secondary private VLAN', (args) => {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        const primary = parseInt(args[0], 10);
        const secondary = parseInt(args[1], 10);
        if (isNaN(primary) || isNaN(secondary)) return '% Invalid VLAN ID';
        return this.applyToSelectedInterfaces(portName => {
          const res = this.d().configurePvlanHostPort(portName, primary, secondary);
          return res.ok ? '' : `% ${res.error}`;
        });
      });

    trie.registerGreedy('switchport private-vlan mapping',
      'Map a promiscuous port to primary/secondary private VLANs', (args) => {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        const primary = parseInt(args[0], 10);
        if (isNaN(primary)) return '% Invalid VLAN ID';
        const secondarySet = this.parseVlanList(args[1]);
        if (!secondarySet) return '% Invalid VLAN list';
        const secondaries = [...secondarySet];
        return this.applyToSelectedInterfaces(portName => {
          const res = this.d().configurePvlanPromiscuousPort(portName, primary, secondaries);
          return res.ok ? '' : `% ${res.error}`;
        });
      });

    trie.registerGreedy('private-vlan mapping',
      'Map secondary VLANs to this primary VLAN SVI', (args) => {
        const vlan = this.sviVlanId(this.selectedInterface ?? '');
        if (vlan === null) return CISCO_ERRORS.NOT_APPLICABLE_INTERFACE;
        if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
        const secondarySet = this.parseVlanList(args[0]);
        if (!secondarySet) return '% Invalid VLAN list';
        this.d().setPrivateVlanSviMapping(vlan, [...secondarySet]);
        return '';
      });

    trie.register('switchport mode dynamic auto', 'Negotiate trunk via DTP (passive)', () => {
      return this.applyToSelectedInterfaces(portName => {
        return this.setDynamicMode(portName, 'dynamic-auto');
      });
    });

    trie.register('switchport mode dynamic desirable', 'Negotiate trunk via DTP (active)', () => {
      return this.applyToSelectedInterfaces(portName => {
        return this.setDynamicMode(portName, 'dynamic-desirable');
      });
    });

    trie.register('switchport nonegotiate', 'Device will not engage in negotiation protocol on this interface', () => {
      return this.applyToSelectedInterfaces(portName => {
        const dtp = this.requireDtp();
        if (isDynamicMode(dtp.getAdminMode(portName))) return this.nonegotiateConflict(portName);
        dtp.setNonegotiate(portName, true);
        return '';
      });
    });

    trie.register('no switchport nonegotiate', 'Re-enable DTP negotiation', () => {
      return this.applyToSelectedInterfaces(portName => {
        this.requireDtp().setNonegotiate(portName, false);
        return '';
      });
    });

    trie.registerGreedy('switchport access vlan', 'Assign interface to access VLAN', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      const vlanId = parseInt(args[0], 10);
      if (isNaN(vlanId) || vlanId < 1 || vlanId > 4094) return '% Invalid VLAN ID';
      return this.applyToSelectedInterfaces(portName =>
        this.d().setSwitchportAccessVlan(portName, vlanId) ? '' : '% Error'
      );
    });

    trie.registerGreedy('l2protocol-tunnel', 'Tunnel a client L2 control protocol across the S-VLAN instead of terminating it locally', (args) => {
      if (args[0] === undefined) throw new CliIncomplete();
      const proto = args[0].toLowerCase();
      if (proto !== 'cdp' && proto !== 'stp' && proto !== 'vtp' && proto !== 'lldp') {
        return CISCO_ERRORS.INVALID_INPUT;
      }
      return this.applyToSelectedInterfaces(portName => {
        if (!this.d().getSwitchportConfig(portName)) return '% Error';
        this.d().enableL2ProtocolTunnel(portName, proto);
        return '';
      });
    });

    trie.registerGreedy('switchport vlan mapping', 'Selective QinQ: map a client VLAN to a service (S-VLAN)', (args) => {
      if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
      const cvlan = parseInt(args[0], 10);
      const svlan = parseInt(args[1], 10);
      if (isNaN(cvlan) || isNaN(svlan)) return '% Invalid VLAN ID';
      return this.applyToSelectedInterfaces(portName => {
        const cfg = this.d().getSwitchportConfig(portName);
        if (!cfg) return '% Error';
        if (!cfg.vlanMapping) cfg.vlanMapping = new Map();
        cfg.vlanMapping.set(cvlan, svlan);
        return '';
      });
    });

    trie.registerGreedy('switchport trunk native vlan', 'Set trunk native VLAN', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      const vlanId = parseInt(args[0], 10);
      if (isNaN(vlanId)) return '% Invalid VLAN ID';
      return this.applyToSelectedInterfaces(portName =>
        this.d().setTrunkNativeVlan(portName, vlanId) ? '' : '% Error'
      );
    });

    trie.registerGreedy('switchport trunk allowed vlan', 'Set trunk allowed VLANs', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      const sub = args[0].toLowerCase();

      if (sub === 'all') {
        return this.applyToSelectedInterfaces(portName =>
          this.d().setTrunkAllowedVlansAll(portName) ? '' : '% Error'
        );
      }
      if (sub === 'none') {
        return this.applyToSelectedInterfaces(portName =>
          this.d().setTrunkAllowedVlansNone(portName) ? '' : '% Error'
        );
      }
      if (sub === 'add') {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        const vlans = this.parseVlanList(args[1]);
        if (!vlans) return '% Invalid VLAN list';
        return this.applyToSelectedInterfaces(portName =>
          this.d().addTrunkAllowedVlans(portName, vlans) ? '' : '% Error'
        );
      }
      if (sub === 'remove') {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        const vlans = this.parseVlanList(args[1]);
        if (!vlans) return '% Invalid VLAN list';
        return this.applyToSelectedInterfaces(portName =>
          this.d().removeTrunkAllowedVlans(portName, vlans) ? '' : '% Error'
        );
      }
      if (sub === 'except') {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        const vlans = this.parseVlanList(args[1]);
        if (!vlans) return '% Invalid VLAN list';
        return this.applyToSelectedInterfaces(portName =>
          this.d().setTrunkAllowedVlansExcept(portName, vlans) ? '' : '% Error'
        );
      }

      // Default: replace the full list
      const vlans = this.parseVlanList(args[0]);
      if (!vlans) return '% Invalid VLAN list';
      return this.applyToSelectedInterfaces(portName =>
        this.d().setTrunkAllowedVlans(portName, vlans) ? '' : '% Error'
      );
    });

    // ── switchport extras / EtherChannel (recorded for show run) ──
    const recordIf = (line: string) => this.noterLigneInterface(line);
    trie.registerGreedy('switchport trunk encapsulation', 'Trunk encapsulation', (args) => {
      if (this.selectedInterface && this.sviVlanId(this.selectedInterface) !== null) {
        return CISCO_ERRORS.INVALID_INPUT;
      }
      const t = (args[0] ?? '').toLowerCase();
      if (t !== 'dot1q' && t !== 'negotiate') {
        return `% ${args[0]} encapsulation is not supported on this platform`;
      }
      return recordIf(`switchport trunk encapsulation ${args.join(' ')}`.trim());
    });
    // `speed` and `duplex` drive the real port, as the router's own
    // handlers already did. Stored as raw text here, they left three
    // views contradicting the configuration on the same machine, and
    // STP cost, CDP's reported duplex and cable negotiation — all of
    // which read the port — never saw the operator's choice.
    const targetPorts = (): Array<import('../../hardware/Port').Port> => {
      const names = this.selectedInterface
        ? [this.selectedInterface] : this.selectedInterfaceRange;
      return names
        .map((n) => this.d().getPort(n))
        .filter((p): p is import('../../hardware/Port').Port => !!p);
    };
    // An SVI is a virtual L3 interface and rejects these, as real IOS
    // does. The refusal is signalled rather than worded: the diagnostic
    // renderer is the single place that puts it into English.
    const rejectOnSvi = (): void => {
      if (this.selectedInterface && this.sviVlanId(this.selectedInterface) !== null) {
        throw new CliInvalidInput();
      }
    };
    trie.registerGreedy('duplex', 'Set interface duplex', (args) => {
      rejectOnSvi();
      if (args[0] === undefined) throw new CliIncomplete();
      const a = args[0].toLowerCase();
      if (a !== 'full' && a !== 'half' && a !== 'auto') {
        throw new CliInvalidInput({ argIndex: 0, token: args[0] });
      }
      for (const port of targetPorts()) {
        if (a === 'auto') { port.setNegotiationAuto(true); continue; }
        port.setDuplex(a === 'half' ? 'half' : 'full');
        port.setNegotiationAuto(false);
      }
      return recordIf(`duplex ${a}`);
    });
    trie.registerGreedy('speed', 'Set interface speed', (args) => {
      rejectOnSvi();
      if (args[0] === undefined) throw new CliIncomplete();
      const a = args[0].toLowerCase();
      if (a === 'auto') {
        for (const port of targetPorts()) port.setNegotiationAuto(true);
        return recordIf('speed auto');
      }
      if (!/^\d+$/.test(a)) throw new CliInvalidInput({ argIndex: 0, token: args[0] });
      const n = parseInt(a, 10);
      for (const port of targetPorts()) {
        try { port.setSpeed(n); } catch { throw new CliInvalidInput({ argIndex: 0, token: args[0] }); }
        port.setNegotiationAuto(false);
      }
      return recordIf(`speed ${n}`);
    });
    for (const sub of ['switchport voice', 'srr-queue']) {
      trie.registerGreedy(sub, `Interface ${sub}`, (args) => {
        // These are physical-port-only; an SVI is a virtual L3 interface and
        // rejects them just like real IOS does.
        if (this.selectedInterface && this.sviVlanId(this.selectedInterface) !== null) {
          return CISCO_ERRORS.INVALID_INPUT;
        }
        if (sub === 'switchport voice') {
          if (args[0] === undefined) throw new CliIncomplete();
          throw new CliInvalidInput({ token: args[0] });
        }
        return recordIf(`${sub} ${args.join(' ')}`.trim());
      });
      if (sub !== 'srr-queue') trie.requireArgs(sub, 1);
    }

    const removeIf = (prefix: string) => this.retirerLigneInterface(prefix);
    trie.registerGreedy('switchport voice vlan', 'Set the voice VLAN', (args) => {
      if (args[0] === undefined) throw new CliIncomplete();
      if (args[1] !== undefined) throw new CliInvalidInput({ token: args[1] });
      const mode = voiceVlanMode(args[0]);
      const vlan = mode === null
        ? entierBorne(args[0], VLAN_MIN, VLAN_MAX) : undefined;
      const ifs = this.selectedInterface ? [this.selectedInterface] : this.selectedInterfaceRange;
      for (const i of ifs) {
        const cfg = this.d().getSwitchportConfig(i);
        if (!cfg) continue;
        cfg.voiceVlan = vlan;
        cfg.voiceVlanMode = mode ?? undefined;
      }
      return '';
    });
    trie.register('no switchport voice vlan', 'Remove voice VLAN', () => {
      const ifs = this.selectedInterface ? [this.selectedInterface] : this.selectedInterfaceRange;
      for (const i of ifs) {
        const cfg = this.d().getSwitchportConfig(i);
        if (!cfg) continue;
        cfg.voiceVlan = undefined;
        cfg.voiceVlanMode = undefined;
      }
      return removeIf('switchport voice');
    });

    // ── 802.1p (PCP) trust boundary — mls qos ──────────────────────
    trie.register('mls qos trust cos', 'Trust the CoS carried in the incoming 802.1Q tag', () =>
      this.applyToSelectedInterfaces(p => {
        const cfg = this.d().getSwitchportConfig(p);
        if (cfg) cfg.trustMode = 'cos';
        return '';
      }));
    trie.register('mls qos trust dscp', 'Trust the DSCP field, derive CoS from it', () =>
      this.applyToSelectedInterfaces(p => {
        const cfg = this.d().getSwitchportConfig(p);
        if (cfg) cfg.trustMode = 'dscp';
        return '';
      }));
    trie.register('no mls qos trust', 'Reset the port to untrusted', () =>
      this.applyToSelectedInterfaces(p => {
        const cfg = this.d().getSwitchportConfig(p);
        if (cfg) cfg.trustMode = 'untrusted';
        return '';
      }));
    trie.registerGreedy('mls qos cos', 'Default CoS applied to untrusted ingress traffic', (args) => {
      if (args[0] === undefined) throw new CliIncomplete();
      const n = parseInt(args[0], 10);
      if (isNaN(n) || n < 0 || n > 7) return CISCO_ERRORS.INVALID_INPUT;
      return this.applyToSelectedInterfaces(p => {
        const cfg = this.d().getSwitchportConfig(p);
        if (cfg) cfg.defaultCos = n;
        return '';
      });
    });
    trie.registerGreedy('switchport priority extend cos', 'Remark the phone\'s downstream PC traffic to a fixed CoS', (args) => {
      const n = parseInt(args[0] ?? '', 10);
      if (isNaN(n) || n < 0 || n > 7) return CISCO_ERRORS.INVALID_INPUT;
      return this.applyToSelectedInterfaces(p => {
        const cfg = this.d().getSwitchportConfig(p);
        if (cfg) cfg.priorityExtend = { mode: 'cos', value: n };
        return '';
      });
    });
    trie.register('switchport priority extend trust', 'Trust the CoS already set by the downstream PC', () =>
      this.applyToSelectedInterfaces(p => {
        const cfg = this.d().getSwitchportConfig(p);
        if (cfg) cfg.priorityExtend = { mode: 'trust' };
        return '';
      }));

    trie.registerGreedy('switchport trunk pruning vlan', 'Set pruning-eligible VLANs', (args) => {
      if (args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      const sub = args[0].toLowerCase();
      if (sub === 'none') return recordIf('switchport trunk pruning vlan none');
      if (sub === 'add' || sub === 'remove' || sub === 'except') {
        if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
        if (!this.parseVlanList(args[1])) return '% Invalid VLAN list';
        return recordIf(`switchport trunk pruning vlan ${sub} ${args[1]}`);
      }
      if (!this.parseVlanList(args[0])) return '% Invalid VLAN list';
      return recordIf(`switchport trunk pruning vlan ${args[0]}`);
    });
    trie.register('no switchport trunk pruning vlan', 'Reset pruning-eligible VLANs', () =>
      removeIf('switchport trunk pruning'));

    trie.registerGreedy('channel-group', 'EtherChannel membership', (args) => {
      if (args.length < 3) return CISCO_ERRORS.INCOMPLETE;
      const id = parseInt(args[0], 10);
      if (isNaN(id) || id < 1 || id > 64) return '% Invalid channel-group id';
      if (args[1].toLowerCase() !== 'mode') return CISCO_ERRORS.INCOMPLETE;
      const m = args[2].toLowerCase();
      let mode: 'active' | 'passive' | 'on';
      // `desirable` and `auto` are PAgP modes. They used to be folded
      // into LACP active/passive, so asking for PAgP silently put LACP
      // frames on the wire — a lie the operator had no way to see.
      if (m === 'desirable' || m === 'auto') {
        return `% ${m} is a PAgP mode and PAgP is not implemented; use active, passive or on.`;
      }
      if (m === 'active') mode = 'active';
      else if (m === 'passive') mode = 'passive';
      else if (m === 'on') mode = 'on';
      else return '% Invalid channel-group mode';
      return this.applyToSelectedInterfaces(portName => {
        this.requireLacp().addPortToGroup(portName, id, mode);
        this.adoptInterfaceLines(`Port-channel${id}`, portName);
        this.d().inheritAggregateSwitchport(`Port-channel${id}`, portName);
        return '';
      });
    });
    trie.registerGreedy('no channel-group', 'Remove EtherChannel membership', () => {
      return this.applyToSelectedInterfaces(portName => {
        this.requireLacp().removePort(portName);
        return '';
      });
    });

    const paquet: SwitchTries = isCollector(trie)
      ? { config: trie, configIf: trie, privileged: trie, user: new CommandTrie() }
      : {
        config: this.configTrie, configIf: this.configIfTrie,
        privileged: this.privilegedTrie, user: this.userTrie,
      };
    this.registerDot1x(paquet);
    this.registerLacp(paquet);

    trie.register('shutdown', 'Disable interface', () => {
      return this.applyToSelectedInterfaces(portName => this.setIfAdminState(portName, false));
    });

    trie.register('no shutdown', 'Enable interface', () => {
      return this.applyToSelectedInterfaces(portName => this.setIfAdminState(portName, true));
    });

    trie.registerGreedy('description', 'Interface description', (args) => {
      if (!this.selectedInterface || args.length < 1) return CISCO_ERRORS.INCOMPLETE;
      return this.applyToSelectedInterfaces(portName => {
        this.d().setInterfaceDescription(portName, args.join(' '));
        return '';
      });
    });

    trie.requireArgs('description', 1);
    trie.register('no description', 'Remove interface description', () => {
      if (!this.selectedInterface) return '';
      return this.applyToSelectedInterfaces(portName => {
        this.d().setInterfaceDescription(portName, '');
        return '';
      });
    });

  }

  // ─── Running Config Builder ───────────────────────────────────────

  private blocConfigInterface(name: string): string {
    const complet = this.buildRunningConfig(this.d()).split('\n');
    const debut = complet.findIndex((l) => l.trim() === `interface ${name}`);
    const corps: string[] = [`interface ${name}`];
    if (debut >= 0) {
      for (let i = debut + 1; i < complet.length; i++) {
        const l = complet[i];
        if (!/^\s/.test(l) || l.trim() === '!') break;
        corps.push(l);
      }
    }
    corps.push('end');
    const octets = new TextEncoder().encode(corps.join('\n')).length;
    return [
      'Building configuration...', '', `Current configuration : ${octets} bytes`, '!',
      ...corps,
    ].join('\n');
  }

  private static readonly DEFAULT_PORT_MTU = 1500;
  private static readonly DEFAULT_LACP_PORT_PRIORITY = 32768;

  private parseMacLearningArgs(
    args: readonly string[],
  ): { vlan?: number; iface?: string } | string {
    const mots = args.filter(a => a.length > 0);
    if (mots.length === 0) return CISCO_ERRORS.INCOMPLETE;
    const out: { vlan?: number; iface?: string } = {};
    let i = 0;
    while (i < mots.length) {
      const mot = mots[i].toLowerCase();
      if (mot === 'vlan') {
        const id = parseInt(mots[i + 1] ?? '', 10);
        if (isNaN(id) || id < 1 || id > 4094) return CISCO_ERRORS.INVALID_INPUT;
        out.vlan = id;
        i += 2;
        continue;
      }
      if (mot === 'interface') {
        const nom = this.resolveInterfaceName(mots.slice(i + 1).join(' '));
        if (!nom || !this.d().getPort(nom)) return CISCO_ERRORS.INVALID_INPUT;
        out.iface = nom;
        i = mots.length;
        continue;
      }
      return CISCO_ERRORS.INVALID_INPUT;
    }
    if (out.vlan === undefined && out.iface === undefined) return CISCO_ERRORS.INCOMPLETE;
    return out;
  }

  private renderSwitchGlobalLines(sw: CiscoSwitch): string[] {
    const out: string[] = [];

    if (sw.getMACAgingTime() !== CiscoSwitchShell.DEFAULT_MAC_AGING_SEC) {
      out.push(`mac address-table aging-time ${sw.getMACAgingTime()}`);
    }
    if (sw.isMacMoveNotificationEnabled()) out.push('mac address-table notification mac-move');
    for (const e of sw.getMACTable()) {
      if (e.type !== 'static') continue;
      out.push(`mac address-table static ${this.formatMacCisco(new MACAddress(e.mac))} vlan ${e.vlan} interface ${(e.ports ?? [e.port]).join(' ')}`);
    }
    for (const [vlan] of sw.getMacLearningDisabledVlans()) {
      out.push(`no mac address-table learning vlan ${vlan}`);
    }
    for (const [port] of sw.getMacLearningDisabledPorts()) {
      out.push(`no mac address-table learning interface ${port}`);
    }

    out.push(...dhcpSnoopingRunningConfigLines(sw._getDHCPSnoopingConfig()));

    const lacp = sw.getLacpAgent?.()?.getConfig?.();
    if (lacp) {
      if (lacp.systemPriority !== CiscoSwitchShell.DEFAULT_LACP_SYSTEM_PRIORITY) {
        out.push(`lacp system-priority ${lacp.systemPriority}`);
      }

    }

    const udld = sw.getUdldAgent?.()?.getConfig?.();
    if (udld && udld.globalMode !== 'disabled') {
      out.push(udld.globalMode === 'aggressive' ? 'udld aggressive' : 'udld enable');
    }
    if (udld && udld.helloIntervalSec !== UDLD_DEFAULT_HELLO_SEC) {
      out.push(`udld message time ${udld.helloIntervalSec}`);
    }
    if (sw.getDot1xAgent?.()?.getConfig?.()?.enabled) out.push('dot1x system-auth-control');

    out.push(...sw.getPortMirror().asRunningConfigLines());
    out.push(...runningConfigACLFrom(sw.getVaclEngine().getAccessListsInternal()));
    out.push(...sw.vlanAccessMapRunningConfigLines());
    out.push(...sw.vlanFilterRunningConfigLines());

    return out;
  }

  private static readonly DEFAULT_MAC_AGING_SEC = 300;
  private static readonly DEFAULT_LACP_SYSTEM_PRIORITY = 32768;

  private renderPortLayer2Lines(
    sw: CiscoSwitch, portName: string, port: import('../../hardware/Port').Port,
  ): string[] {
    const out: string[] = [];
    const mtu = port.getMTU();
    if (mtu !== CiscoSwitchShell.DEFAULT_PORT_MTU) out.push(`mtu ${mtu}`);

    const l2pt = sw.getSwitchportConfig(portName)?.l2ptProtocols;
    for (const proto of ['cdp', 'stp', 'vtp', 'lldp'] as const) {
      if (l2pt?.has(proto)) out.push(`l2protocol-tunnel ${proto}`);
    }

    const lacpPort = sw.getLacpAgent?.()?.getPortInfo?.(portName);
    if (lacpPort && lacpPort.portPriority !== CiscoSwitchShell.DEFAULT_LACP_PORT_PRIORITY) {
      out.push(`lacp port-priority ${lacpPort.portPriority}`);
    }
    if (lacpPort?.fastRate === true) out.push('lacp rate fast');

    const udld = sw.getUdldAgent?.();
    const udldMode = udld?.getPortRuntime?.(portName)?.mode;
    const udldGlobal = udld?.getConfig?.().globalMode ?? 'disabled';
    if (udldMode && udldMode !== udldGlobal) {
      out.push(udldMode === 'disabled' ? 'no udld port'
        : `udld port${udldMode === 'aggressive' ? ' aggressive' : ''}`);
    }

    const dot1x = sw.getDot1xAgent?.()?.getPortRuntime?.(portName);
    if (dot1x) {
      out.push('dot1x pae authenticator');
      if (dot1x.mode !== 'disabled') out.push(`dot1x port-control ${dot1x.mode}`);
    }

    out.push(...dhcpSnoopingInterfaceLines(sw._getDHCPSnoopingConfig(), portName)
      .map(l => l.trimStart()));

    return out;
  }

  buildRunningConfig(sw: CiscoSwitch): string {
    getSecurityConfig(sw).secrets.settle();
    const chiffre = sw.getServiceFlags?.().get('password-encryption') === true;
    const lines = [
      'Building configuration...',
      '',
      'Current configuration:',
      '!',
      `hostname ${sw.getHostname()}`,
      '!',
    ];

    for (const kind of ['motd', 'login', 'exec', 'incoming'] as const) {
      const text = (sw as unknown as { getBanner?: (k: string) => string }).getBanner?.(kind);
      if (text) {
        lines.push(renderBannerLines(`banner ${kind}`, text));
        lines.push('!');
      }
    }

    const enableSecret = sw.getEnableSecret();
    if (enableSecret) lines.push(`enable secret ${renderSecretField(enableSecret.value, enableSecret.algo, 'enable')}`);
    const enablePassword = sw.getEnablePassword();
    if (enablePassword) lines.push(`enable password ${renderPasswordField(enablePassword.value, enablePassword.algo, false, false, 'enable')}`);
    // AAA / TACACS+ / RADIUS / `login block-for` / vues d'analyseur.
    // Le magasin est attache a l'appareil par un symbole, donc le
    // Catalyst le portait deja des qu'il a su ces commandes — seul le
    // rendu du routeur le lisait, si bien qu'une configuration TACACS+
    // posee sur un commutateur etait acceptee, honoree par les vues, et
    // perdue au rechargement de la topologie.
    const secLines = (sw as unknown as {
      [s: symbol]: { asRunningConfigLines?: () => string[] } | undefined;
    })[Symbol.for('CiscoSecurityConfig')]?.asRunningConfigLines?.() ?? [];
    if (secLines.length > 0) { lines.push(...secLines); lines.push('!'); }

    // `enable secret level N` — le MEME rendu que le routeur. Le magasin
    // vit sur `Equipment`, donc le Catalyst le portait deja ; seul le
    // rendu du routeur le lisait, si bien qu'un niveau intermediaire
    // configure ici disparaissait au rechargement de la topologie.
    const niveaux = enableLevelSecretConfigLines(sw, chiffre);
    if (niveaux.length > 0) lines.push(...niveaux);
    if (enableSecret || enablePassword || niveaux.length > 0) lines.push('!');

    const dnsLignes = [...sw._getDnsConfig().runningConfigLines(), ...hostsTableLines(sw)];
    if (dnsLignes.length > 0) { lines.push(...dnsLignes); lines.push('!'); }
    else if (sw.getDomainName()) { lines.push(`ip domain-name ${sw.getDomainName()}`); lines.push('!'); }
    if (sw.getDefaultGateway()) { lines.push(`ip default-gateway ${sw.getDefaultGateway()}`); lines.push('!'); }

    const macsecLines = (sw as { getMacsecConfig?: () => { runningConfigLines(): string[] } }).getMacsecConfig?.().runningConfigLines() ?? [];
    if (macsecLines.length > 0) { lines.push(...macsecLines); lines.push('!'); }

    const snoopingConfig = (sw as unknown as {
      getIgmpSnoopingAgent?: () => { getConfig(): SnoopingConfig };
    }).getIgmpSnoopingAgent?.().getConfig();
    const pimConfig = (sw as unknown as {
      getPimSnoopingAgent?: () => { getConfig(): PimSnoopingConfig };
    }).getPimSnoopingAgent?.().getConfig();
    const snooping = [
      ...(snoopingConfig ? igmpSnoopingRunningConfigLines(snoopingConfig) : []),
      ...(pimConfig ? pimSnoopingRunningConfigLines(pimConfig) : []),
    ];
    if (snooping.length > 0) { lines.push(...snooping); lines.push('!'); }

    // Les vues AVANT les comptes, pour la meme raison que sur le
    // routeur : `username X view NOC` refuse une vue inconnue, donc une
    // configuration qui nommerait la vue apres le compte ne serait pas
    // rejouable — et c'est ce que l'import d'une topologie en fait.
    const viewLines = (sw as unknown as {
      [k: symbol]: { parserViewLines?: () => string[] } | undefined;
    })[Symbol.for('CiscoSecurityConfig')]?.parserViewLines?.() ?? [];
    if (viewLines.length > 0) {
      lines.push('!');
      lines.push(...viewLines);
    }

    // Local AAA users (`username NAME privilege N secret …`).
    const users = sw._listLocalUsers();
    if (users.length > 0) {
      for (const u of users) lines.push(...renderCiscoUsernameLines(u, false));
      lines.push('!');
    }

    const lignesAlias = this._getAliasRunningConfigLines();
    if (lignesAlias.length > 0) {
      lines.push(...lignesAlias);
      lines.push('!');
    }

    // `line console 0` et `line aux 0` — le MEME rendu que le routeur.
    // Ils n'etaient ecrits que la, donc un Catalyst acceptait
    // `password`/`login` sur sa console et ne les rendait nulle part.
    lines.push(...consoleAndAuxLineConfigLines(sw, chiffre));

    // Le MEME rendu que le routeur, et non un second : celui-ci ecrivait
    // toujours le stratum la ou IOS l'omet a sa valeur par defaut, et ne
    // connaissait ni `update-calendar`, ni `authentication-key`, ni
    // `access-group` — donc un Catalyst acceptait sa cle NTP, l'honorait,
    // et ne la rendait nulle part.
    const lignesNtp = getNtpAgent(sw)?.asRunningConfigLines() ?? [];
    if (lignesNtp.length > 0) { lines.push(...lignesNtp); lines.push('!'); }

    const lignesSnmp = getSnmpService(sw)?.asRunningConfigLines() ?? [];
    if (lignesSnmp.length > 0) { lines.push(...lignesSnmp); lines.push('!'); }

    const lignesVrf = vrfRunningConfigLines((sw as unknown as VrfHost)._vrfs);
    if (lignesVrf.length > 0) { lines.push(...lignesVrf); lines.push('!'); }

    // VTY line configuration (transport input, login, password, …).
    const vtyLines = sw._getVtyLineConfig().renderAllCisco(chiffre);
    if (vtyLines.length > 0) { lines.push(...vtyLines); lines.push('!'); }

    if (sw.getSystemMtu() !== 1500) { lines.push(`system mtu ${sw.getSystemMtu()}`); lines.push('!'); }
    if (sw.isIpRoutingEnabled()) { lines.push('ip routing'); lines.push('!'); }

    const drapeaux = serviceFlagLines(sw);
    if (drapeaux.length > 0) { lines.push(...drapeaux); lines.push('!'); }

    const dhcpLines = dhcpRunningConfigLines(sw._getDHCPServerInternal());
    if (dhcpLines.length > 0) { lines.push(...dhcpLines); lines.push('!'); }

    if (sw.isDot1qTagNative()) { lines.push('vlan dot1q tag native'); lines.push('!'); }

    for (const [id, vlan] of sw.getVLANs()) {
      if (id === 1) continue;
      lines.push(`vlan ${id}`);
      lines.push(` name ${vlan.name}`);
      if (sw.isRemoteSpanVlan(id)) lines.push(' remote-span');
      lines.push('!');
    }

    // ── MAC ACLs ──
    for (const [, liste] of sw._getMacAccessLists()) {
      lines.push(`mac access-list extended ${liste.name}`);
      for (const ace of liste.entries) lines.push(` ${renderMacAce(ace)}`);
      lines.push('!');
    }

    // ── ARP ACLs ──
    for (const [, acl] of sw._getArpAccessLists()) {
      lines.push(`arp access-list ${acl.name}`);
      for (const e of acl.entries) lines.push(` ${e.raw}`);
      lines.push('!');
    }

    // ── DAI globals ──
    const dai = sw._getArpInspectionConfig();
    if (dai.vlans.size > 0) {
      const sorted = Array.from(dai.vlans).sort((a, b) => a - b);
      lines.push(`ip arp inspection vlan ${this.compactVlanList(sorted)}`);
    }
    if (dai.validate.srcMac || dai.validate.dstMac || dai.validate.ip) {
      const toks: string[] = [];
      if (dai.validate.srcMac) toks.push('src-mac');
      if (dai.validate.dstMac) toks.push('dst-mac');
      if (dai.validate.ip) toks.push('ip');
      lines.push(`ip arp inspection validate ${toks.join(' ')}`);
    }
    for (const [vlan, f] of dai.vlanAclFilters) {
      lines.push(`ip arp inspection filter ${f.aclName} vlan ${vlan}${f.staticMode ? ' static' : ''}`);
    }
    if (dai.errDisableRecoverySec > 0) {
      lines.push('errdisable recovery cause arp-inspection');
      lines.push(`errdisable recovery interval ${dai.errDisableRecoverySec}`);
    }
    lines.push(...(sw.errdisableAgent?.configurationLines() ?? []));
    if (sw.errdisableAgent?.linkFlapRecoveryEnabled()) lines.push('errdisable recovery cause link-flap');
    if (sw._getPsecRecoverySec() > 0) {
      lines.push('errdisable recovery cause psecure-violation');
    }
    if ((sw._getBpduGuardRecoverySec?.() ?? 0) > 0) {
      lines.push('errdisable recovery cause bpduguard');
    }

    const cdpAgent = (sw as unknown as { getCdpAgent?: () => import('../../cdp/CdpAgent').CdpAgent }).getCdpAgent?.();
    if (cdpAgent) for (const l of cdpAgent.runningConfigGlobalLines()) lines.push(l);
    const lldpAgent = (sw as unknown as { getLldpAgent?: () => import('../../lldp/LldpAgent').LldpAgent }).getLldpAgent?.();
    if (lldpAgent) for (const l of lldpAgent.runningConfigGlobalLines()) lines.push(l);
    const stpAgent = (sw as unknown as { getStpAgent?: () => import('../../stp/StpAgent').StpAgent }).getStpAgent?.();
    if (stpAgent) for (const l of stpAgent.runningConfigGlobalLines()) lines.push(l);
    const vtpAgent = (sw as unknown as { getVtpAgent?: () => import('../../vtp/VtpAgent').VtpAgent }).getVtpAgent?.();
    if (vtpAgent) for (const l of vtpAgent.runningConfigGlobalLines()) lines.push(l);
    // DTP and LACP are resolved the same way, and for the same reason: this
    // shell also drives `GenericSwitch`, which runs neither protocol and
    // therefore has no agent to ask. Reading them unconditionally threw
    // `sw.getDtpAgent is not a function` here — inside the very function a
    // topology SAVE goes through — so exporting any topology holding a
    // generic switch failed outright, for every device in it, not just
    // that one. An unmanaged port has no negotiated mode and no channel
    // group, which is exactly what "no agent, no lines" renders.
    const dtpAgent = (sw as unknown as { getDtpAgent?: () => import('../../dtp/DtpAgent').DtpAgent }).getDtpAgent?.();
    const lacpAgent = (sw as unknown as { getLacpAgent?: () => import('../../lacp/LacpAgent').LacpAgent }).getLacpAgent?.();
    for (const l of this.renderSwitchGlobalLines(sw)) lines.push(l);
    if (dai.vlans.size > 0 || dai.vlanAclFilters.size > 0) lines.push('!');

    const ports = sw._getPortsInternal();
    const configs = sw._getSwitchportConfigs();
    const descs = sw._getInterfaceDescriptions();
    const agregats = (sw as unknown as { getLacpAgent?: () => {
      getAllGroups(): Array<{ id: number; name: string }>;
      getGroupLimits(id: number): { minLinks: number; maxLinks: number };
    } }).getLacpAgent?.();
    for (const g of agregats?.getAllGroups() ?? []) {
      const l = agregats!.getGroupLimits(g.id);
      const aggregate = configs.get(g.name);
      lines.push(`interface ${g.name}`);
      const description = descs.get(g.name);
      if (description) lines.push(` description ${description}`);
      if (aggregate) lines.push(...this.switchportRunningConfigLines(sw, g.name, aggregate, dtpAgent));
      for (const line of this.ifExtra.get(g.name) ?? []) lines.push(` ${line}`);
      lines.push(...arpInspectionInterfaceLines(dai, g.name), ...dhcpSnoopingInterfaceLines(sw._getDHCPSnoopingConfig(), g.name));
      if (l.minLinks > 0) lines.push(` port-channel min-links ${l.minLinks}`);
      if (l.maxLinks > 0) lines.push(` lacp max-bundle ${l.maxLinks}`);
      lines.push('!');
    }
    for (const [portName, port] of ports) {
      const cfg = configs.get(portName);
      if (!cfg) continue;

      lines.push(`interface ${portName}`);
      const desc = descs.get(portName);
      if (desc) lines.push(` description ${desc}`);
      const routedSvi = cfg.routed ? sw.getSvi(cfg.routed.internalVlan) : undefined;
      if (routedSvi) {
        lines.push(' no switchport');
        lines.push(...this.sviAddressLines(sw, routedSvi));
        lines.push(...this.renderSviFhrpLines(sw, routedSvi.vlan));
      } else {
        lines.push(...this.switchportRunningConfigLines(sw, portName, cfg, dtpAgent));
      }
      lines.push(...runningConfigInterfaceACLFrom(
        sw.getVaclEngine().getInterfaceACLBindingsInternal(), portName));
      const macGroup = sw._getMacAccessGroups().get(portName);
      if (macGroup !== undefined) lines.push(` mac access-group ${macGroup} in`);
      for (const l of this.qosRunningConfigLines(cfg)) lines.push(l);
      for (const l of this.ifExtra.get(portName) ?? []) lines.push(` ${l}`);
      for (const l of this.ifStp.get(portName)?.values() ?? []) lines.push(` ${l}`);
      lines.push(...arpInspectionInterfaceLines(dai, portName));
      for (const l of this.renderPortSecurityLines(port)) lines.push(` ${l}`);
      for (const l of (sw as { getMacsecConfig?: () => { interfaceConfigLines(port: string): string[] } }).getMacsecConfig?.().interfaceConfigLines(portName) ?? []) lines.push(l);
      if (port.getInputServicePolicy() !== null) lines.push(` service-policy input ${port.getInputServicePolicy()}`);
      if (port.getOutputServicePolicy() !== null) lines.push(` service-policy output ${port.getOutputServicePolicy()}`);
      if (cdpAgent) for (const l of cdpAgent.runningConfigInterfaceLines(portName)) lines.push(` ${l}`);
      if (lldpAgent) for (const l of lldpAgent.runningConfigInterfaceLines(portName)) lines.push(` ${l}`);
      if (lacpAgent) for (const l of lacpAgent.runningConfigInterfaceLines(portName)) lines.push(` ${l}`);
      for (const l of this.renderPortLayer2Lines(sw, portName, port)) lines.push(` ${l}`);
      if (!port.getIsUp()) {
        lines.push(` shutdown`);
      }
      lines.push('!');
    }

    const lacpRendu = (sw as unknown as { getLacpAgent?: () => {
      getLoadBalance(): string;
    } }).getLacpAgent?.();
    if (lacpRendu) {
      const lb = lacpRendu.getLoadBalance();
      if (lb && lb !== DEFAULT_LOAD_BALANCE) lines.push(`port-channel load-balance ${lb}`);
    }

    // SVI (interface Vlan N) blocks — IP address, helper-address, admin
    // state. Rendered after the physical interfaces so the running-config
    // mirrors how real IOS prints it.
    for (const o of this.trackObjects.list()) {
      const kind = o.kind === 'ip-routing' ? 'ip routing' : 'line-protocol';
      lines.push(`track ${o.id} interface ${o.target} ${kind}`);
    }
    if (this.trackObjects.list().length > 0) lines.push('!');

    for (const svi of sw.getSvis()) {
      if (svi.routedPort !== undefined) continue;
      lines.push(`interface Vlan${svi.vlan}`);
      lines.push(...this.sviAddressLines(sw, svi));
      lines.push(...runningConfigInterfaceACLFrom(
        sw.getVaclEngine().getInterfaceACLBindingsInternal(), `Vlan${svi.vlan}`));
      lines.push(...getSecurityConfig(sw).asInterfaceRunningConfigLines(`Vlan${svi.vlan}`));
      for (const l of this.renderSviFhrpLines(sw, svi.vlan)) lines.push(l);
      if (!svi.adminUp) lines.push(' shutdown');
      lines.push('!');
    }

    /*
     * Les routes statiques passent par la QUEUE partagee avec le
     * routeur : ecrite ici a la main, elle perdait la DISTANCE, si bien
     * qu'une route de secours revenait principale au rechargement d'une
     * topologie. La distance par defaut d'IOS ne s'ecrit pas, seul
     * l'ecart en est une.
     */
    for (const r of sw.getL3RoutingTable()) {
      if (r.proto !== 'static' || !r.nextHop) continue;
      lines.push(`ip route ${r.network} ${r.mask} ${staticRouteTail({
        nextHop: r.nextHop, iface: r.iface,
        preference: r.preference === IOS_STATIC_DISTANCE ? undefined : r.preference,
      })}`);
    }

    for (const l of this.logging.asRunningConfigLines()) lines.push(l);

    // Sans ce bloc, un `archive` configuré sur le switch serait perdu à
    // l'import d'une topologie — la running-config est ce qui REFAIT la
    // configuration, pas seulement ce qui la décrit.
    const archive = (sw as unknown as {
      getArchiveService?: () => import('../router/archive/ArchiveService').ArchiveService;
    }).getArchiveService?.();
    if (archive) {
      const al = archive.asRunningConfigLines();
      if (al.length > 0) { lines.push('!'); lines.push(...al); }
    }

    // Le serveur web, rendu par le MEME magasin que sur le routeur. Un
    // Catalyst connait `ip http server`, et jusqu'ici la commande etait
    // acceptee puis perdue a l'enregistrement.
    const httpLines = sw.getHttpService().runningConfigLines();
    if (httpLines.length > 0) lines.push(...httpLines);

    lines.push(...this.evpnFabricRunningConfigLines(sw));
    lines.push(...this.bgpRunningConfigLines(sw));

    lines.push(...iosClockConfigLines(sw.getDeviceClock().get()));

    const reglesPriv = privilegeConfigLines(
      getPrivilegeRules(sw),
    );
    if (reglesPriv.length > 0) lines.push(...reglesPriv);

    const unhandled = (sw as unknown as { getUnhandledConfigLines?: () => readonly string[] }).getUnhandledConfigLines?.() ?? [];
    if (unhandled.length > 0) {
      lines.push('!');
      lines.push(...unhandled);
    }

    // Le routeur ordonne ses blocs et compte ses octets ; le switch ne
    // faisait ni l'un ni l'autre, si bien que `service timestamps`
    // sortait APRES les interfaces — un ordre qu'IOS ne produit sur
    // aucune plateforme — et que l'en-tete annoncait une configuration
    // sans taille. C'est la MEME regle qui sert les deux, pas une
    // seconde : deux ordres possibles pour une meme configuration
    // seraient exactement le defaut qu'on referme ailleurs.
    const header = lines.slice(0, 4);
    const ordered = orderCiscoConfigBlocks(lines.slice(4));
    const assembled = [...header, ...ordered, 'end'];
    const body = assembled.slice(4).join('\n');
    assembled[2] = `Current configuration : ${new TextEncoder().encode(body).length + 1} bytes`;
    return assembled.join('\n');
  }

  private fhrpDisplayName(iface: string): string {
    const match = /^Vlanif(\d+)$/.exec(iface);
    if (match === null) return iosSviName(iface);
    const name = this.d().l3InterfaceName(Number(match[1]));
    return /^Vlan\d+$/i.test(name) ? iosSviName(iface) : ciscoShortInterfaceName(name);
  }

  private renderSviFhrpLines(sw: CiscoSwitch, vlan: number): string[] {
    return fhrpRunningConfigLines(fhrpViewOf(sw, `Vlanif${vlan}`));
  }

  // ─── Show Command Implementations ────────────────────────────────

  private showMACAddressTable(
    sw: CiscoSwitch,
    filter?: { vlan?: number; port?: string; address?: string; type?: 'static' | 'dynamic' },
  ): string {
    let entries = sw.getMACTable();
    if (filter?.type) entries = entries.filter(e => e.type === filter.type);
    if (filter?.vlan !== undefined) entries = entries.filter(e => e.vlan === filter.vlan);
    if (filter?.port) entries = entries.filter(e => [e.port, this.aggregateOf(e.port)].includes(filter.port!));
    if (filter?.address) {
      const sought = MACAddress.tryParse(filter.address);
      entries = entries.filter(e => sought?.equals(new MACAddress(e.mac)) === true);
    }

    const head = ['          Mac Address Table', '-------------------------------------------'];
    if (entries.length === 0) return [...head, 'No entries.'].join('\n');

    const sorted = [...entries]
      .sort((a, b) => a.vlan - b.vlan || a.mac.localeCompare(b.mac))
      .map(e => ({
        vlan: e.vlan, mac: this.formatMacCisco(new MACAddress(e.mac)),
        type: e.type === 'static' ? 'STATIC' : 'DYNAMIC', port: (e.ports ?? [e.port]).map(p => this.abbreviateInterface(this.aggregateOf(p))).join(','),
      }));
    const lines = [...head, '', ...renderTable(sorted, MAC_TABLE_COLUMNS, MAC_TABLE_STYLE)];
    lines.push('');
    lines.push(`Total Mac Addresses for this criterion: ${entries.length}`);
    return lines.join('\n');
  }

  private showVlanFull(sw: CiscoSwitch): string {
    const vlans = [...sw.getVLANs().keys()].sort((a, b) => a - b);
    const detail = [
      '',
      'VLAN Type  SAID       MTU   Parent RingNo BridgeNo Stp  BrdgMode Trans1 Trans2',
      '---- ----- ---------- ----- ------ ------ -------- ---- -------- ------ ------',
    ];
    for (const v of vlans) {
      const said = String(vlanSaid(v));
      detail.push(`${padToWidth(String(v), 5)}enet  ${padToWidth(said, 11)}1500  -      -      -        -    -        0      0`);
    }
    for (const { id, type, stp, bridgeMode } of LEGACY_VLANS) {
      detail.push(`${padToWidth(String(id), 5)}${padToWidth(type, 6)}${padToWidth(String(vlanSaid(id)), 11)}1500  -      -      -        ${padToWidth(stp, 5)}${padToWidth(bridgeMode, 9)}0      0`);
    }
    detail.push(
      '',
      'Remote SPAN VLANs',
      '------------------------------------------------------------------------------',
      '',
      '',
      ...this.privateVlanTable(sw),
    );
    return `${this.showVlanBrief(sw)}\n${detail.join('\n')}`;
  }

  private privateVlanTable(sw: CiscoSwitch, type?: string): string[] {
    const lines = [
      'Primary Secondary Type              Ports',
      '------- --------- ----------------- ------------------------------------------',
    ];
    const portNames = sw.getPortNames();
    for (const primary of [...sw.getVLANs().keys()].sort((a, b) => a - b)) {
      if (sw.getPrivateVlanRole(primary) !== 'primary') continue;
      for (const secondary of [...sw.getPrivateVlanAssociations(primary)].sort((a, b) => a - b)) {
        const kind = sw.getPrivateVlanRole(secondary);
        if (kind === undefined || kind === 'primary') continue;
        if (type !== undefined && type !== kind) continue;
        const ports = portNames.filter((name) => {
          const config = sw.getPrivateVlanPortConfig(name);
          if (config === undefined || config.primaryVlan !== primary) return false;
          return config.secondaryVlan === secondary || config.mappedSecondaryVlans?.has(secondary) === true;
        }).map((name) => ciscoShortInterfaceName(name));
        lines.push(`${String(primary).padEnd(8)}${String(secondary).padEnd(10)}${kind.padEnd(18)}${ports.join(', ')}`.trimEnd());
      }
    }
    return lines;
  }

  private showMACAddressTableCount(sw: CiscoSwitch): string {
    const entries = sw.getMACTable();
    const vlanIds = [...sw.getVLANs().keys()].sort((a, b) => a - b);
    const lines = [
      '          Mac Address Table',
      '-------------------------------------------',
      'Vlan    Mac Address Count',
      '------  -----------------',
    ];
    for (const v of vlanIds) {
      const n = entries.filter(e => e.vlan === v).length;
      lines.push(`${padToWidth(String(v), 6)}        ${n}`);
    }
    lines.push('', `Total Mac Addresses for this criterion: ${entries.length}`);
    return lines.join('\n');
  }

  private showMACAddressTableAgingTime(sw: CiscoSwitch): string {
    const aging = sw.getMACAgingTime();
    const vlanIds = [...sw.getVLANs().keys()].sort((a, b) => a - b);
    const lines = [
      '          Mac Address Table',
      '-------------------------------------------',
      'Vlan    Aging Time',
      '----    ----------',
    ];
    for (const v of vlanIds) {
      lines.push(`${padToWidth(String(v), 8)}${aging}`);
    }
    return lines.join('\n');
  }

  private showMacAddressTableNotification(): string {
    return [
      'MAC address table notification is disabled',
      'Interval between Notification Traps : 1 secs',
      'Number of MAC Addresses Added       : 0',
      'Number of MAC Addresses Removed     : 0',
      'Number of Notifications sent to NMS : 0',
    ].join('\n');
  }

  private showVlanBrief(sw: CiscoSwitch, filter?: { id?: number; name?: string }): string {
    const vlans = sw.getVLANs();
    const configs = sw._getSwitchportConfigs();

    const lines = [
      'VLAN Name                             Status    Ports',
      '---- -------------------------------- --------- -------------------------------',
    ];

    let shown = 0;
    for (const [id, vlan] of [...vlans].sort(([a], [b]) => a - b)) {
      if (filter?.id !== undefined && id !== filter.id) continue;
      if (filter?.name !== undefined && vlan.name.toLowerCase() !== filter.name.toLowerCase()) continue;
      shown++;
      const ports = [...configs]
        .filter(([, config]) => config.mode === 'access' && config.accessVlan === id)
        .map(([portName]) => this.abbreviateInterface(portName));
      lines.push(...vlanBriefRow(id, vlan.name, 'active', ports));
    }
    for (const { id, name } of LEGACY_VLANS) {
      if ((filter?.id !== undefined && filter.id !== id) || (filter?.name !== undefined && filter.name.toLowerCase() !== name)) continue;
      shown++;
      lines.push(...vlanBriefRow(id, name, 'act/unsup', []));
    }

    if (filter && shown === 0) {
      return filter.id !== undefined
        ? `VLAN id ${filter.id} not found in current VLAN database`
        : `ERROR: VLAN ${filter.name} not found in current VLAN database`;
    }
    return lines.join('\n');
  }

  private showAllInterfacesDetail(): string {
    const sw = this.d();
    return sw.getPortNames().map((n) => showInterface(sw, n, true)).join('\n');
  }

  private showTrunkTable(portNames: string[]): string {
    const sw = this.d();
    // A switch that does not run DTP never negotiates, so its operational
    // mode IS the configured one — which is what makes `show interfaces
    // trunk` a real answer on an unmanaged switch rather than a refusal.
    const dtp = this.optionalDtp();
    const existing = [...sw.getVLANs().keys()].sort((a, b) => a - b);
    const vtp = this.optionalVtp();
    const trunks: Array<{ name: string; port: string; native: number; allowed: VlanSet }> = [];
    const shown = new Set<string>();
    for (const p of portNames) {
      const c = sw.getSwitchportConfig(p);
      const isTrunk = dtp ? dtp.getOperationalMode(p) === 'trunk' : c?.mode === 'trunk';
      const aggregate = this.aggregateOf(p);
      if (c && isTrunk && !shown.has(aggregate)) {
        shown.add(aggregate);
        trunks.push({ name: p, port: this.abbreviateInterface(aggregate), native: c.trunkNativeVlan, allowed: c.trunkAllowedVlans });
      }
    }
    if (trunks.length === 0) return '';
    const lines = ['Port        Mode             Encapsulation  Status        Native vlan'];
    for (const t of trunks) {
      lines.push(`${padToWidth(t.port, 12)}${padToWidth('on', 17)}${padToWidth('802.1q', 15)}${padToWidth('trunking', 14)}${t.native}`);
    }
    const allowedStr = (a: VlanSet) =>
      a.size >= 4094 ? '1-4094' : this.compactVlanList([...a].sort((x, y) => x - y));
    const activeStr = (a: VlanSet) =>
      this.compactVlanList(existing.filter((v) => a.has(v))) || 'none';
    lines.push('', 'Port        Vlans allowed on trunk');
    for (const t of trunks) lines.push(`${padToWidth(t.port, 12)}${allowedStr(t.allowed)}`);
    lines.push('', 'Port        Vlans allowed and active in management domain');
    for (const t of trunks) lines.push(`${padToWidth(t.port, 12)}${activeStr(t.allowed)}`);
    const notPrunedStr = (t: { name: string; allowed: VlanSet }) =>
      this.compactVlanList(existing.filter((v) => t.allowed.has(v) && !vtp?.isVlanPruned(t.name, v))) || 'none';
    lines.push('', 'Port        Vlans in spanning tree forwarding state and not pruned');
    for (const t of trunks) lines.push(`${padToWidth(t.port, 12)}${notPrunedStr(t)}`);
    return lines.join('\n');
  }

  private vrfInterfaceVlan(iface: string): number | null {
    return this.sviVlanId(iface) ?? this.d().routedVlanOf(iface);
  }

  private vrfInterfaceHost() {
    const sw = this.d();
    const table = {
      get: (iface: string) => {
        const vlan = this.vrfInterfaceVlan(iface);
        return vlan === null ? undefined : sw.sviVrfOf(vlan);
      },
      set: (iface: string, vrf: string) => {
        const vlan = this.vrfInterfaceVlan(iface);
        if (vlan !== null) sw.setSviVrf(vlan, vrf);
        return table;
      },
      delete: (iface: string) => {
        const vlan = this.vrfInterfaceVlan(iface);
        if (vlan !== null) sw.setSviVrf(vlan, null);
        return true;
      },
    };
    return {
      vrfHost: () => sw as unknown as VrfHost,
      selectedInterface: () => this.selectedInterface ?? undefined,
      interfaceVrfTable: () => table as unknown as Map<string, string>,
      interfaceAddress: (iface: string) => {
        const vlan = this.vrfInterfaceVlan(iface);
        const svi = vlan === null ? undefined : sw.getSvi(vlan);
        return svi?.ip === undefined ? undefined : svi.ip.toString();
      },
      unconfigureInterface: (iface: string) => {
        const vlan = this.vrfInterfaceVlan(iface);
        if (vlan !== null) sw.clearSviIp(vlan);
      },
    };
  }

  private vrfForwardingLines(sw: CiscoSwitch, vlan: number): string[] {
    const vrf = sw.sviVrfOf(vlan);
    if (vrf === undefined) return [];
    const spelling = vrfStoreOf(sw as unknown as VrfHost).get(vrf)?.spelling;
    return [spelling === 'legacy' ? ` ip vrf forwarding ${vrf}` : ` vrf forwarding ${vrf}`];
  }

  private showIpRouteVrf(name: string): string {
    const sw = this.d();
    if (!vrfStoreOf(sw as unknown as VrfHost).has(name)) return `% No such VRF, ${name}`;
    const members = vrfRoutes(name, {
      memberAddresses: () => sw.getSvis().filter((svi) => svi.vrf === name && svi.ip !== undefined && svi.mask !== undefined)
        .map((svi) => ({ iface: sviLabel(svi), address: svi.ip!, mask: svi.mask! })),
      staticRoutes: () => [],
      importedRoutes: () => [],
      interfaceUsable: () => true,
    });
    const table = members.map((route) => ({
      network: route.network, mask: route.mask, type: route.type, nextHop: route.nextHop,
      iface: iosSviName(route.iface), ad: route.ad, metric: route.metric,
    }));
    const host: RouteTableHost = {
      *localAddresses() {
        for (const svi of sw.getSvis()) {
          if (svi.vrf !== name || svi.ip === undefined) continue;
          yield [iosSviName(sviLabel(svi)), svi.ip] as const;
        }
      },
    };
    return [`Routing Table: ${name}`, renderIpRouteTable(host, bestRoutesPerPrefix(table as never) as never)].join('\n');
  }

  private sviAddressLines(sw: CiscoSwitch, svi: SviInterface): string[] {
    const lines: string[] = [...this.vrfForwardingLines(sw, svi.vlan)];
    if (svi.dhcpClient) {
      lines.push(' ip address dhcp');
    } else if (svi.ip && svi.mask) {
      lines.push(` ip address ${svi.ip} ${svi.mask}`);
    } else {
      lines.push(' no ip address');
    }
    for (const helper of svi.helperAddresses) {
      lines.push(` ip helper-address ${helper}`);
    }
    if (svi.arpTimeoutSec != null && svi.arpTimeoutSec !== sw.defaultArpTimeoutSec()) {
      lines.push(` arp timeout ${svi.arpTimeoutSec}`);
    }
    return lines;
  }

  private switchportRunningConfigLines(
    sw: CiscoSwitch, portName: string, cfg: SwitchportConfig,
    dtpAgent: import('../../dtp/DtpAgent').DtpAgent | undefined,
  ): string[] {
    const lines: string[] = [];
    const dtpAdmin = dtpAgent?.getAdminMode(portName);
    if (cfg.mode === 'dot1q-tunnel') {
      lines.push(' switchport mode dot1q-tunnel');
    } else if (dtpAdmin === 'dynamic-auto') {
      lines.push(' switchport mode dynamic auto');
    } else if (dtpAdmin === 'dynamic-desirable') {
      lines.push(' switchport mode dynamic desirable');
    } else if (dtpAdmin === 'trunk') {
      lines.push(' switchport mode trunk');
    } else if (sw.getPrivateVlanPortConfig(portName) !== undefined) {
      lines.push(sw.getPrivateVlanPortConfig(portName)!.role === 'host'
        ? ' switchport mode private-vlan host' : ' switchport mode private-vlan promiscuous');
    } else if (cfg.explicitMode) {
      lines.push(` switchport mode ${cfg.mode === 'trunk' ? 'trunk' : 'access'}`);
    }
    const pvlan = sw.getPrivateVlanPortConfig(portName);
    if (pvlan?.role === 'host') {
      lines.push(` switchport private-vlan host-association ${pvlan.primaryVlan} ${pvlan.secondaryVlan}`);
    } else if (pvlan?.role === 'promiscuous') {
      lines.push(` switchport private-vlan mapping ${pvlan.primaryVlan} ${[...(pvlan.mappedSecondaryVlans ?? [])].sort((a, b) => a - b).join(',')}`);
    }
    if (dtpAgent?.isNonegotiate(portName)) lines.push(' switchport nonegotiate');
    if (cfg.mode === 'trunk') {
      if (cfg.trunkNativeVlan !== 1) {
        lines.push(` switchport trunk native vlan ${cfg.trunkNativeVlan}`);
      }
      if (cfg.trunkAllowedVlans.size < 4094) {
        if (cfg.trunkAllowedVlans.size === 0) {
          lines.push(` switchport trunk allowed vlan none`);
        } else {
          const sorted = Array.from(cfg.trunkAllowedVlans).sort((a, b) => a - b);
          lines.push(` switchport trunk allowed vlan ${this.compactVlanList(sorted)}`);
        }
      }
    } else if (cfg.accessVlan !== 1 && pvlan === undefined) {
      lines.push(` switchport access vlan ${cfg.accessVlan}`);
    }
    const voix = cfg.voiceVlan ?? cfg.voiceVlanMode;
    if (voix !== undefined) lines.push(` switchport voice vlan ${voix}`);
    if (sw.isPortProtected(portName)) lines.push(' switchport protected');
    return lines;
  }

  private showSwitchportDetail(name: string): string {
    const c = this.d().getSwitchportConfig(name);
    if (c?.routed) return [`Name: ${this.abbreviateInterface(name)}`, 'Switchport: Disabled'].join('\n');
    // Same reasoning as `showTrunkTable`: with no DTP there is nothing to
    // negotiate, so both modes come from the port's own configuration and
    // negotiation reads Off — which is the truth about an unmanaged port,
    // and keeps `show interfaces switchport` answering on one.
    const dtp = this.optionalDtp();
    const configured = c?.mode === 'trunk' ? 'trunk' : 'access';
    const admin = dtp ? dtp.getAdminMode(name) : configured;
    const oper = dtp ? dtp.getOperationalMode(name) : configured;
    const tunnel = c?.mode === 'dot1q-tunnel';
    const adminLabel =
      tunnel ? 'tunnel'
      : admin === 'trunk' ? 'trunk'
      : admin === 'dynamic-auto' ? 'dynamic auto'
      : admin === 'dynamic-desirable' ? 'dynamic desirable'
      : 'static access';
    const operLabel = tunnel ? 'tunnel' : oper === 'trunk' ? 'trunk' : 'static access';
    // No DTP agent means nothing negotiates, whatever the mode says.
    const negotiation = !dtp || admin === 'access' || dtp.isNonegotiate(name) ? 'Off' : 'On';
    const nativeVlan = c?.trunkNativeVlan ?? 1;
    const lines = [
      `Name: ${this.abbreviateInterface(name)}`,
      `Switchport: Enabled`,
      `Administrative Mode: ${adminLabel}`,
      `Operational Mode: ${operLabel}`,
      `Administrative Trunking Encapsulation: dot1q`,
      `Negotiation of Trunking: ${negotiation}`,
      `Access Mode VLAN: ${c?.accessVlan ?? 1} (${this.d().getVLANs().get(c?.accessVlan ?? 1)?.name ?? 'default'})`,
      `Trunking Native Mode VLAN: ${nativeVlan}${nativeVlan === 1 ? ' (default)' : ''}`,
    ];
    if (oper === 'trunk') {
      const allowed = !c || c.trunkAllowedVlans.size >= 4094
        ? 'ALL' : this.compactVlanList(Array.from(c.trunkAllowedVlans).sort((a, b) => a - b));
      lines.push(`Trunking VLANs Enabled: ${allowed}`);
    }
    const voix = c?.voiceVlan ?? c?.voiceVlanMode;
    if (voix !== undefined) lines.push(`Voice VLAN: ${voix}`);
    lines.push(`Protected: ${this.d().isPortProtected(name)}`);
    return lines.join('\n');
  }

  private showQueuingInterface(name: string): string {
    const c = this.d().getSwitchportConfig(name);
    const trust = c?.trustMode ?? 'untrusted';
    const trustLabel = trust === 'cos' ? 'trust cos' : trust === 'dscp' ? 'trust dscp' : 'not trusted';
    const lines = [
      `Interface ${this.abbreviateInterface(name)} queueing strategy:  Class-based`,
      `  Trust state: ${trustLabel}`,
      `  Default COS is ${c?.defaultCos ?? 0}`,
    ];
    if (c?.priorityExtend?.mode === 'cos') {
      lines.push(`  Priority-extend: remark to COS ${c.priorityExtend.value}`);
    } else if (c?.priorityExtend?.mode === 'trust') {
      lines.push('  Priority-extend: trust');
    }
    return lines.join('\n');
  }

  private showInterfacesCounters(name: string | null): string {
    const sw = this.d();
    const rows: CounterRow[] = [];
    for (const [pn, port] of sw._getPortsInternal()) {
      if (name && pn !== name) continue;
      const c = port.getCounters();
      rows.push({
        port: this.abbreviateInterface(pn),
        inOctets: c.bytesIn,
        inUcast: c.framesIn - c.broadcastIn - c.multicastIn,
        inMcast: c.multicastIn,
        inBcast: c.broadcastIn,
        outOctets: c.bytesOut,
        outUcast: c.framesOut - c.broadcastOut - c.multicastOut,
        outMcast: c.multicastOut,
        outBcast: c.broadcastOut,
      });
    }
    if (name && rows.length === 0) return CISCO_ERRORS.INVALID_INPUT;
    return renderInterfaceCounters(rows);
  }

  private showInterfacesDescriptionTable(): string {
    const sw = this.d();
    return renderInterfacesDescription(
      sw._getPortsInternal(),
      (n) => sw.getInterfaceDescription(n) || '',
      (n) => this.abbreviateInterface(n),
    );
  }

  private showInterfacesStatus(sw: CiscoSwitch, only?: string): string {
    const configs = sw._getSwitchportConfigs();
    const entries = only
      ? ([[only, sw.getPort(only)]] as Array<[string, ReturnType<CiscoSwitch['getPort']>]>)
      : [...sw._getPortsInternal().entries()];

    // La mise en page mesurée sur de vraies machines : `Duplex` et
    // `Speed` à DROITE, ce que le tableau dessiné à la main ici mettait
    // à gauche, et sa dernière colonne un caractère trop loin.
    const rows: InterfaceStatusRow[] = [];
    for (const [portName, port] of entries) {
      if (!port) continue;
      const cfg = configs.get(portName);
      const connected = port.getIsUp() && port.hasCarrier();
      rows.push({
        port: this.abbreviateInterface(portName),
        name: (sw.getInterfaceDescription(portName) || '')
          .slice(0, INTERFACE_STATUS_NAME_WIDTH),
        status: sw.isPortErrDisabled(portName) ? 'err-disabled'
          : port.getIsUp() ? (connected ? 'connected' : 'notconnect') : 'disabled',
        vlan: cfg?.routed ? 'routed' : cfg?.mode === 'trunk' ? 'trunk' : String(cfg?.accessVlan || 1),
        // Read the port rather than guess from its name. The `a-`
        // prefix is IOS's way of saying the value was AUTO-NEGOTIATED,
        // so it is wrong the moment an operator forces speed or duplex —
        // and the hardcoded `a-full`/`a-100` denied the configuration
        // outright on a port set to `duplex half` / `speed 10`.
        duplex: port.isAutoNegotiation()
          ? (connected ? `a-${port.getNegotiatedDuplex()}` : 'auto')
          : port.getNegotiatedDuplex(),
        speed: port.isAutoNegotiation()
          ? (connected ? `a-${port.getNegotiatedSpeed()}` : 'auto')
          : String(port.getNegotiatedSpeed()),
        type: portName.startsWith('Gi') ? '10/100/1000BaseTX' : '10/100BaseTX',
      });
    }
    return renderTableText(rows, INTERFACE_STATUS_COLUMNS, INTERFACE_STATUS_STYLE);
  }

  private showSpanningTree(sw: CiscoSwitch, vlanId = 1): string {
    if (vlanId !== 1 && !sw.getVLANs().has(vlanId)) {
      return `Spanning tree instance(s) for vlan ${vlanId} do not exist.`;
    }
    const stpStates = sw._getSTPStates();
    const agent = (sw as unknown as { getStpAgent?: () => import('../../stp/StpAgent').StpAgent }).getStpAgent?.();
    const mode = agent?.getMode() ?? 'pvst';
    const mstp = mode === 'mstp';
    const protocole = mstp ? 'mstp' : mode === 'rstp' ? 'rstp' : 'ieee';
    const root = agent?.getRootBridgeForVlan(vlanId);
    const cost = agent?.getRootPathCostForVlan(vlanId) ?? 0;
    const rootPort = agent?.getRootPortForVlan(vlanId);
    const isRoot = agent?.isRootForVlan(vlanId) ?? true;
    const rootMacFmt = root ? this.formatMacCisco(new MACAddress(root.mac)) : '0000.0000.0000';
    const sysIdExt = mstp ? 0 : vlanId;
    const own = agent?.ownBridgeId(vlanId).priority ?? 32768 + sysIdExt;
    const rootPrio = isRoot ? own : (root?.priority ?? 32768 + sysIdExt);
    const hello = agent?.getVlanHelloSec(vlanId) ?? 2;
    const maxAge = agent?.maxAgeSec(vlanId) ?? 20;
    const forward = agent?.forwardDelaySec(vlanId) ?? 15;
    const minuteurs =
      `             Hello Time   ${hello} sec  Max Age ${maxAge} sec  Forward Delay ${forward} sec`;

    const portIndex = new Map<string, number>();
    let idx = 0;
    for (const name of sw.getPortNames()) { idx += 1; portIndex.set(name, idx); }
    const portNumber = (name: string): number => {
      const channel = /^Port-channel(\d+)$/.exec(name);
      return channel === null ? portIndex.get(name) ?? 1 : FIRST_CHANNEL_PORT_NUMBER + Number(channel[1]) - 1;
    };

    const lines = [
      mstp ? 'MST0' : `VLAN${String(vlanId).padStart(4, '0')}`,
      `  Spanning tree enabled protocol ${protocole}`,
      `  Root ID    Priority    ${rootPrio}`,
      `             Address     ${rootMacFmt}`,
    ];
    if (rootPort) {
      lines.push(`             Cost        ${cost}`);
      lines.push(`             Port        ${portNumber(rootPort)} (${rootPort})`);
    } else {
      lines.push(`             Cost        ${cost}`);
      lines.push('             This bridge is the root');
    }
    lines.push(minuteurs);
    lines.push('');
    lines.push(`  Bridge ID  Priority    ${own}  (priority ${own - sysIdExt} sys-id-ext ${sysIdExt})`);
    lines.push(`             Address     ${this.formatMacCisco(new MACAddress(agent?.ownBridgeId(vlanId).mac ?? '00:00:00:00:00:00'))}`);
    lines.push(minuteurs);
    lines.push('             Aging Time  300 sec');
    lines.push('');

    const ports = sw._getPortsInternal();
    const rows: { readonly row: SpanningTreePortRow; readonly rank: number }[] = [];
    const listed = new Set<string>();
    for (const [physicalName] of stpStates) {
      const port = ports.get(physicalName);
      if (!port?.isOperationallyUp()) continue;
      if (!sw.getStpPortVlans(physicalName).includes(vlanId)) continue;
      const portName = this.aggregateOf(physicalName);
      if (listed.has(portName)) continue;
      listed.add(portName);
      const state = agent?.getForwardStateForVlan(vlanId, portName) ?? sw.getStpVlanState(portName, vlanId);
      const stpRole = agent?.getPortRoleForVlan(vlanId, portName) ?? 'designated';
      const role =
        stpRole === 'root' ? 'Root'
        : stpRole === 'alternate' ? 'Altn'
        : stpRole === 'backup' ? 'Back'
        : stpRole === 'disabled' ? 'Disa'
        : 'Desg';
      const sts = state === 'forwarding' ? 'FWD'
        : state === 'blocking' ? 'BLK'
        : state === 'listening' ? 'LIS'
        : state === 'learning' ? 'LRN'
        : 'DIS';
      const linkType = agent?.getPortLinkType(portName) === 'shared' ? 'Shr' : 'P2p';
      const edge = agent?.isPortFastOperational(portName) ? ' Edge' : '';
      rows.push({
        rank: portNumber(portName),
        row: {
          iface: this.abbreviateInterface(portName),
          role, state: sts,
          cost: String(agent?.getPortCost(portName) ?? 19),
          prioNbr: `128.${portNumber(portName)}`,
          type: `${linkType}${edge}`,
        },
      });
    }
    lines.push(renderTableText(rows.sort((a, b) => a.rank - b.rank).map(({ row }) => row), SPANNING_TREE_COLUMNS, SPANNING_TREE_STYLE));
    return lines.join('\n');
  }

  private stpAgentOf(sw: CiscoSwitch) {
    return (sw as unknown as { getStpAgent?: () => import('../../stp/StpAgent').StpAgent }).getStpAgent?.();
  }

  private stpSummaryCounts(sw: CiscoSwitch): string {
    let blk = 0, lis = 0, lrn = 0, fwd = 0;
    const ports = sw._getPortsInternal();
    for (const [name, state] of sw._getSTPStates()) {
      const port = ports.get(name);
      if (!port?.isOperationallyUp()) continue;
      if (state === 'blocking') blk++;
      else if (state === 'listening') lis++;
      else if (state === 'learning') lrn++;
      else if (state === 'forwarding') fwd++;
    }
    const active = blk + lis + lrn + fwd;
    return `${padToWidth(String(blk), 9)}${padToWidth(String(lis), 10)}${padToWidth(String(lrn), 9)}${padToWidth(String(fwd), 11)}${active}`;
  }

  private showStpRoot(sw: CiscoSwitch, vlanId = 1): string {
    const agent = this.stpAgentOf(sw);
    const root = agent?.getRootBridgeForVlan(vlanId);
    const cost = agent?.getRootPathCostForVlan(vlanId) ?? 0;
    const rootPort = agent?.getRootPortForVlan(vlanId);
    const isRoot = agent?.isRootForVlan(vlanId) ?? true;
    const mac = root ? this.formatMacCisco(new MACAddress(root.mac)) : '0000.0000.0000';
    const prio = isRoot
      ? (agent?.ownBridgeId(vlanId).priority ?? 32768 + vlanId)
      : (root?.priority ?? 32768 + vlanId);
    const hello = agent?.getVlanHelloSec(vlanId) ?? 2;
    const maxAge = agent?.getVlanMaxAgeSec(vlanId) ?? 20;
    const fwd = agent?.getVlanForwardDelaySec(vlanId) ?? 15;
    const vlan = `VLAN${String(vlanId).padStart(4, '0')}`;
    return [
      '                                        Root    Hello Max Fwd',
      'Vlan             Root ID              Cost    Port    Time  Age Dly',
      '---------------- -------------------- ------- ------- ----- --- ---',
      `${padToWidth(vlan, 17)}${prio} ${mac}  ${padToWidth(String(cost), 8)}${padToWidth(rootPort ? this.abbreviateInterface(rootPort) : '', 8)}${padToWidth(String(hello), 6)}${padToWidth(String(maxAge), 4)}${fwd}`,
    ].join('\n');
  }

  private showStpBridge(sw: CiscoSwitch, vlanId = 1): string {
    const agent = this.stpAgentOf(sw);
    const own = agent?.ownBridgeId();
    const mac = own ? this.formatMacCisco(new MACAddress(own.mac)) : '0000.0000.0000';
    const prio = agent?.ownBridgeId(vlanId).priority ?? 32768 + vlanId;
    const hello = agent?.getVlanHelloSec(vlanId) ?? 2;
    const maxAge = agent?.getVlanMaxAgeSec(vlanId) ?? 20;
    const fwd = agent?.getVlanForwardDelaySec(vlanId) ?? 15;
    const vlan = `VLAN${String(vlanId).padStart(4, '0')}`;
    const row: StpBridgeRow = { vlan, bridge: `${prio} (${prio - vlanId}, ${vlanId}) ${mac}`, hello, maxAge, fwd };
    return renderTable([row], STP_BRIDGE_COLUMNS, STP_BRIDGE_STYLE).join('\n');
  }

  private showStpBlockedPorts(sw: CiscoSwitch, vlanId = 1): string {
    const agent = this.stpAgentOf(sw);
    const blocked: string[] = [];
    for (const [portName] of sw._getSTPStates()) {
      if (!sw.getStpPortVlans(portName).includes(vlanId)) continue;
      const role = agent?.getPortRoleForVlan(vlanId, portName);
      const state = agent?.getForwardStateForVlan(vlanId, portName) ?? sw.getStpVlanState(portName, vlanId);
      if (state === 'blocking' || role === 'alternate' || role === 'backup') {
        blocked.push(this.abbreviateInterface(portName));
      }
    }
    const vlan = `VLAN${String(vlanId).padStart(4, '0')}`;
    return [
      'Name                 Blocked Interfaces List',
      '-------------------- ------------------------------------',
      `${padToWidth(vlan, 21)}${blocked.join(', ')}`,
      '',
      `Number of blocked ports (segments) in the system : ${blocked.length}`,
    ].join('\n');
  }

  private showStpDetail(sw: CiscoSwitch, vlanId = 1): string {
    const agent = this.stpAgentOf(sw);
    const isRoot = agent?.isRootForVlan(vlanId) ?? true;
    const root = agent?.getRootBridgeForVlan(vlanId);
    const own = agent?.ownBridgeId(vlanId);
    const cost = agent?.getRootPathCostForVlan(vlanId) ?? 0;
    const rootPort = agent?.getRootPortForVlan(vlanId);
    const rootMac = root ? this.formatMacCisco(new MACAddress(root.mac)) : '0000.0000.0000';
    const ownMac = own ? this.formatMacCisco(new MACAddress(own.mac)) : '0000.0000.0000';
    const out: string[] = [
      ` VLAN${String(vlanId).padStart(4, '0')} is executing the ${this.stpMode} compatible Spanning Tree protocol`,
      `  Bridge Identifier has priority ${agent?.getVlanPriority(vlanId) ?? 32768}, sysid ${vlanId}, address ${ownMac}`,
      isRoot
        ? '  We are the root of the spanning tree'
        : `  Current root has priority ${root ? root.priority : 32768}, address ${rootMac}`,
      `  Root port is ${rootPort ? this.abbreviateInterface(rootPort) : 'N/A'}, cost of root path is ${cost}`,
      '  Hello Time 2 sec  Max Age 20 sec  Forward Delay 15 sec',
      '',
    ];
    for (const [portName] of sw._getSTPStates()) {
      if (!sw.getStpPortVlans(portName).includes(vlanId)) continue;
      const role = agent?.getPortRoleForVlan(vlanId, portName) ?? 'designated';
      const state = agent?.getForwardStateForVlan(vlanId, portName) ?? sw.getStpVlanState(portName, vlanId);
      const roleState = state === 'disabled' || role === 'disabled' ? 'disabled' : `${role} ${state}`;
      const portNum = agent?.portNumberFor(portName) ?? 0;
      const info = agent?.getPortInfoForVlan(vlanId, portName) ?? null;
      const desigRoot = info ? this.formatMacCisco(new MACAddress(info.designatedRoot.mac)) : ownMac;
      const desigBridge = info ? this.formatMacCisco(new MACAddress(info.designatedBridge.mac)) : ownMac;
      const desigRootPriority = info?.designatedRoot.priority ?? 32768;
      const desigBridgePriority = info?.designatedBridge.priority ?? 32768;
      const desigCost = info?.designatedCost ?? 0;
      const desigPortNum = info ? (info.designatedPort & 0xff) : portNum;
      const port = sw._getPortsInternal().get(portName);
      const linkType = port?.getNegotiatedDuplex() === 'full' ? 'point-to-point' : 'shared';
      out.push(
        ` Port ${portNum} (${portName}) of VLAN${String(vlanId).padStart(4, '0')} is ${roleState}`,
        `   Port path cost 19, Port priority 128, Port Identifier 128.${portNum}.`,
        `   Designated root has priority ${desigRootPriority}, address ${desigRoot}`,
        `   Designated bridge has priority ${desigBridgePriority}, address ${desigBridge}`,
        `   Designated port id is 128.${desigPortNum}, designated path cost ${desigCost}`,
        `   Timers: message age 0, forward delay 0, hold 0`,
        `   Number of transitions to forwarding state: ${agent?.getForwardingTransitionCount(portName) ?? 0}`,
        `   Link type is ${linkType} by default`,
        `   BPDU: sent ${agent?.getBpduSentCount(portName) ?? 0}, received ${agent?.getBpduReceivedCount(portName) ?? 0}`,
      );
    }
    return out.join('\n');
  }

  // ─── DHCP Snooping Display ───────────────────────────────────────

  private showIpDeviceTracking(sw: CiscoSwitch, args: string[]): string {
    const sub = (args[0] ?? 'all').toLowerCase();
    const dottedMac = (m: string) => {
      const hex = m.replace(/[^0-9a-fA-F]/g, '').toLowerCase();
      return hex.length === 12 ? `${hex.slice(0, 4)}.${hex.slice(4, 8)}.${hex.slice(8, 12)}` : m;
    };
    let rows = sw._getSnoopingBindings();
    if (sub === 'interface' && args[1]) {
      const pn = this.resolveInterfaceName(args.slice(1).join(' '));
      if (!pn) return '% Invalid interface';
      rows = rows.filter((b) => b.port === pn);
    } else if (sub === 'ip' && args[1]) {
      rows = rows.filter((b) => b.ipAddress === args[1]);
    }
    const lines = [
      'Global IP Device Tracking for clients = Enabled',
      'Global IP Device Tracking Probe Count = 3',
      'Global IP Device Tracking Probe Interval = 30',
      'Global IP Device Tracking Probe Delay Interval = 0',
      '',
      '  IP Address       MAC Address       Vlan  Interface                STATE',
      `  ${'-'.repeat(70)}`,
    ];
    for (const b of rows) {
      lines.push(`  ${padToWidth(b.ipAddress, 17)}${padToWidth(dottedMac(b.macAddress), 18)}${padToWidth(String(b.vlan), 6)}${padToWidth(b.port, 25)}ACTIVE`);
    }
    lines.push(`  ${'-'.repeat(70)}`);
    lines.push(`  Total number interfaces enabled: ${new Set(rows.map((b) => b.port)).size}`);
    lines.push(`  Total number of entries: ${rows.length}`);
    return lines.join('\n');
  }

  protected loggingCommandContext(): LoggingCommandContext {
    const base = super.loggingCommandContext();
    return {
      ...base,
      beforeApply: () => {
        base.beforeApply?.();
        this.attachLoggingToBus(this.d().getBus(), this.d().id, this.d());
      },
    };
  }

  // ─── DAI Display ──────────────────────────────────────────────────

  private showArpInspection(sw: CiscoSwitch): string {
    const cfg = sw._getArpInspectionConfig();
    const lines: string[] = [];
    const vlans = Array.from(cfg.vlans).sort((a, b) => a - b);
    lines.push('Source Mac Validation      : ' + (cfg.validate.srcMac ? 'Enabled' : 'Disabled'));
    lines.push('Destination Mac Validation : ' + (cfg.validate.dstMac ? 'Enabled' : 'Disabled'));
    lines.push('IP Address Validation      : ' + (cfg.validate.ip ? 'Enabled' : 'Disabled'));
    lines.push('');
    lines.push(' Vlan     Configuration    Operation   ACL Match          Static ACL');
    lines.push(' ----     -------------    ---------   ---------          ----------');
    if (vlans.length === 0) {
      lines.push(' (no VLANs enabled for ARP inspection)');
    } else for (const v of vlans) {
      const filt = cfg.vlanAclFilters.get(v);
      const acl = filt ? filt.aclName : '';
      const stat = filt && filt.staticMode ? 'Yes' : 'No';
      lines.push(` ${padToWidth(String(v), 8)} Enabled          Active      ${padToWidth(acl, 18)} ${stat}`);
    }
    return lines.join('\n');
  }

  private showArpInspectionVlan(sw: CiscoSwitch, spec: string): string {
    const wanted = new Set<number>();
    for (const part of spec.split(',')) {
      const m = part.match(/^(\d+)-(\d+)$/);
      if (m) for (let i = +m[1]; i <= +m[2]; i++) wanted.add(i);
      else { const n = parseInt(part, 10); if (!isNaN(n)) wanted.add(n); }
    }
    const cfg = sw._getArpInspectionConfig();
    const lines: string[] = [' Vlan     Configuration    Operation   ACL Match          Static ACL',
                            ' ----     -------------    ---------   ---------          ----------'];
    for (const v of [...wanted].sort((a, b) => a - b)) {
      const enabled = cfg.vlans.has(v);
      const filt = cfg.vlanAclFilters.get(v);
      const acl = filt ? filt.aclName : '';
      const stat = filt && filt.staticMode ? 'Yes' : 'No';
      lines.push(` ${padToWidth(String(v), 8)} ${padToWidth(enabled ? 'Enabled' : 'Disabled', 16)} ` +
                 `${padToWidth(enabled ? 'Active' : 'Inactive', 11)} ${padToWidth(acl, 18)} ${stat}`);
    }
    return lines.join('\n');
  }

  private showArpInspectionStats(sw: CiscoSwitch): string {
    const stats = sw._getArpInspectionStats();
    const lines = [
      ' Vlan  Forwarded     Dropped       DHCP-Drops    ACL-Drops',
      ' ----  ---------     -------       ----------    ---------',
    ];
    const perVlan = sw._getArpInspectionVlanStats();
    const inspected = sw._getArpInspectionConfig().vlans;
    for (const vlan of [...perVlan.keys()].filter((id) => inspected.has(id)).sort((a, b) => a - b)) {
      const s = perVlan.get(vlan)!;
      lines.push(` ${padToWidth(String(vlan), 5)} ${padToWidth(String(s.forwarded), 13)} ${padToWidth(String(s.dropped), 13)} ` +
                 `${padToWidth(String(s.droppedBindingMismatch), 13)} ${s.droppedAclDeny}`);
    }
    const ports = sw._getPortsInternal();
    lines.push('');
    lines.push(' Interface          Packets Received  Permitted  Dropped');
    lines.push(' ----------------   ----------------  ---------  -------');
    for (const port of [...ports.keys(), ...[...stats.keys()].filter((name) => !ports.has(name))]) {
      const s = stats.get(port);
      if (!s || s.received === 0) continue;
      lines.push(` ${padToWidth(this.abbreviateInterface(port), 18)} ` +
                 `${padToWidth(String(s.received), 17)} ${padToWidth(String(s.forwarded), 10)} ${s.dropped}`);
    }
    return lines.join('\n');
  }

  private static readonly DAI_LOG_REASON_LABEL: Record<string, string> = {
    'binding-mismatch': 'DHCP Deny',
    'acl-deny': 'ACL Deny',
    'src-mac-mismatch': 'DHCP Deny',
    'dst-mac-mismatch': 'DHCP Deny',
    'invalid-ip': 'DHCP Deny',
    'rate-limit': 'Rate Limit',
    'port-err-disabled': 'Err-disabled',
  };

  private showArpInspectionLog(sw: CiscoSwitch): string {
    const entries = sw._getArpInspectionLog();
    const lines = [
      'Total Log Buffer Size : 32',
      'Syslog rate : 5 entries per 200 seconds.',
      '',
      'Interface        Vlan    Sender MAC          Sender IP        Num Pkts   Reason         Time',
      '------------------------------------------------------------------------------------------------',
    ];
    for (const e of entries) {
      const reason = CiscoSwitchShell.DAI_LOG_REASON_LABEL[e.reason] ?? e.reason;
      const time = new Date(e.lastSeenMs).toISOString().slice(11, 19);
      lines.push(
        `${padToWidth(this.abbreviateInterface(e.port), 17)}${padToWidth(String(e.vlan), 8)}` +
        `${padToWidth(e.senderMac, 20)}${padToWidth(e.senderIp, 17)}${padToWidth(String(e.numPkts), 11)}` +
        `${padToWidth(reason, 15)}${time} UTC`,
      );
    }
    return lines.join('\n');
  }

  private showArpInspectionIfs(sw: CiscoSwitch): string {
    const cfg = sw._getArpInspectionConfig();
    const errd = sw._getArpErrDisabledPorts();
    const lines = [
      ' Interface          Trust State     Rate (pps)    Burst Interval     ErrDisable',
      ' ----------------   -------------   ----------    --------------     ----------',
    ];
    for (const port of sw.getPortNames()) {
      const trust = cfg.trustedPorts.has(port) ? 'Trusted' : 'Untrusted';
      const rate = cfg.rateLimits.get(port);
      const rateStr = rate && rate > 0 ? String(rate) : 'None';
      const burst = String(cfg.rateBurstSec);
      const err = errd.has(port) ? 'Yes' : 'No';
      lines.push(` ${padToWidth(this.abbreviateInterface(port), 18)} ${padToWidth(trust, 15)} ` +
                 `${padToWidth(rateStr, 13)} ${padToWidth(burst, 18)} ${err}`);
    }
    return lines.join('\n');
  }

  private showArpAcls(sw: CiscoSwitch): string {
    const map = sw._getArpAccessLists();
    if (map.size === 0) return '';
    const lines: string[] = [];
    for (const [name, acl] of map) {
      lines.push(`ARP access list ${name}`);
      for (const e of acl.entries) lines.push(`    ${e.raw}`);
    }
    return lines.join('\n');
  }

  private setErrdisableDetection(keyword: string, enabled: boolean): string {
    const agent = this.d().errdisableAgent;
    if (agent === undefined) return CISCO_ERRORS.INVALID_INPUT;
    agent.setDetection(keyword, enabled);
    return '';
  }

  private showErrdisableRecovery(): string {
    const dai = this.d()._getArpInspectionConfig();
    const arpRec = dai.errDisableRecoverySec > 0;
    const psecRec = this.d()._getPsecRecoverySec() > 0;
    const interval = arpRec ? dai.errDisableRecoverySec
      : psecRec ? this.d()._getPsecRecoverySec() : (this.d().errdisableAgent?.recoveryInterval() ?? 300);
    const causes: [string, boolean][] = [
      ['arp-inspection', arpRec],
      ['psecure-violation', psecRec],
      ['bpduguard', false],
      ['loopback', false],
      ['link-flap', (this.d().errdisableAgent?.linkFlapRecoveryEnabled() ?? false)],
    ];
    const lines = [
      'ErrDisable Reason            Timer Status',
      '-----------------            --------------',
    ];
    for (const [cause, on] of causes) {
      lines.push(`${padToWidth(cause, 29)}${on ? 'Enabled' : 'Disabled'}`);
    }
    lines.push('');
    lines.push(`Timer interval: ${interval} seconds`);
    return lines.join('\n');
  }

  // ─── Interface Resolution ─────────────────────────────────────────

  /**
   * Virtual (non-physical) L2 interfaces this switch accepts:
   * Port-channel only. `Vlan<n>` is an L3 SVI and stays rejected on an
   * L2-only switch (returns null → "% Invalid interface name").
   */
  private virtualInterfaceName(input: string): string | null {
    const compact = input.replace(/\s+/g, '');
    const po = compact.match(/^(?:po|port-?channel)(\d+)$/i);
    if (po) return `Port-channel${po[1]}`;
    // SVI: `interface Vlan N` (the switch's L3 management interface).
    const vl = compact.match(/^(?:vl|vlan)(\d+)$/i);
    if (vl) return `Vlan${vl[1]}`;
    return null;
  }

  private interfacesEnCours(): string[] {
    return this.selectedInterface
      ? [this.selectedInterface] : this.selectedInterfaceRange;
  }

  private noterLigneInterface(line: string): string {
    const verb = line.split(' ').slice(0, 3).join(' ');
    for (const i of this.interfacesEnCours()) {
      const l = (this.ifExtra.get(i) ?? []).filter(
        (existing) => existing.split(' ').slice(0, 3).join(' ') !== verb);
      l.push(line);
      this.ifExtra.set(i, l);
    }
    return '';
  }

  private retirerLigneInterface(prefix: string): string {
    for (const i of this.interfacesEnCours()) {
      const l = this.ifExtra.get(i);
      if (l) this.ifExtra.set(i, l.filter((x) => !x.startsWith(prefix)));
    }
    return '';
  }

  private switchGlobalHost(): SwitchGlobalHost {
    return {
      monitorSession: (words, negate) =>
        this.handleMonitorSession([...words], negate),
      setSystemMtu: (bytes) => { this.d().setSystemMtu(bytes); return ''; },
      setMacMoveNotification: (enabled) => { this.d().setMacMoveNotification(enabled); return ''; },
      setUdldGlobalMode: (mode) => { this.requireUdld().setGlobalMode(mode); return ''; },
      setUdldHelloInterval: (seconds) => {
        this.requireUdld().setHelloInterval(
          seconds < 0 ? UDLD_DEFAULT_HELLO_SEC : seconds);
        return '';
      },
      selectVlanAccessMap: (name, sequence) => {
        const seq = this.parseAccessMapSequence(sequence);
        if (seq === null) return '% Invalid sequence number';
        this.selectedAccessMap = { name, seq };
        this.d().setVlanAccessMapRule(name, seq);
        return '';
      },
      dropVlanAccessMap: (name, sequence) => {
        if (sequence === undefined) { this.d().removeVlanAccessMap(name); return ''; }
        const seq = this.parseAccessMapSequence(sequence);
        if (seq === null) return '% Invalid sequence number';
        this.d().removeVlanAccessMapSequence(name, seq);
        return '';
      },
      applyVlanFilter: (name, vlans) => {
        const ids = this.parseVlanList(vlans);
        if (!ids) return '% Invalid VLAN list';
        const res = this.d().applyVlanFilter(name, [...ids]);
        return res.ok ? '' : `% ${res.error}`;
      },
      dropVlanFilter: (name, vlans) => {
        const ids = vlans === undefined ? null : this.parseVlanList(vlans);
        this.d().removeVlanFilter(name, ids ? [...ids] : undefined);
        return '';
      },
    };
  }

  private testEtherChannelHost(): TestEtherChannelHost {
    return {
      testLoadBalance: (args) => {
        const mots = args.map((a) => a.toLowerCase());
        const iPort = mots.indexOf('port-channel');
        const groupId = iPort >= 0 ? Number(args[iPort + 1]) : NaN;
        if (!Number.isFinite(groupId)) return CISCO_ERRORS.INCOMPLETE;
        const groupe = this.requireLacp().getAllGroups().find(g => g.id === groupId);
        if (!groupe) return `% Channel group ${groupId} does not exist`;
        const membres = groupe.members.filter(m => m.bundled).map(m => m.portName);
        if (membres.length === 0) return '% No ports are bundled in this port-channel';
        const iCle = mots.findIndex(m => m === 'ip' || m === 'mac');
        if (iCle < 0) return CISCO_ERRORS.INCOMPLETE;
        const cle = args.slice(iCle + 1).filter(Boolean).join('|');
        if (!cle) return CISCO_ERRORS.INCOMPLETE;
        const elu = selectBundleMemberForFlow(membres, cle);
        return elu ? `Would use ${this.abbreviateInterface(elu)}` : CISCO_ERRORS.INVALID_INPUT;
      },
    };
  }

  private configVlanHost(): ConfigVlanHost {
    return {
      setRemoteSpan: (enabled) => {
        if (!this.selectedVlan) return CISCO_ERRORS.INCOMPLETE;
        return this.d().setVlanRemoteSpan(this.selectedVlan, enabled) ? '' : '% VLAN not found';
      },
      renameVlan: (nom) => {
        if (!this.selectedVlan) return CISCO_ERRORS.INCOMPLETE;
        if (!this.namesOneVlan) return CISCO_ERRORS.INVALID_INPUT;
        const ok = this.d().renameVLAN(this.selectedVlan, nom);
        if (ok) this.optionalVtp()?.onLocalVlanChange();
        return ok ? '' : '% VLAN not found';
      },
      applyPrivateVlan: (words) => {
        if (!this.selectedVlan || words.length < 1) return CISCO_ERRORS.INCOMPLETE;
        const sub = words[0].toLowerCase();
        if (sub === 'primary' || sub === 'isolated' || sub === 'community') {
          const res = this.d().setPrivateVlanRole(this.selectedVlan, sub);
          return res.ok ? '' : `% ${res.error}`;
        }
        if (!words[1]) return CISCO_ERRORS.INCOMPLETE;
        const idSet = this.parseVlanList(words[1]);
        if (!idSet) return '% Invalid VLAN list';
        const res = this.d().associatePrivateVlan(this.selectedVlan, [...idSet]);
        return res.ok ? '' : `% ${res.error}`;
      },
    };
  }

  private stormControlHost(): StormControlHost {
    return {
      applyStormControl: (words) => {
        if (this.selectedInterface && this.sviVlanId(this.selectedInterface) !== null) {
          return CISCO_ERRORS.INVALID_INPUT;
        }
        const parsed = parseStormControl(words);
        if (parsed.incomplete) throw new CliIncomplete();
        if (!parsed.setting) throw new CliInvalidInput({ token: words[parsed.at] });
        const port = this.selectedInterface
          ? this.d().getPort(this.selectedInterface) : null;
        port?.getStormControl().apply(parsed.setting);
        return this.noterLigneInterface(`storm-control ${words.join(' ')}`.trim());
      },
      clearStormControl: (words) => {
        const quoi = (words[0] ?? '').toLowerCase();
        const port = this.selectedInterface
          ? this.d().getPort(this.selectedInterface) : null;
        if (quoi === 'action') {
          port?.getStormControl().clearAction();
          return this.retirerLigneInterface('storm-control action');
        }
        if (!STORM_CONTROL_TYPES.includes(quoi)) {
          throw new CliInvalidInput({ token: words[0] });
        }
        port?.getStormControl().clearLevel(quoi as 'broadcast' | 'multicast' | 'unicast');
        return this.retirerLigneInterface(`storm-control ${quoi} level`);
      },
    };
  }

  /** Extract the VLAN id from an SVI interface name ("Vlan10" → 10). */
  private sviVlanId(iface: string): number | null {
    const m = /^vlan(\d+)$/i.exec(iface);
    return m ? parseInt(m[1], 10) : null;
  }

  private liaisonsAcl(iface: string): InterfaceAclRefs {
    const engine = this.d().getVaclEngine();
    return {
      inbound: engine.getInterfaceACL(iface, 'in'),
      outbound: engine.getInterfaceACL(iface, 'out'),
    };
  }

  /**
   * `ip access-group <liste> in|out` sur le port sélectionné.
   *
   * Une liste inconnue est REFUSÉE dans les mots d'IOS plutôt que liée :
   * une PACL qui ne désigne rien ne filtre rien, et l'accepter donnerait
   * un port qu'on croit protégé.
   *
   * Sur une SVI la même commande pose une RACL — c'est ainsi qu'un
   * Catalyst filtre entre VLAN — et le magasin est le même, indexé par
   * nom d'interface. Elle y était refusée alors que `show ip interface
   * Vlan<n>` lisait déjà ce magasin : la vue savait rendre une liaison
   * qu'aucune commande ne pouvait poser.
   */
  private appliquerPacl(args: string[], retirer: boolean): string {
    const iface = this.selectedInterface;
    if (!iface) return CISCO_ERRORS.INCOMPLETE;
    if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
    const sens = args[1].toLowerCase();
    if (sens !== 'in' && sens !== 'out') return CISCO_ERRORS.INVALID_INPUT;
    const direction: 'in' | 'out' = sens;
    if (retirer) {
      this.d().getVaclEngine().removeInterfaceACL(iface, direction);
      return '';
    }
    const ref: number | string = /^\d+$/.test(args[0]) ? parseInt(args[0], 10) : args[0];
    const engine = this.d().getVaclEngine();
    if (!engine.findRef(ref)) return `% Access list ${args[0]} not found`;
    engine.setInterfaceACL(iface, direction, ref);
    return '';
  }

  /**
   * `show vlan access-map` — la forme du Catalyst 3560/3750, plateforme
   * que ce shell modélise : le numéro de séquence sur la ligne d'en-tête,
   * puis les clauses et l'action. `ip  address:` porte deux blancs, la
   * colonne laissée à `mac`.
   */
  private parseAccessMapSequence(token: string | undefined): number | null {
    if (token === undefined) return 10;
    if (!/^\d+$/.test(token)) return null;
    const value = parseInt(token, 10);
    return value >= 0 && value <= 65535 ? value : null;
  }

  private showVlanAccessMap(nom?: string): string {
    const noms = this.d().getVlanAccessMapNames()
      .filter(n => !nom || n === nom);
    if (noms.length === 0) return '';
    const lines: string[] = [];
    for (const carte of noms) {
      for (const regle of this.d().getVlanAccessMap(carte) ?? []) {
        lines.push(`Vlan access-map "${carte}"  ${regle.sequence}`);
        lines.push('  Match clauses:');
        if (regle.matchIpAcls?.length) {
          lines.push(`    ip  address: ${regle.matchIpAcls.join(' ')}`);
        }
        if (regle.matchMacAcls?.length) {
          lines.push(`    mac address: ${regle.matchMacAcls.join(' ')}`);
        }
        lines.push('  Action:');
        lines.push(`    ${regle.action}`);
      }
    }
    return lines.join('\n');
  }

  /**
   * `show vlan filter` — quels VLAN chaque carte filtre.
   *
   * « Configuré » et « actif » sont deux faits distincts et mesurés
   * séparément : un VLAN peut être nommé par la liaison sans exister sur
   * ce commutateur, et la carte n'y filtre alors rien.
   */
  private showVlanFilter(nom?: string): string {
    const liaisons = this.d().getVlanFilterBindings();
    const lines: string[] = [];
    for (const [carte, vlans] of liaisons) {
      if (nom && carte !== nom) continue;
      const actifs = vlans.filter(v => this.d().getVLANs().has(v));
      lines.push(`VLAN Map ${carte}:`);
      lines.push(`   Configured on VLANs: ${this.compactVlanList(vlans)}`);
      lines.push(`   Active on VLANs: ${this.compactVlanList(actifs)}`);
    }
    return lines.join('\n');
  }

  /**
   * Wire the IOS Layer-3 surface: `ip routing`, `ip route`, the
   * `ip dhcp pool` sub-mode (reusing the shared DHCP pool builder),
   * `ip dhcp excluded-address`, and the matching show / clear views.
   * Every command targets the Switch's own DHCPServer / SVI routing
   * table — the same machinery that lights up inter-VLAN routing.
   */
  private registerL3Commands(): void {
    const cfg = this.configTrie;

    cfg.register('no ip routing', 'Disable Layer-3 routing', () => { this.d().setIpRoutingEnabled(false); return ''; });

    // ip route <net> <mask> <next-hop>


    // Pool sub-mode trie: reuse the shared Cisco builder. Only the
    // handful of accessors the pool commands actually call need to be
    // populated; the rest of CiscoShellContext is irrelevant on a
    // switch (no IPSec / routing-proto state here).

    // ── AAA / TACACS+ / RADIUS / protection force brute ──
    // Un Catalyst 2960 connait toute cette famille ; elle vivait dans le
    // module de securite du ROUTEUR, qui enregistre aussi des commandes
    // qu'un commutateur n'a pas (`zone security`, `class-map type
    // inspect`). Extraite, elle sert les deux sans leur donner le reste.
    const identityCtx = this.identitySubmodeContext();
    buildIdentityConfigCommands(this.configTrie, identityCtx);

    // ── Show commands ──────────────────────────────────────────────
    for (const t of [this.userTrie, this.privilegedTrie]) {
      t.registerGreedy('show adjacency', 'Display CEF adjacency table', (args) =>
        this.showAdjacency(args));
    }
  }

  private switchExecViewHost(): SwitchExecViewHost {
    const dhcp = () => this.d()._getDHCPServerInternal();
    return {
      ipTraffic: () =>
        showIpTraffic(this.d()._getPortsInternal().values(), this.d()._getArpStats()),
      dhcpStatistics: () => dhcp().formatStatsShow(),
      dhcpLease: () => this.showIpDhcpLease(),
      dhcpDatabase: () => dhcp().formatDatabaseShow(),
      dhcpSnoopingStatistics: () => this.showIpDhcpSnoopingStatistics(),
      stormControl: (words) => this.showStormControl(words),
      systemMtu: () => `Global Ethernet MTU is ${this.d().getSystemMtu()} bytes.`,
      macNotification: (kind) => kind === 'mac-move'
        ? `MAC Move Notification: ${this.d().isMacMoveNotificationEnabled() ? 'Enabled' : 'Disabled'}`
        : this.showMacAddressTableNotification(),
      etherChannel: (mots) => this.showEtherchannel([...mots]),
      interfacesTrunk: () => this.showTrunkTable(this.d().getPortNames()),
      interfacesCounters: (iface) => {
        if (iface === null) return this.showInterfacesCounters(null);
        const nom = this.resolveInterfaceName(iface);
        if (!nom || !this.d().getPort(nom)) return formatInvalidInput(16);
        return this.showInterfacesCounters(nom);
      },
      accessLists: (nom) => showAccessListsFrom(
        this.d().getVaclEngine().getAccessListsInternal(), nom ?? undefined),
      portSecurity: () => this.showPortSecurityOverview(this.d()),
      portSecurityAddress: () => this.showPortSecurityAddress(this.d()),
      portSecurityInterface: (iface) => iface === null
        ? this.showPortSecurityOverview(this.d())
        : this.showPortSecurityInterface(this.d(), iface),
      queuingInterface: (iface) => {
        const nom = this.resolveInterfaceName(iface) ?? iface;
        if (!this.d().getPort(nom)) return formatInvalidInput(23);
        return this.showQueuingInterface(nom);
      },
    };
  }

  /**
   * Les seuils poses, lus dans le MEME journal que `show running-config`.
   *
   * La colonne « Current » reste a 0.00% : il n'existe pas de compteur de
   * debit par port et par sorte de trafic dans le plan de donnees, et
   * inventer un pourcentage courant serait la seule facon de mentir ici.
   * Le seuil, lui, est exact.
   */
  private showStormControl(words: readonly string[]): string {
    const sorte = words.find((w) => (STORM_CONTROL_TYPES as readonly string[]).includes(w.toLowerCase())) ?? null;
    const ifaceArg = words.find((w) => !(STORM_CONTROL_TYPES as readonly string[]).includes(w.toLowerCase()));
    const portNames = this.d().getPortNames();
    const cible = ifaceArg
      ? portNames.find((n) => this.abbreviateInterface(n) === this.abbreviateInterface(ifaceArg))
      : undefined;
    if (ifaceArg && !cible) return CISCO_ERRORS.INVALID_INPUT;
    const voulu = sorte === null ? STORM_CONTROL_TYPES : [sorte];
    const lignes = ['Interface  Filter State   Upper        Lower        Current'];
    let trouve = false;
    for (const nom of portNames) {
      if (cible && nom !== cible) continue;
      const conf = (this.ifExtra.get(nom) ?? []).filter((l) => l.startsWith('storm-control'));
      for (const type of voulu) {
        const seuil = conf.find((l) => l.startsWith(`storm-control ${type} level`));
        if (!seuil) continue;
        trouve = true;
        const { setting } = parseStormControl(seuil.split(/\s+/).slice(1));
        if (!setting || setting.kind !== 'level') continue;

        const unite = setting.unit === 'percent'
          ? stormControlPercent : (v: number) => String(v);
        lignes.push(`${padToWidth(this.abbreviateInterface(nom), 11)}${padToWidth('Forwarding', 15)}`
          + `${padToWidth(unite(setting.upper), 13)}${padToWidth(unite(setting.lower), 13)}0.00%`);
      }
    }
    if (!trouve) return lignes[0];
    return lignes.join('\n');
  }

  /**
   * Les trois vues FHRP d'un Catalyst, declarees comme celles du
   * routeur : meme constructeur de commande, meme grammaire, deux modes
   * EXEC en une declaration au lieu de six enregistrements.
   */
  private showViewSpecs(): CommandSpec[] {
    return [
      showAdjacencySpec((portee) => this.showAdjacency(portee ? [portee] : []), true),
      showTrackSpec((cible) => {
        const objs = this.trackObjects.list();
        if (objs.length === 0) return '';
        const filtered = cible !== undefined && cible !== 'brief'
          ? objs.filter((o) => o.id === Number(cible)) : objs;
        const lines: string[] = [];
        for (const o of filtered) {
          const state = this.trackObjects.stateOf(this.d(), o.id);
          const kindStr = o.kind === 'ip-routing' ? 'ip routing' : 'line-protocol';
          lines.push(`Track ${o.id}`);
          lines.push(`  Interface ${o.target} ${kindStr}`);
          lines.push(`  ${kindStr} is ${state}`);
        }
        return lines.join('\n');
      }),
    ];
  }

  private fhrpShowSpecs(): CommandSpec[] {
    const nomsDe = (groups: ReadonlyArray<{ iface: string }>) =>
      groups.map((g) => this.fhrpDisplayName(g.iface));
    return [
      ...fhrpShowSpecs('vrrp', 'Display VRRP groups on SVIs', VRRP_SHOW_GRAMMAR,
        () => nomsDe(this.d().getVrrpAgent().listGroups()), (sel) => {
          const groups = this.d().getVrrpAgent().listGroups();
          const kept = groups.filter((g) => fhrpShowMatches(this.fhrpDisplayName(g.iface), g.vrid, sel));
          return sel.brief ? this.showVrrpBrief(kept) : this.showVrrp(kept);
        }),
      ...fhrpShowSpecs('standby', 'Display HSRP groups on SVIs', HSRP_SHOW_GRAMMAR,
        () => nomsDe(this.d().getHsrpAgent().listGroups()), (sel) => {
          const groups = this.d().getHsrpAgent().listGroups();
          const kept = groups.filter((g) => fhrpShowMatches(this.fhrpDisplayName(g.iface), g.group, sel));
          return sel.brief ? this.showStandbyBrief(kept) : this.showStandby(kept);
        }),
      ...fhrpShowSpecs('glbp', 'Display GLBP groups on SVIs', GLBP_SHOW_GRAMMAR,
        () => nomsDe(this.d().getGlbpAgent().listGroups()), (sel) => {
          const groups = this.d().getGlbpAgent().listGroups();
          const kept = groups.filter((g) => fhrpShowMatches(this.fhrpDisplayName(g.iface), g.group, sel));
          return sel.brief ? this.showGlbpBrief(kept) : this.showGlbp(kept);
        }),
    ];
  }

  private fhrpSelection(
    args: readonly string[], grammar: FhrpShowGrammar,
    groups: ReadonlyArray<{ iface: string }>,
  ): FhrpShowSelection {
    const verdict = parseFhrpShowArgs(args, grammar,
      fhrpInterfaceResolver(groups.map((g) => this.fhrpDisplayName(g.iface))));
    if ('incomplete' in verdict) throw new CliIncomplete();
    if ('at' in verdict) throw new CliInvalidInput({ token: verdict.at });
    return verdict;
  }

  private showVrrp(groups: readonly VrrpGroupRuntime[]): string {
    if (groups.length === 0) return '';
    const lines: string[] = [];
    for (const g of groups) {
      const iface = this.fhrpDisplayName(g.iface);
      const stateStr = g.state === 'master' ? 'Master' : g.state === 'backup' ? 'Backup' : 'Init';
      const effPrio = vrrpEffectivePriority(g);
      lines.push(`${iface} - Group ${g.vrid}`);
      lines.push(`  State is ${stateStr}`);
      lines.push(`  Virtual IP address is ${g.vip ?? 'unassigned'}`);
      lines.push(`  Virtual MAC address is ${vrrpVirtualMac(g.vrid)}`);
      if (effPrio === g.priority) {
        lines.push(`  Priority is ${g.priority}`);
      } else {
        lines.push(`  Priority is ${effPrio} (configured ${g.priority})`);
      }
      lines.push(`  Preemption is ${g.preempt ? 'enabled' : 'disabled'}`);
      if (g.tracks.length > 0) {
        lines.push(`  Tracking ${g.tracks.length} object(s):`);
        for (const t of g.tracks) {
          const tName = iosSviName(t.target);
          lines.push(`    ${tName} ${t.down ? 'Down' : 'Up'} decrement ${t.decrement}`);
        }
      }
      lines.push('');
    }
    return lines.join('\n').replace(/\n$/, '');
  }

  private showGlbp(groups: readonly GlbpGroupRuntime[]): string {
    if (groups.length === 0) return '';
    const lines: string[] = [];
    for (const g of groups) {
      const iface = this.fhrpDisplayName(g.iface);
      const stateStr =
        g.avgState === 'active' ? 'Active'
        : g.avgState === 'standby' ? 'Standby'
        : g.avgState === 'init' ? 'Init'
        : 'Disabled';
      const effWeight = glbpEffectiveWeighting(g);
      lines.push(`${iface} - Group ${g.group}`);
      lines.push(`  State is ${stateStr}`);
      lines.push(`  Virtual IP address is ${g.vip ?? 'unassigned'}`);
      lines.push(`  Priority ${g.priority}`);
      if (effWeight === g.weighting) {
        lines.push(`  Weighting ${g.weighting}`);
      } else {
        lines.push(`  Weighting ${effWeight} (configured ${g.weighting})`);
      }
      lines.push(`  Load-balancing ${g.loadBalancing}`);
      lines.push(`  Preemption ${g.preempt ? 'enabled' : 'disabled'}`);
      if (g.tracks.length > 0) {
        lines.push(`  Tracking ${g.tracks.length} object(s):`);
        for (const t of g.tracks) {
          const tName = iosSviName(t.target);
          lines.push(`    ${tName} ${t.down ? 'Down' : 'Up'} decrement ${t.decrement}`);
        }
      }
      const fwds = [...g.forwarders.values()];
      if (fwds.length > 0) {
        lines.push(`  ${fwds.length} forwarder(s):`);
        for (const f of fwds) {
          lines.push(`    Forwarder ${f.forwarderNumber} vmac ${f.vmac} state ${f.state}`);
        }
      }
      lines.push('');
    }
    return lines.join('\n').replace(/\n$/, '');
  }

  private showStandby(groups: readonly HsrpGroupRuntime[]): string {
    if (groups.length === 0) return '';
    const lines: string[] = [];
    for (const g of groups) {
      const iface = this.fhrpDisplayName(g.iface);
      const stateStr =
        g.state === 'active' ? 'Active'
        : g.state === 'standby' ? 'Standby'
        : g.state === 'listen' ? 'Listen'
        : g.state === 'speak' ? 'Speak'
        : g.state === 'learn' ? 'Learn'
        : 'Init';
      const effPrio = hsrpEffectivePriority(g);
      lines.push(`${iface} - Group ${g.group}`);
      lines.push(`  State is ${stateStr}`);
      lines.push(`  Virtual IP address is ${g.vip ?? 'unassigned'}`);
      lines.push(`  Virtual MAC address is ${hsrpVirtualMac(g.group, g.version)} (v${g.version} default)`);
      if (effPrio === g.priority) {
        lines.push(`  Priority ${g.priority}`);
      } else {
        lines.push(`  Priority ${effPrio} (configured ${g.priority})`);
      }
      lines.push(`  Preemption ${g.preempt ? 'enabled' : 'disabled'}`);
      if (g.tracks.length > 0) {
        lines.push(`  Tracking ${g.tracks.length} object(s):`);
        for (const t of g.tracks) {
          const tName = iosSviName(t.target);
          lines.push(`    ${tName} ${t.down ? 'Down' : 'Up'} decrement ${t.decrement}`);
        }
      }
      lines.push('');
    }
    return lines.join('\n').replace(/\n$/, '');
  }

  private showVrrpBrief(groups: readonly VrrpGroupRuntime[]): string {
    const header = 'Interface          Grp Pri Time    Own Pre State    Master addr     Group addr';
    const rows = groups.map((g) => {
      const iface = this.fhrpDisplayName(g.iface);
      const state = g.state === 'master' ? 'Master' : g.state === 'backup' ? 'Backup' : 'Init';
      return `${padToWidth(iface, 19)}${padToWidth(String(g.vrid), 4)}${padToWidth(String(vrrpEffectivePriority(g)), 4)}` +
        `${padToWidth(String(3 * g.advertiseSec * 1000), 8)}${padToWidth('N', 4)}${padToWidth(g.preempt ? 'Y' : 'N', 4)}` +
        `${padToWidth(state, 9)}${padToWidth(g.masterIp ?? 'unknown', 16)}${g.vip ?? 'unassigned'}`;
    });
    return [header, ...rows].join('\n');
  }

  private showStandbyBrief(groups: readonly HsrpGroupRuntime[]): string {
    const header = '                     P indicates configured to preempt.\n' +
      '                     |\nInterface   Grp  Pri P State    Active          Standby         Virtual IP';
    const rows = groups.map((g) => {
      const iface = this.fhrpDisplayName(g.iface);
      const state =
        g.state === 'active' ? 'Active'
        : g.state === 'standby' ? 'Standby'
        : g.state === 'speak' ? 'Speak'
        : g.state === 'listen' ? 'Listen'
        : g.state === 'learn' ? 'Learn'
        : 'Init';
      return `${padToWidth(iface, 12)}${padToWidth(String(g.group), 5)}${padToWidth(String(hsrpEffectivePriority(g)), 4)}` +
        `${padToWidth(g.preempt ? 'P' : ' ', 2)}${padToWidth(state, 9)}` +
        `${padToWidth(g.activeRouterIp ?? 'unknown', 16)}${padToWidth(g.standbyRouterIp ?? 'unknown', 16)}${g.vip ?? 'unassigned'}`;
    });
    return [header, ...rows].join('\n');
  }

  private showGlbpBrief(groups: readonly GlbpGroupRuntime[]): string {
    const header = 'Interface   Grp  Fwd Pri State    Address         Active router   Standby router';
    const rows: string[] = [];
    for (const g of groups) {
      const iface = this.fhrpDisplayName(g.iface);
      const avgState =
        g.avgState === 'active' ? 'Active'
        : g.avgState === 'standby' ? 'Standby'
        : g.avgState === 'init' ? 'Init'
        : 'Disabled';
      rows.push(`${padToWidth(iface, 12)}${padToWidth(String(g.group), 5)}${padToWidth('-', 4)}` +
        `${padToWidth(String(g.priority), 4)}${padToWidth(avgState, 9)}` +
        `${padToWidth(g.vip ?? 'unassigned', 16)}${padToWidth(g.avgIp ?? 'local', 16)}unknown`);
      for (const f of g.forwarders.values()) {
        rows.push(`${padToWidth(iface, 12)}${padToWidth(String(g.group), 5)}${padToWidth(String(f.forwarderNumber), 4)}` +
          `${padToWidth(String(f.priority), 4)}${padToWidth(f.state, 9)}${padToWidth(f.vmac, 16)}${padToWidth(f.ownerIp ?? 'local', 16)}unknown`);
      }
    }
    return [header, ...rows].join('\n');
  }

  /**
   * IOS `show ip interface Vlan<N>` — the verbose per-SVI L3 view used
   * for sanity checks: IP/mask, MTU, MAC, broadcast, line/protocol
   * state, and the configured `ip helper-address` list. Falls back to a
   * "% Invalid interface" for non-SVI names since L2 ports carry no IP.
   */
  private showIpInterfaceAll(): string {
    const ports = this.d()._getPortsInternal();
    const blocs: string[] = [];
    for (const [nom, port] of ports) {
      blocs.push(ipInterfaceBlockFor(nom, port, ports, '', true, {}, this.liaisonsAcl(nom)));
    }
    for (const svi of this.d().getSvis()) {
      if (svi.routedPort === undefined) blocs.push(this.sviInterfaceBlock(svi.vlan));
    }
    return blocs.length ? blocs.join('\n') : 'No interfaces present.';
  }

  private showIpInterfaceVerbose(iface: string): string {
    const vlanIfMatch = iface.match(/^(?:vl|vlan)\s*(\d+)$/i);
    if (!vlanIfMatch) {
      const ports = this.d()._getPortsInternal();
      const nom = this.resolveInterfaceName(iface);
      const port = nom ? ports.get(nom) : undefined;
      if (!port || !nom) return CISCO_ERRORS.INVALID_INPUT;
      return ipInterfaceBlockFor(nom, port, ports, '', true, {}, this.liaisonsAcl(nom));
    }
    return this.sviInterfaceBlock(parseInt(vlanIfMatch[1], 10));
  }

  private sviInterfaceBlock(vlan: number): string {
    const svi = this.d().getSvi(vlan);
    if (!svi) return '% Invalid interface';

    const adminUp = svi.adminUp;
    const lineUp = adminUp && this.d().isSviLineUp(svi);
    const stateLine = `Vlan${vlan} is ${adminUp ? (lineUp ? 'up' : 'down') : 'administratively down'}, ` +
      `line protocol is ${lineUp ? 'up' : 'down'}`;
    const lines = [stateLine];
    if (svi.ip && svi.mask) {
      lines.push(`  Internet address is ${svi.ip}/${svi.mask.toCIDR()}`);
      /*
       * L'adresse de DIFFUSION que rend `show ip interface` est celle
       * qui est CONFIGUREE, `255.255.255.255` tant que personne n'a tape
       * `ip broadcast-address` — c'est ce que rend le routeur, et ce que
       * montrent les captures. Le commutateur la DEDUISAIT du
       * sous-reseau par un decoupage de chaine (`.0` remplace par
       * `.255`), donc il repondait autre chose que le routeur a la meme
       * question, et faux des qu'un masque n'est pas un /24 :
       * `10.0.0.1/16` y devenait `10.0.0.255` au lieu de `10.0.255.255`.
       */
      lines.push('  Broadcast address is 255.255.255.255');
    } else {
      lines.push('  Internet protocol processing disabled');
    }
    lines.push('  MTU is 1500 bytes');
    lines.push(`  Hardware is EtherSVI, address is ${this.d().getBridgeMac().toCiscoString()}`);
    lines.push(...helperAddressLines(svi.helperAddresses));
    const f = getSecurityConfig(this.d()).ifaceFlags(`Vlan${vlan}`);
    lines.push(...ipInterfaceControlLines({
      proxyArp: !f.noProxyArp,
      noRedirects: f.noRedirects,
      noUnreachables: f.noUnreachables,
      maskReply: f.maskReply,
    }, this.liaisonsAcl(`Vlan${vlan}`)));
    return lines.join('\n');
  }

  private formatVtpTimestamp(epochMs: number): string {
    const d = new Date(epochMs);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}-${d.getDate()}-${pad(d.getFullYear() % 100)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  private showSviInterface(vlan: number): string {
    const svi = this.d().getSvi(vlan);
    if (!svi) return '% Invalid interface';
    const adminUp = svi.adminUp;
    const lineUp = adminUp && this.d().isSviLineUp(svi);
    const mac = this.d().getBridgeMac().toCiscoString();
    const lines = [
      `Vlan${vlan} is ${adminUp ? (lineUp ? 'up' : 'down') : 'administratively down'}, ` +
        `line protocol is ${lineUp ? 'up' : 'down'}`,
      `  Hardware is EtherSVI, address is ${mac} (bia ${mac})`,
    ];
    if (svi.ip && svi.mask) {
      lines.push(`  Internet address is ${svi.ip}/${svi.mask.toCIDR()}`);
    }
    lines.push('  MTU 1500 bytes, BW 1000000 Kbit/sec, DLY 10 usec,');
    lines.push('     reliability 255/255, txload 1/255, rxload 1/255');
    lines.push('  Encapsulation ARPA, loopback not set');
    lines.push(`  ARP type: ARPA, ARP Timeout ${formatArpTimeout(this.d().sviArpTimeoutSec(vlan))}`);
    return lines.join('\n');
  }

  private showAdjacency(args: string[]): string {
    const sub = args[0]?.toLowerCase();
    const cache = this.d()._getArpTableInternal();
    const entries = Array.from(cache.entries())
      .filter(([, e]) => e.type !== 'failed');

    if (sub === 'summary') {
      const byIface = new Map<string, number>();
      for (const [, e] of entries) byIface.set(e.iface, (byIface.get(e.iface) ?? 0) + 1);
      const lines = ['IP Adj Summary:', `  Total number of adjacencies: ${entries.length}`];
      for (const [iface, count] of byIface) lines.push(`  ${iface}: ${count}`);
      return lines.join('\n');
    }

    if (sub === 'detail') {
      if (entries.length === 0) return '';
      const lines: string[] = [];
      for (const [ip, e] of entries) {
        lines.push(`IP  ${e.iface}  ${ip}(${Math.floor(cache.ageMs(e) / 60000)})`);
        lines.push(`  ${e.mac.toCiscoString()}`);
        lines.push('  ARPA');
        lines.push('  Epoch: 0');
      }
      return lines.join('\n');
    }

    if (entries.length === 0) return '';
    const lines = ['Protocol  Interface        Address              Age(min)  Hardware Addr    Encap  Out'];
    for (const [ip, e] of entries) {
      const age = String(Math.floor(cache.ageMs(e) / 60000));
      lines.push(
        `IP        ${padToWidth(e.iface, 17)}${padToWidth(ip, 21)}${padToWidth(age, 10)}${padToWidth(e.mac.toCiscoString(), 17)}ARPA   ${e.iface}`,
      );
    }
    return lines.join('\n');
  }

  /**
   * La table du Catalyst, dans la forme que le rendu partage attend.
   *
   * Le nom d'une interface de couche 3 differe par constructeur — VRP
   * ecrit `Vlanif10`, IOS `Vlan10` — et le modele de routage vit sur la
   * base commune des commutateurs ; la traduction se fait donc ici, ou
   * la plateforme est connue.
   */
  /**
   * La distance d'une statique tapee en IOS.
   *
   * Le magasin de routes est PARTAGE avec le commutateur Huawei, dont le
   * defaut est la preference 60 de VRP ; la laisser s'appliquer a une
   * commande d'IOS faisait annoncer `[60/0]` la ou une vraie machine
   * ecrit `[1/0]`, c'est-a-dire le defaut d'un constructeur dans la vue
   * de l'autre. Chaque plateforme nomme donc le sien.
   */
  private static distanceStatiqueIos(mot: string | undefined): number | null {
    if (mot === undefined) return IOS_STATIC_DISTANCE;
    const valeur = Number(mot);
    if (!Number.isInteger(valeur) || valeur < 1 || valeur > 255) return null;
    return valeur;
  }

  private tableRoutageCisco(): Array<Record<string, unknown>> {
    return this.d().getL3RoutingTable().map((r) => ({
      network: r.network,
      mask: r.mask,
      type: r.proto,
      nextHop: r.nextHop,
      iface: iosSviName(r.iface),
      ad: r.preference,
      metric: 0,
    }));
  }

  private hoteTableRoutage(): RouteTableHost {
    const sw = this.d();
    return {
      *localAddresses() {
        for (const svi of sw.getSvis()) {
          if (!svi.adminUp || !svi.ip) continue;
          yield [sw.l3InterfaceName(svi.vlan), svi.ip] as const;
        }
      },
    };
  }

  protected override tablesDeContinuations(): readonly ContinuationTable[] {
    return [SOCLE, COMMUTATEUR_SEUL];
  }

  protected override poserRelaisDhcp(iface: string, cible: string): string {
    const vlan = this.l3VlanId(iface);
    if (vlan === null) return CISCO_ERRORS.NOT_APPLICABLE_INTERFACE;
    this.d().addSviHelperAddress(vlan, cible);
    return '';
  }

  protected override retirerRelaisDhcp(iface: string, cible: string): string {
    const vlan = this.l3VlanId(iface);
    if (vlan === null) return CISCO_ERRORS.NOT_APPLICABLE_INTERFACE;
    this.d().removeSviHelperAddress(vlan, cible);
    return '';
  }

  protected override moteurDeListes() { return this.d().getVaclEngine(); }

  protected override poserRouteStatique(reste: string): string {
    const args = reste.trim().split(/\s+/).filter(Boolean);
    if (args.length < 3) return CISCO_ERRORS.INCOMPLETE;
    let net: IPAddress, mask: SubnetMask, gw: IPAddress;
    try { net = new IPAddress(args[0]); } catch { return `% Invalid network ${args[0]}`; }
    try { mask = new SubnetMask(args[1]); } catch { return `% Invalid mask ${args[1]}`; }
    try { gw = new IPAddress(args[2]); } catch { return `% Invalid next-hop ${args[2]}`; }
    const ad = CiscoSwitchShell.distanceStatiqueIos(args[3]);
    if (ad === null) return CISCO_ERRORS.INVALID_INPUT;
    this.d().addStaticRoute(net, mask, gw, ad);
    return '';
  }

  protected override retirerRouteStatique(reste: string): string {
    const args = reste.trim().split(/\s+/).filter(Boolean);
    if (args.length < 2) return CISCO_ERRORS.INCOMPLETE;
    let net: IPAddress, mask: SubnetMask, gw: IPAddress | undefined;
    try { net = new IPAddress(args[0]); } catch { return `% Invalid network ${args[0]}`; }
    try { mask = new SubnetMask(args[1]); } catch { return `% Invalid mask ${args[1]}`; }
    if (args[2]) {
      try { gw = new IPAddress(args[2]); } catch { return `% Invalid next-hop ${args[2]}`; }
    }
    this.d().removeStaticRoute(net, mask, gw);
    return '';
  }

  protected override renduInterfaces(cible: string): string {
    const args = cible.trim().split(/\s+/).filter(Boolean);
      if (args.length === 0) return this.showAllInterfacesDetail();
      const last = args[args.length - 1].toLowerCase();
      /*
       * `show interfaces etherchannel` est la MEME question que
       * `show etherchannel`, posee par l'autre porte d'IOS : elle etait
       * annoncee par `?` et refusee, le mot tombant dans la place du nom
       * d'interface. Elle DELEGUE plutot que de recopier le rendu.
       */
      if (last === 'etherchannel' && args.length === 1) return this.showEtherchannel([]);
      if (last === 'switchport') {
        const target = args.slice(0, -1).join(' ');
        if (!target) {
          return this.d().getPortNames().map((n) => this.showSwitchportDetail(n)).join('\n\n');
        }
        const name = this.resolveInterfaceName(target) ?? target;
        return this.showSwitchportDetail(name);
      }
      if (last === 'counters') {
        const target = args.slice(0, -1).join(' ');
        if (target) {
          const name = this.resolveInterfaceName(target);
          if (!name || !this.d().getPort(name)) {
            return formatInvalidInput(16);
          }
          return this.showInterfacesCounters(name);
        }
        return this.showInterfacesCounters(null);
      }
      if (last === 'description') return this.showInterfacesDescriptionTable();
      if (last === 'trunk' && args.length > 1) {
        const name = this.resolveInterfaceName(args.slice(0, -1).join(' '));
        if (!name || !this.d().getPort(name)) {
          return formatInvalidInput(16);
        }
        return this.showTrunkTable([name]);
      }
      if ('status'.startsWith(last) && last.length >= 3) {
        if (args.length === 1) return this.showInterfacesStatus(this.d());
        const name = this.resolveInterfaceName(args.slice(0, -1).join(' '));
        if (!name || !this.d().getPort(name)) {
          return formatInvalidInput(16);
        }
        return this.showInterfacesStatus(this.d(), name);
      }
      const vlanMatch = args.join(' ').match(/^vl(?:an)?\s*(\d+)$/i);
      if (vlanMatch) return this.showSviInterface(parseInt(vlanMatch[1], 10));
      // `show interfaces <if> etherchannel` — the per-port view of what
      // `show etherchannel` gives for the whole group.
      if (args.length > 1 && args[args.length - 1].toLowerCase() === 'etherchannel') {
        const target = this.resolveInterfaceName(args.slice(0, -1).join(' '));
        if (!target || !this.d().getPort(target)) {
          return formatInvalidInput(16);
        }
        return this.showInterfaceEtherchannel(target);
      }
      const po = this.portChannelIdOf(args.join(' '));
      if (po !== null) return this.showPortChannelInterface(po);
      const name = this.resolveInterfaceName(args.join(' '));
      if (name && this.d().getPort(name)) return showInterface(this.d(), name, true);
      return formatInvalidInput(16);
  }

  protected override renduIpRoute(cible: string): string {
    const args = cible.trim().split(/\s+/).filter(Boolean);
    if (args[0]?.toLowerCase() === 'vrf') return args[1] === undefined ? '% Incomplete command.' : this.showIpRouteVrf(args[1]);
    if (args[0]?.toLowerCase() === 'summary') return this.showIpRouteSummary();

    /*
     * La MEILLEURE route par prefixe, comme le routeur : sans ce choix,
     * une route de secours et sa principale paraissaient toutes les
     * deux, la table annoncant deux chemins la ou la machine n'en
     * installe qu'un.
     */
    const table = renderIpRouteTable(
      this.hoteTableRoutage(), bestRoutesPerPrefix(this.tableRoutageCisco()) as never);
    if (args.length === 0) return table;

    const codes = ROUTE_FILTER_CODES[args[0].toLowerCase()];
    if (codes) return filterRouteTableByCode(table, codes);
    return renderRouteEntryDetail(this.tableRoutageCisco(), args[0]);
  }

  private showIpRouteSummary(): string {
    const rows = this.d().getL3RoutingTable();
    const order: Array<'connected' | 'static'> = ['connected', 'static'];
    const counts: Record<string, { networks: number; subnets: number; replicates: number; overhead: number; memory: number }> = {};
    for (const k of order) counts[k] = { networks: 0, subnets: 0, replicates: 0, overhead: 0, memory: 0 };
    for (const r of rows) {
      const t = r.proto === 'static' ? 'static' : 'connected';
      counts[t].networks++;
      counts[t].subnets++;
      counts[t].overhead += 152;
      counts[t].memory += 360;
    }
    const lines = [
      'IP routing table name is Default-IP-Routing-Table(0)',
      'IP routing table maximum-paths is 16',
      'Route Source    Networks    Subnets     Replicates  Overhead    Memory (bytes)',
    ];
    let totN = 0, totS = 0, totR = 0, totO = 0, totM = 0;
    for (const k of order) {
      const c = counts[k];
      lines.push(`${padToWidth(k, 16)}${padToWidth(String(c.networks), 12)}${padToWidth(String(c.subnets), 12)}${padToWidth(String(c.replicates), 12)}${padToWidth(String(c.overhead), 12)}${c.memory}`);
      totN += c.networks; totS += c.subnets; totR += c.replicates; totO += c.overhead; totM += c.memory;
    }
    lines.push(`${padToWidth('Total', 16)}${padToWidth(String(totN), 12)}${padToWidth(String(totS), 12)}${padToWidth(String(totR), 12)}${padToWidth(String(totO), 12)}${totM}`);
    return lines.join('\n');
  }

  /** IOS `show ip dhcp binding` table — leases currently held by the server. */
  private ipInSubnet(ip: string, network: string, mask: string): boolean {
    try {
      const ipN = new IPAddress(ip);
      const netN = new IPAddress(network);
      const m = new SubnetMask(mask);
      return ipN.isInSameSubnet(netN, m);
    } catch { return false; }
  }

  private showIpDhcpLease(): string {
    const bindings = Array.from(this.d()._getDHCPServerInternal().getBindings().values());
    if (bindings.length === 0) return 'There are no leases.';
    const lines = ['IP address       Expires              Hardware address'];
    for (const b of bindings) {
      const expire = Number.isFinite(b.leaseExpiration)
        ? new Date(b.leaseExpiration).toUTCString().slice(5, 25)
        : 'Infinite';
      lines.push(`${padToWidth(b.ipAddress, 17)}${padToWidth(expire, 21)}${b.clientId}`);
    }
    return lines.join('\n');
  }

  private showIpDhcpSnoopingStatistics(): string {
    const s = this.d().getDhcpSnoopingStats();
    const row = (label: string, n: number) => `  ${padToWidth(label, 52)}${n}`;
    return [
      'Packets Processed by DHCP Snooping = ' + (s.forwarded + s.dropped),
      'Packets Dropped Because',
      row('IDB not known', 0),
      row('Queue full', 0),
      row('Interface is in errdisabled', 0),
      row('Rate limit exceeded', s.droppedRateLimit),
      row('Received on untrusted ports', s.droppedUntrusted),
      row('Nonzero giaddr', 0),
      row('Source mac not equal to chaddr', s.droppedVerifyMac),
      row('Binding mismatch', 0),
      row('Insertion of opt82 fail', 0),
      row('Packet denied by platform', 0),
    ].join('\n');
  }

  /** `show ip interface brief` — the switch carries IPs only on SVIs. */
  private showIpInterfaceBrief(): string {
    const rows = ipIntBriefRowsFromPorts(this.d()._getPortsInternal());
    for (const svi of this.d().getSvis()) {
      if (svi.routedPort !== undefined) continue;
      rows.push({
        name: `Vlan${svi.vlan}`,
        ip: svi.ip ? svi.ip.toString() : 'unassigned',
        method: svi.ip ? 'manual' : 'unset',
        status: svi.adminUp ? 'up' : 'administratively down',
        protocol: svi.adminUp && this.d().isSviLineUp(svi) ? 'up' : 'down',
      });
    }
    return renderIpIntBrief(rows, 23);
  }

  /**
   * The LACP knobs and views, same story as 802.1X: `LacpAgent` runs a
   * genuine 802.3ad receive machine, and `setSystemPriority` /
   * `setFastRate` — which really move the advertising cadence, the
   * current_while timeout and the aggregation tie-break — were called
   * from nowhere at all. `show etherchannel` was the only window onto
   * any of it.
   *
   * `port-channel load-balance` is refused rather than stored: a bundle
   * here groups members for STP and nothing distributes data frames
   * across them, so the method would have nothing to decide.
   */
  private registerLacp(trie: SwitchTries): void {
    const agent = () => this.requireLacp();

    trie.config.registerGreedy('lacp system-priority', 'LACP system priority', (args) => {
      const v = parseInt(args[0] ?? '', 10);
      if (isNaN(v) || v < 1 || v > 65535) return '% Invalid value, valid range is 1 to 65535.';
      agent().setSystemPriority(v);
      return '';
    });

    trie.config.registerGreedy('port-channel load-balance', 'EtherChannel load-balancing', (args) => {
      const methode = (args[0] ?? '').toLowerCase();
      if (!methode) return CISCO_ERRORS.INCOMPLETE;
      if (!LOAD_BALANCE_METHODS.has(methode)) return CISCO_ERRORS.INVALID_INPUT;
      agent().setLoadBalance(methode as LoadBalanceMethod);
      return '';
    });

    trie.configIf.registerGreedy('lacp rate', 'LACPDU rate', (args) => {
      const rate = (args[0] ?? '').toLowerCase();
      if (rate !== 'fast' && rate !== 'normal') return CISCO_ERRORS.INVALID_INPUT;
      return this.applyToSelectedInterfaces(portName => {
        agent().setPortFastRate(portName, rate === 'fast' ? true : null);
        return '';
      });
    });

    trie.configIf.registerGreedy('lacp port-priority', 'LACP port priority', (args) => {
      const v = parseInt(args[0] ?? '', 10);
      if (isNaN(v) || v < 1 || v > 65535) return '% Invalid value, valid range is 1 to 65535.';
      return this.applyToSelectedInterfaces(portName => {
        agent().setPortPriority(portName, v);
        return '';
      });
    });

    trie.privileged.requireArgs('show lacp', 1);
    trie.privileged.registerGreedy('show lacp', 'Display LACP state', (args) => this.showLacp(args));
    trie.privileged.registerGreedy('show pagp', 'Display PAgP state', () =>
      '% PAgP is not implemented: this switch aggregates with LACP only.');
  }

  private portChannelIdOf(input: string): number | null {
    const m = input.trim().replace(/\s+/g, '')
      .match(/^(?:po|por|port|port-|port-c|port-ch|port-cha|port-chan|port-chann|port-channe|port-channel)(\d+)$/i);
    return m ? Number(m[1]) : null;
  }

  private showPortChannelInterface(groupId: number): string {
    const agent = this.requireLacp();
    const group = agent.getAllGroups().find(g => g.id === groupId);
    if (!group) return formatInvalidInput(16);
    const bundled = group.members.filter(m => m.bundled);
    const ports = bundled.map(m => this.d().getPort(m.portName)).filter(Boolean);
    const premier = this.d().getPort(group.members[0]?.portName ?? '');
    const up = bundled.length > 0;
    const mac = (ports[0] ?? premier)?.getMAC().toCiscoString() ?? '0000.0000.0000';
    const bw = ports.length > 0
      ? ports.reduce((t, p) => t + (p!.getEffectiveBandwidthKbps()), 0)
      : (premier?.getEffectiveBandwidthKbps() ?? 100000);
    const dly = (ports[0] ?? premier)?.getDelayUs() ?? 100;
    const mtu = (ports[0] ?? premier)?.getMTU() ?? 1500;
    const lignes = [
      `${group.name} is ${up ? 'up' : 'down'}, line protocol is ${up ? 'up (connected)' : 'down (notconnect)'}`,
      `  Hardware is EtherChannel, address is ${mac} (bia ${mac})`,
      `  MTU ${mtu} bytes, BW ${bw} Kbit/sec, DLY ${dly} usec,`,
      '     reliability 255/255, txload 1/255, rxload 1/255',
      '  Encapsulation ARPA, loopback not set',
      '  Keepalive set (10 sec)',
      '  Auto-duplex, Auto-speed, media type is unknown',
      '  input flow-control is off, output flow-control is unsupported',
      '  ARP type: ARPA, ARP Timeout 04:00:00',
      '  Last input never, output never, output hang never',
      '  Last clearing of "show interface" counters never',
      '  Input queue: 0/2000/0/0 (size/max/drops/flushes); Total output drops: 0',
      '  Queueing strategy: fifo',
      '  Output queue: 0/40 (size/max)',
      '  5 minute input rate 0 bits/sec, 0 packets/sec',
      '  5 minute output rate 0 bits/sec, 0 packets/sec',
    ];
    const cin = ports.reduce((t, p) => t + p!.getCounters().framesIn, 0);
    const bin = ports.reduce((t, p) => t + p!.getCounters().bytesIn, 0);
    const cout = ports.reduce((t, p) => t + p!.getCounters().framesOut, 0);
    const bout = ports.reduce((t, p) => t + p!.getCounters().bytesOut, 0);
    lignes.push(
      `     ${cin} packets input, ${bin} bytes, 0 no buffer`,
      '     Received 0 broadcasts (0 multicasts)',
      '     0 runts, 0 giants, 0 throttles',
      '     0 input errors, 0 CRC, 0 frame, 0 overrun, 0 ignored',
      '     0 input packets with dribble condition detected',
      `     ${cout} packets output, ${bout} bytes, 0 underruns`,
      '     0 output errors, 0 collisions, 0 interface resets',
      '     0 unknown protocol drops',
      '     0 babbles, 0 late collision, 0 deferred',
      '     0 lost carrier, 0 no carrier',
      '     0 output buffer failures, 0 output buffers swapped out',
    );
    return lignes.join('\n');
  }

  private showInterfaceEtherchannel(portName: string): string {
    const agent = this.requireLacp();
    const info = agent.getPortInfo(portName);
    if (!info) return `Port ${portName} is not part of an EtherChannel`;
    const group = agent.getAllGroups().find(g => g.id === info.groupId);
    const partner = info.partner;
    return [
      `Port state    = ${info.bundled ? 'Up Mstr In-Bndl' : 'Down Not-in-Bndl'}`,
      `Channel group = ${info.groupId}          Mode = ${info.mode}`,
      `Port-channel  = ${group?.name ?? `Port-channel${info.groupId}`}`,
      `Port index    = ${this.d().getPortNames().indexOf(portName)}`,
      `Load          = 0x00`,
      '',
      'Local information:',
      '                            LACP port    Admin     Oper    Port',
      'Port      Flags   State     Priority     Key       Key     Number',
      `${padToWidth(this.abbreviateInterface(portName), 10)}`
      + `${(agent.rateOf(info) ? 'F' : 'S') + (info.mode === 'active' ? 'A' : 'P')}      `
      + `${padToWidth(info.state, 10)}${padToWidth(String(info.portPriority), 13)}`
      + `${padToWidth(String(info.groupId), 10)}${padToWidth(String(info.groupId), 8)}`
      + `${this.d().getPortNames().indexOf(portName) + 1}`,
      '',
      'Partner information:',
      partner
        ? `          System ${partner.systemPriority},${partner.systemId}  Key ${partner.key}  Port ${partner.portNumber}`
        : '          No partner learned on this port',
    ].join('\n');
  }

  private showLacp(args: string[]): string {
    if (args.length === 0) throw new CliIncomplete();
    const agent = this.requireLacp();
    const cfg = agent.getConfig();
    const restreint = /^\d+$/.test(args[0] ?? '') ? Number(args[0]) : null;
    const reste = restreint === null ? args : args.slice(1);
    const what = (reste[0] ?? '').toLowerCase();
    const sysId = `${cfg.systemPriority}, ${cfg.systemId}`;

    if (what === 'sys-id') return sysId;

    const groupes = agent.getAllGroups()
      .filter(g => restreint === null || g.id === restreint);
    if (restreint !== null && groupes.length === 0) {
      return `% Channel group ${restreint} does not exist`;
    }
    const members = groupes.flatMap(g => g.members);
    if (what === 'neighbor') {
      if (members.length === 0) return 'Flags:  S - Device is requesting Slow LACPDUs';
      const lines = [
        'Flags:  S - Device is requesting Slow LACPDUs  F - Device is requesting Fast LACPDUs',
        '        A - Device is in Active mode           P - Device is in Passive mode',
        '',
        'Port      Partner System ID          Age  Flags  Port Pri.  Oper Key  Port Number',
      ];
      for (const m of members) {
        const p = m.partner;
        lines.push(
          `${padToWidth(this.abbreviateInterface(m.portName), 10)}`
          + `${padToWidth(p ? `${p.systemPriority},${p.systemId}` : 'none', 27)}`
          + `${padToWidth(p ? `${Math.round((simulationNowMs() - m.lastRxMs) / 1000)}s` : '-', 5)}`
          + `${(agent.rateOf(m) ? 'F' : 'S') + (m.mode === 'active' ? 'A' : 'P')}     `
          + `${padToWidth(String(p?.portPriority ?? 0), 11)}`
          + `${padToWidth(String(p?.key ?? 0), 10)}`
          + `${p?.portNumber ?? 0}`,
        );
      }
      return lines.join('\n');
    }

    if (what === 'internal') {
      const lines = [
        'Flags:  S - Device is requesting Slow LACPDUs  F - Device is requesting Fast LACPDUs',
        '        A - Device is in Active mode           P - Device is in Passive mode',
      ];
      for (const g of groupes) {
        lines.push('');
        lines.push(`Channel group ${g.id}`);
        lines.push('                            LACP port     Admin     Oper    '
          + 'Port        Port');
        lines.push('Port      Flags   State     Priority      Key       Key     '
          + 'Number      State');
        for (const m of g.members) {
          const numero = this.d().getPortNames().indexOf(m.portName) + 1;
          lines.push(
            `${padToWidth(this.abbreviateInterface(m.portName), 10)}`
            + `${padToWidth((agent.rateOf(m) ? 'F' : 'S') + (m.mode === 'active' ? 'A' : 'P'), 8)}`
            + `${padToWidth(iosLacpState(m.state), 10)}`
            + `${padToWidth(String(m.portPriority), 14)}`
            + `${padToWidth(hex(m.groupId), 10)}${padToWidth(hex(m.groupId), 8)}`
            + `${padToWidth(hex(numero), 12)}`
            + `${hex(buildActorState(m.mode, m, agent.rateOf(m)))}`,
          );
        }
      }
      return lines.join('\n');
    }

    if (what === 'counters') {
      const lines = [
        '             LACPDUs         Marker      Marker Response    LACPDUs',
        'Port       Sent   Recv     Sent   Recv     Sent   Recv      Pkts Err',
        '---------------------------------------------------------------------',
      ];
      for (const m of members) {
        const s = agent.getStatistics(m.portName);
        const k = agent.getMarkerStatistics(m.portName);
        lines.push(
          `${padToWidth(this.abbreviateInterface(m.portName), 11)}`
          + `${padToWidth(String(s.sent), 7)}${padToWidth(String(s.received), 9)}`
          + `${padToWidth(String(k.sent), 7)}${padToWidth(String(k.received), 9)}`
          + `${padToWidth(String(k.responseSent), 7)}${padToWidth(String(k.responseReceived), 10)}0`,
        );
      }
      return lines.join('\n');
    }

    return CISCO_ERRORS.INVALID_INPUT;
  }

  /**
   * 802.1X on the Cisco side. `Dot1xAgent` is real — genuine EAP rounds,
   * a RADIUS backend, and a port whose forwarding is actually gated on
   * authorisation — and the Huawei shell has driven it all along. The
   * Cisco switch built one and offered no way to reach it, so every
   * `dot1x` line in a Catalyst lab came back `% Invalid input`.
   *
   * What the agent does not model is refused rather than accepted in
   * silence: it authorises a port for one supplicant, so `host-mode`
   * has nothing to vary, and it has no periodic re-authentication timer
   * (its `reauthCount` counts EAP request retries, not re-auth cycles).
   */
  private registerDot1x(trie: {
    config: CommandTrie; configIf: CommandTrie; privileged: CommandTrie;
  }): void {
    const agent = () => this.d().getDot1xAgent();

    trie.config.register('dot1x system-auth-control', 'Enable 802.1X globally', () => {
      agent().setSystemAuthControl(true);
      return '';
    });
    trie.config.register('no dot1x system-auth-control', 'Disable 802.1X globally', () => {
      agent().setSystemAuthControl(false);
      return '';
    });

    // The PAE role registers the port with the authenticator; on its own
    // it does not control anything — `port-control` decides that.

    const MODES: Record<string, import('@/network/dot1x/types').Dot1xPortMode> = {
      auto: 'auto',
      'force-authorized': 'force-authorized',
      'force-unauthorized': 'force-unauthorized',
    };
    trie.configIf.registerGreedy('dot1x port-control', '802.1X port control mode', (args) => {
      const mode = MODES[(args[0] ?? '').toLowerCase()];
      if (!mode) return CISCO_ERRORS.INVALID_INPUT;
      return this.applyToSelectedInterfaces(portName => {
        agent().setPortMode(portName, mode);
        return '';
      });
    });

    trie.configIf.registerGreedy('dot1x timeout', '802.1X timers', (args) => {
      const which = (args[0] ?? '').toLowerCase();
      const value = parseInt(args[1] ?? '', 10);
      if (which !== 'quiet-period') {
        return `% Only quiet-period is supported; this switch has no ${which || 'such'} timer.`;
      }
      if (isNaN(value) || value < 1 || value > 65535) return '% Invalid value, valid range is 1 to 65535.';
      return this.applyToSelectedInterfaces(portName => {
        agent().setHoldTime(value * 1000, portName);
        return '';
      });
    });

    trie.configIf.registerGreedy('dot1x host-mode', '802.1X host mode', () =>
      '% Host modes are not supported: a port authorises a single supplicant.');
    trie.configIf.register('dot1x reauthentication', 'Periodic re-authentication', () =>
      '% Periodic re-authentication is not supported on this switch.');

    trie.privileged.registerGreedy('show dot1x', 'Display 802.1X state', (args) =>
      this.showDot1x(args));
  }

  private showDot1x(args: string[]): string {
    const agent = this.d().getDot1xAgent();
    const cfg = agent.getConfig();
    const head = [
      `Sysauthcontrol              ${cfg.enabled ? 'Enabled' : 'Disabled'}`,
      `Dot1x Protocol Version      2`,
    ];
    const first = (args[0] ?? '').toLowerCase();
    if (args.length === 0 || first === 'all') {
      const ports = agent.listPorts();
      if (ports.length === 0) return head.join('\n');
      const out = [...head];
      for (const rt of ports) out.push('', ...this.dot1xPortBlock(rt));
      return out.join('\n');
    }
    if (first === 'interface') {
      const name = this.resolveInterfaceName(args.slice(1).join(' '));
      const rt = name ? agent.getPortRuntime(name) : undefined;
      if (!rt) return '% Dot1x is not enabled on the specified interface';
      return this.dot1xPortBlock(rt).join('\n');
    }
    return CISCO_ERRORS.INVALID_INPUT;
  }

  private dot1xPortBlock(rt: import('@/network/dot1x/types').Dot1xPortRuntime): string[] {
    return [
      `Dot1x Info for ${rt.port}`,
      '-----------------------------------',
      `PAE                       = AUTHENTICATOR`,
      `PortControl               = ${rt.mode.toUpperCase()}`,
      `ControlDirection          = Both`,
      `HostMode                  = SINGLE_HOST`,
      `QuietPeriod               = ${Math.round(rt.holdMs / 1000)}`,
      `MaxReq                    = ${rt.maxReauthReq}`,
      `Status                    = ${rt.state.toUpperCase()}`,
      `Authorized                = ${this.d().getDot1xAgent().isPortAuthorized(rt.port) ? 'YES' : 'NO'}`,
      `Supplicant                = ${rt.lastSupplicantMac ?? 'none'}`,
      `Identity                  = ${rt.identity ?? 'none'}`,
    ];
  }

  /** `[no] shutdown` for either a physical port or a management SVI. */
  private setIfAdminState(iface: string, up: boolean): string {
    const vlan = this.sviVlanId(iface);
    if (vlan !== null) { this.d().setSviAdminUp(vlan, up); return ''; }
    const port = this.d().getPort(iface);
    if (port) { port.setAdminShutdown(!up); return ''; }
    return '% Error';
  }

  protected override resolveInterfaceName(input: string): string | null {
    return this.resolvePortName(input);
  }

  selectedPortChannelIds(): number[] {
    return this.selectedInterfaceRange
      .map(n => /^Port-channel(\d+)$/i.exec(n))
      .filter((m): m is RegExpExecArray => m !== null)
      .map(m => Number(m[1]));
  }

  setPortChannelMinLinks(groupId: number, value: number): void {
    this.requireLacp().setGroupLimits(groupId, { minLinks: value });
  }

  setPortChannelMaxBundle(groupId: number, value: number): void {
    this.requireLacp().setGroupLimits(groupId, { maxLinks: value });
  }

  private adoptInterfaceLines(aggregate: string, member: string): void {
    if (this.ifExtra.has(aggregate)) return;
    const encapsulation = (this.ifExtra.get(member) ?? []).filter((line) => line.startsWith('switchport trunk encapsulation'));
    if (encapsulation.length > 0) this.ifExtra.set(aggregate, encapsulation);
  }

  private membresDuPortChannel(nom: string): string[] {
    const m = /^Port-channel(\d+)$/i.exec(nom);
    if (!m) return [];
    const lacp = (this.d() as unknown as { getLacpAgent?: () => {
      getGroupMembers(id: number): Array<{ portName: string }>;
    } }).getLacpAgent?.();
    return lacp?.getGroupMembers(Number(m[1])).map(p => p.portName) ?? [];
  }

  private applyToSelectedInterfaces(fn: (portName: string) => string): string {
    const results: string[] = [];
    for (const portName of this.selectedInterfaceRange) {
      if (/^Port-channel\d+$/i.test(portName)) {
        // Sur IOS la configuration de niveau 2 vit sur le Port-channel
        // et les membres la PRENNENT ; un faisceau encore vide se
        // configure donc, et le membre qui arrive herite.
        this.d().ensureAggregateSwitchportConfig(portName);
        const r = fn(portName);
        if (r) results.push(r);
        for (const membre of this.membresDuPortChannel(portName)) {
          this.d().inheritAggregateSwitchport(portName, membre);
        }
        continue;
      }
      const result = fn(portName);
      if (result) results.push(result);
    }
    return results.join('\n');
  }

  // ─── Utility ──────────────────────────────────────────────────────

  /** Compact a sorted VLAN list into ranges, e.g. [1,2,3,5] → "1-3,5" */
  private compactVlanList(sorted: number[]): string {
    return compactVlanList(sorted);
  }

  private qosRunningConfigLines(cfg: SwitchportConfig): string[] {
    const lines: string[] = [];
    if (cfg.trustMode === 'cos') lines.push(' mls qos trust cos');
    else if (cfg.trustMode === 'dscp') lines.push(' mls qos trust dscp');
    if (cfg.defaultCos !== undefined) lines.push(` mls qos cos ${cfg.defaultCos}`);
    if (cfg.priorityExtend?.mode === 'cos') lines.push(` switchport priority extend cos ${cfg.priorityExtend.value}`);
    else if (cfg.priorityExtend?.mode === 'trust') lines.push(' switchport priority extend trust');
    return lines;
  }

  private parseVlanList(input: string): Set<number> | null {
    return parseVlanList(input);
  }

  /**
   * Une ligne de la vue d'ACL nommee, ecrite dans le MOTEUR.
   *
   * Les cinq mots-cles poussaient une ligne de TEXTE dans un magasin
   * parallele, et seuls `permit`/`deny` atteignaient le moteur -- par un
   * analyseur qui ne lisait que protocole, source et destination. `no`
   * n'atteignait rien du tout : la regle disparaissait de la vue et
   * continuait de filtrer.
   */
  /**
   * Le commutateur nomme sa sous-vue d'ACL `config-acl` la ou le routeur
   * a `config-{std,ext}-nacl`. Le socle ne reconnaissait donc pas la
   * sienne, et la forme numerotee nue d'IOS -- `10 permit ip any any`,
   * celle qu'on tape -- y etait refusee alors qu'elle marchait sur le
   * routeur. La regle appartient au shell, pas au socle : elle est
   * surchargee ici plutot qu'ajoutee a `CiscoShellBase`.
   */
  protected override isAclSubMode(): boolean {
    return super.isAclSubMode() || this.mode === 'config-acl';
  }

  private abbreviateInterface(name: string): string {
    return ciscoShortInterfaceName(name);
  }

  private aggregateOf(portName: string): string {
    return this.d().bundledInto?.(portName) ?? portName;
  }
}
