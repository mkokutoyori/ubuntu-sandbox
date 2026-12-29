/**
 * CLIStateMachine — Generic FSM for CLI mode transitions.
 *
 * Eliminates duplicated exit/end logic across CiscoIOSShell, CiscoSwitchShell,
 * and HuaweiVRPShell. Each shell defines its mode hierarchy declaratively,
 * and the FSM handles navigation (exit → parent, end → privileged/user).
 */

// ─── Mode Hierarchy Definition ────────────────────────────────────

export interface ModeDefinition {
  /** Parent mode to return to on `exit`/`quit`. null = top-level (no parent). */
  parent: string | null;
  /** State fields to clear when exiting this mode. */
  clearOnExit?: string[];
}

export type ModeHierarchy = Record<string, ModeDefinition>;

/**
 * Generic CLI state machine. Works for Cisco IOS, Cisco Switch, and Huawei VRP.
 *
 * Usage:
 * ```ts
 * const fsm = new CLIStateMachine('user', CISCO_IOS_MODES);
 * fsm.exit();  // user → user (no-op) or config-if → config
 * fsm.end();   // any config mode → privileged
 * ```
 */
export class CLIStateMachine<TMode extends string = string> {
  private _mode: TMode;
  private readonly hierarchy: ModeHierarchy;
  private readonly topLevel: TMode;
  private readonly execLevel: TMode;

  /**
   * @param initial    Starting mode (e.g. 'user')
   * @param hierarchy  Mode definitions with parent pointers
   * @param topLevel   The top-most mode (e.g. 'user')
   * @param execLevel  The privileged/exec mode to jump to on `end` (e.g. 'privileged' or 'user')
   */
  constructor(
    initial: TMode,
    hierarchy: ModeHierarchy,
    topLevel: TMode,
    execLevel: TMode,
  ) {
    this._mode = initial;
    this.hierarchy = hierarchy;
    this.topLevel = topLevel;
    this.execLevel = execLevel;
  }

  get mode(): TMode { return this._mode; }
  set mode(m: TMode) { this._mode = m; }

  /**
   * Navigate one level up in the hierarchy (exit/quit).
   * Returns the fields that should be cleared, if any.
   */
  exit(): { newMode: TMode; fieldsToCllear: string[] } {
    const def = this.hierarchy[this._mode];
    if (!def || def.parent === null) {
      // Already at top level
      return { newMode: this._mode, fieldsToCllear: [] };
    }
    const fields = def.clearOnExit ?? [];
    this._mode = def.parent as TMode;
    return { newMode: this._mode, fieldsToCllear: fields };
  }

  /**
   * Jump directly to exec/privileged level (end/Ctrl-Z).
   * Returns the fields that should be cleared, if any.
   */
  end(): { newMode: TMode; fieldsToCllear: string[] } {
    if (this._mode === this.topLevel || this._mode === this.execLevel) {
      return { newMode: this._mode, fieldsToCllear: [] };
    }
    // Collect all fields to clear by walking up the hierarchy
    const fields: string[] = [];
    let current = this._mode as string;
    while (current !== this.execLevel && current !== this.topLevel) {
      const def = this.hierarchy[current];
      if (!def) break;
      if (def.clearOnExit) fields.push(...def.clearOnExit);
      if (def.parent === null) break;
      current = def.parent;
    }
    this._mode = this.execLevel;
    return { newMode: this._mode, fieldsToCllear: fields };
  }

  /**
   * Check if the current mode is a config mode (not top-level or exec-level).
   */
  isConfigMode(): boolean {
    return this._mode !== this.topLevel && this._mode !== this.execLevel;
  }
}

// ─── Cisco IOS Mode Hierarchy ─────────────────────────────────────

export const CISCO_IOS_MODES: ModeHierarchy = {
  'user':                      { parent: null },
  'privileged':                { parent: 'user' },
  'config':                    { parent: 'privileged' },
  'config-if':                 { parent: 'config', clearOnExit: ['selectedInterface', 'selectedInterfaceRange'] },
  'config-subif':              { parent: 'config', clearOnExit: ['selectedInterface', 'selectedInterfaceRange'] },
  'config-line':               { parent: 'config' },
  // La vue en cours de declaration est oubliee en sortant, comme le pool
  // DHCP ou l'ACL selectionnee : sans quoi un `secret` tape plus tard
  // atterrirait dans une vue qu'on croyait avoir quittee.
  'config-view':               { parent: 'config', clearOnExit: ['selectedParserView'] },
  'config-dhcp':               { parent: 'config', clearOnExit: ['selectedDHCPPool'] },
  'config-router':             { parent: 'config', clearOnExit: ['selectedRoutingProto'] },
  'config-router-af':          { parent: 'config-router' },
  'config-evpn-evi':           { parent: 'config' },
  'config-vlan-config':        { parent: 'config' },
  'config-if-nve':             { parent: 'config' },
  'config-vrf':                { parent: 'config', clearOnExit: ['selectedVRF'] },
  'config-vlan':               { parent: 'config', clearOnExit: ['selectedVLAN'] },
  'config-track':              { parent: 'config', clearOnExit: ['selectedTrack'] },
  'config-ipsla':              { parent: 'config', clearOnExit: ['selectedIpSla'] },
  // Une fois le type d'opération choisi, IOS descend dans un sous-mode
  // propre à ce type et le prompt change. `exit` en remonte jusqu'à
  // `config` : le type ne se rejoue pas.
  'config-ipsla-echo':         { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-icmpjitter':   { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-jitter':       { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-udp':          { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-tcp':          { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-http':         { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-dns':          { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-pathecho':     { parent: 'config', clearOnExit: ['selectedIpSla'] },
  'config-ipsla-http-raw':     { parent: 'config-ipsla-http', clearOnExit: [] },
  'config-route-map':          { parent: 'config', clearOnExit: ['selectedRouteMap'] },
  'config-router-ospf':        { parent: 'config' },
  'config-router-ospfv3':      { parent: 'config' },
  'config-std-nacl':           { parent: 'config', clearOnExit: ['selectedACL', 'selectedACLType'] },
  'config-ext-nacl':           { parent: 'config', clearOnExit: ['selectedACL', 'selectedACLType'] },
  'config-ipv6-nacl':          { parent: 'config', clearOnExit: ['selectedACL', 'selectedACLType'] },
  'config-isakmp':             { parent: 'config', clearOnExit: ['selectedISAKMPPriority'] },
  'config-isakmp-profile':     { parent: 'config', clearOnExit: ['selectedISAKMPProfile'] },
  'config-keyring':            { parent: 'config', clearOnExit: ['selectedISAKMPKeyring'] },
  'config-tfset':              { parent: 'config', clearOnExit: ['selectedTransformSet'] },
  'config-crypto-map':         { parent: 'config', clearOnExit: ['selectedCryptoMap', 'selectedCryptoMapSeq'] },
  'config-ipsec-profile':      { parent: 'config', clearOnExit: ['selectedIPSecProfile'] },
  'config-ikev2-proposal':     { parent: 'config', clearOnExit: ['selectedIKEv2Proposal'] },
  'config-ikev2-policy':       { parent: 'config', clearOnExit: ['selectedIKEv2Policy'] },
  'config-ikev2-keyring':      { parent: 'config', clearOnExit: ['selectedIKEv2Keyring'] },
  'config-ikev2-keyring-peer': { parent: 'config-ikev2-keyring', clearOnExit: ['selectedIKEv2KeyringPeer'] },
  'config-ikev2-profile':      { parent: 'config', clearOnExit: ['selectedIKEv2Profile'] },
  'config-gdoi-group':         { parent: 'config', clearOnExit: ['selectedGdoiGroup'] },
  'config-time-range':         { parent: 'config', clearOnExit: ['selectedTimeRange'] },
  'config-network-group':      { parent: 'config', clearOnExit: ['selectedObjectGroup'] },
  'config-cmap':               { parent: 'config', clearOnExit: ['selectedClassMap'] },
  'config-pmap':               { parent: 'config', clearOnExit: ['selectedPolicyMap'] },
  'config-pmap-c':             { parent: 'config-pmap', clearOnExit: ['selectedPolicyClass'] },
  'config-cp':                 { parent: 'config' },
  'config-zone':               { parent: 'config', clearOnExit: ['selectedZone'] },
  'config-zone-pair':          { parent: 'config', clearOnExit: ['selectedZonePair'] },
  'config-radius-server':      { parent: 'config', clearOnExit: ['selectedRadiusServer'] },
  'config-tacacs-server':      { parent: 'config', clearOnExit: ['selectedTacacsServer'] },
  'config-aaa-group':          { parent: 'config', clearOnExit: ['selectedAaaGroup'] },
  'config-ca-trustpoint':      { parent: 'config', clearOnExit: ['selectedPkiTrustpoint'] },
  'config-ca-server':          { parent: 'config', clearOnExit: ['selectedPkiServer'] },
  'config-pw':                 { parent: 'config', clearOnExit: ['selectedPwClass'] },
  'config-vfi':                { parent: 'config', clearOnExit: ['selectedVfi'] },
  'config-ca-trustpool':       { parent: 'config', clearOnExit: [] },
  'config-isakmp-group':       { parent: 'config', clearOnExit: ['selectedIsakmpGroup'] },
  'config-crypto-ezvpn':       { parent: 'config', clearOnExit: ['selectedEzvpnTunnel'] },
  'config-browser-proxy':      { parent: 'config', clearOnExit: ['selectedBrowserProxy'] },
  'config-ca-certificate-map': { parent: 'config', clearOnExit: ['selectedCertificateMap'] },
  'config-crypto-identity':    { parent: 'config', clearOnExit: ['selectedCryptoIdentity'] },
  'config-applet':             { parent: 'config', clearOnExit: ['selectedApplet'] },
  'config-flow-exporter':      { parent: 'config', clearOnExit: ['selectedFlowExporter'] },
  'config-flow-record':        { parent: 'config', clearOnExit: ['selectedFlowRecord'] },
  'config-flow-monitor':       { parent: 'config', clearOnExit: ['selectedFlowMonitor'] },
  'config-archive':            { parent: 'config' },
  'config-archive-log':        { parent: 'config-archive' },
  'config-dhcp-class':         { parent: 'config' },
  'config-dhcp-pool-class':    { parent: 'config-dhcp' },
  'config-ipv6-dhcp':          { parent: 'config' },
  'config-keychain':           { parent: 'config', clearOnExit: ['selectedKeyChain'] },
  'config-keychain-key':       { parent: 'config-keychain', clearOnExit: ['selectedKeyChainKey'] },
  'config-ssh-pubkey':         { parent: 'config' },
  'config-ssh-pubkey-user':    { parent: 'config-ssh-pubkey' },
  'config-ssh-pubkey-server':  { parent: 'config-ssh-pubkey' },
  'config-ssh-pubkey-data':    { parent: 'config-ssh-pubkey-user' },
  'config-pubkey-chain':       { parent: 'config' },
  'config-pubkey-key':         { parent: 'config-pubkey-chain' },
  'config-pubkey-data':        { parent: 'config-pubkey-key' },
};

// ─── Cisco Switch Mode Hierarchy ──────────────────────────────────

export const CISCO_SWITCH_MODES: ModeHierarchy = {
  'user':        { parent: null },
  'privileged':  { parent: null },
  'config':      { parent: 'privileged' },
  'config-if':   { parent: 'config', clearOnExit: ['selectedInterface', 'selectedInterfaceRange'] },
  'config-vlan': { parent: 'config', clearOnExit: ['selectedVlan'] },
  'config-mst':  { parent: 'config' },
  'config-line': { parent: 'config' },
  // La vue en cours de declaration est oubliee en sortant, comme le pool
  // DHCP ou l'ACL selectionnee : sans quoi un `secret` tape plus tard
  // atterrirait dans une vue qu'on croyait avoir quittee.
  'config-view': { parent: 'config', clearOnExit: ['selectedParserView'] },
  'config-acl':  { parent: 'config', clearOnExit: ['selectedAcl'] },
  'config-std-nacl': { parent: 'config', clearOnExit: ['selectedAcl'] },
  'config-ext-nacl': { parent: 'config', clearOnExit: ['selectedAcl'] },
  'config-ext-macl': { parent: 'config', clearOnExit: ['selectedMacAcl'] },
  'config-ra-guard': { parent: 'config', clearOnExit: ['selectedRaGuardPolicy'] },
  'config-mka-policy': { parent: 'config', clearOnExit: ['selectedMkaPolicy'] },
  'config-keychain-macsec': { parent: 'config', clearOnExit: ['selectedMacsecChain'] },
  'config-keychain-macsec-key': { parent: 'config-keychain-macsec', clearOnExit: ['selectedMacsecKey'] },
  'config-dhcp': { parent: 'config', clearOnExit: ['selectedDhcpPool'] },
  'config-access-map': { parent: 'config', clearOnExit: ['selectedAccessMap'] },
  'config-time-range': { parent: 'config', clearOnExit: ['selectedTimeRange'] },
  'config-archive':     { parent: 'config' },
  'config-archive-log': { parent: 'config-archive' },
  'config-ssh-pubkey':      { parent: 'config' },
  'config-ssh-pubkey-user': { parent: 'config-ssh-pubkey' },
  'config-ssh-pubkey-server': { parent: 'config-ssh-pubkey' },
  'config-ssh-pubkey-data': { parent: 'config-ssh-pubkey-user' },
  'config-pubkey-chain': { parent: 'config' },
  'config-pubkey-key': { parent: 'config-pubkey-chain' },
  'config-pubkey-data': { parent: 'config-pubkey-key' },
  // Les trois sous-modes de la famille identite. Sans eux, un `exit`
  // depuis `config-tacacs-server` ne remontait nulle part : le shell y
  // restait, et TOUT ce qui suivait etait juge dans un mode ou seules
  // `address`/`key`/`timeout` existent — donc refuse, y compris
  // `aaa new-model`.
  'config-radius-server': { parent: 'config', clearOnExit: ['selectedRadiusServer'] },
  'config-tacacs-server': { parent: 'config', clearOnExit: ['selectedTacacsServer'] },
  'config-aaa-group':     { parent: 'config', clearOnExit: ['selectedAaaGroup'] },
};

// ─── Huawei VRP Mode Hierarchy ────────────────────────────────────

export const HUAWEI_VRP_MODES: ModeHierarchy = {
  'user':            { parent: null },
  'system':          { parent: 'user' },
  'interface':       { parent: 'system', clearOnExit: ['selectedInterface'] },
  'dhcp-pool':       { parent: 'system', clearOnExit: ['selectedPool'] },
  'ospf':            { parent: 'system' },
  'ospf-area':       { parent: 'ospf', clearOnExit: ['ospfArea'] },
  'ike-proposal':    { parent: 'system', clearOnExit: ['selectedIKEProposal'] },
  'ike-peer':        { parent: 'system', clearOnExit: ['selectedIKEPeer'] },
  'ipsec-proposal':  { parent: 'system', clearOnExit: ['selectedIPSecProposal'] },
  'ipsec-policy':    { parent: 'system', clearOnExit: ['selectedIPSecPolicy', 'selectedIPSecPolicySeq'] },
  'bgp':             { parent: 'system' },
  'isis':            { parent: 'system' },
};
