/**
 * PromptBuilder — Data-driven prompt generation strategy.
 *
 * Eliminates duplicated switch-on-mode prompt logic across
 * CiscoIOSShell, CiscoSwitchShell, and HuaweiVRPShell.
 *
 * Each vendor defines a PromptMap that maps mode → prompt template.
 * Templates use `{host}` for hostname and `{field}` for dynamic values.
 */

// ─── Prompt Template ──────────────────────────────────────────────

export type PromptTemplate = string | ((hostname: string, fields: Record<string, string | null>) => string);

export type PromptMap = Record<string, PromptTemplate>;

/**
 * Build a CLI prompt from a mode and hostname using a PromptMap.
 *
 * @param mode      Current CLI mode
 * @param hostname  Device hostname
 * @param promptMap Mode → prompt template mapping
 * @param fields    Dynamic field values for interpolation (selectedInterface, etc.)
 * @param fallback  Fallback prompt if mode not found
 */
export function buildPrompt(
  mode: string,
  hostname: string,
  promptMap: PromptMap,
  fields?: Record<string, string | null>,
  fallback?: string,
): string {
  const template = promptMap[mode];
  if (!template) return fallback ?? `${hostname}>`;

  if (typeof template === 'function') {
    return template(hostname, fields ?? {});
  }

  // Simple string interpolation: replace {host} and {fieldName}
  let result = template.replace('{host}', hostname);
  if (fields) {
    for (const [key, value] of Object.entries(fields)) {
      result = result.replace(`{${key}}`, value ?? '');
    }
  }
  return result;
}

// ─── Cisco IOS Prompt Map ─────────────────────────────────────────

export const CISCO_IOS_PROMPTS: PromptMap = {
  'user':                      '{host}>',
  'privileged':                '{host}#',
  'config':                    '{host}(config)#',
  'config-if':                 '{host}(config-if)#',
  'config-subif':              '{host}(config-subif)#',
  'config-line':               '{host}(config-line)#',
  'config-view':               '{host}(config-view)#',
  'config-dhcp':               '{host}(dhcp-config)#',
  'config-router':             '{host}(config-router)#',
  'config-router-af':          '{host}(config-router-af)#',
  'config-evpn-evi':           '{host}(config-evpn-evi)#',
  'config-vlan-config':        '{host}(config-vlan)#',
  'config-if-nve':             '{host}(config-if)#',
  'config-vrf':                '{host}(config-vrf)#',
  'config-vlan':               '{host}(config-vlan)#',
  'config-track':              '{host}(config-track)#',
  'config-ipsla':              '{host}(config-ip-sla)#',
  'config-ipsla-echo':         '{host}(config-ip-sla-echo)#',
  'config-ipsla-icmpjitter':   '{host}(config-ip-sla-icmpjitter)#',
  'config-ipsla-jitter':       '{host}(config-ip-sla-jitter)#',
  'config-ipsla-udp':          '{host}(config-ip-sla-udp)#',
  'config-ipsla-tcp':          '{host}(config-ip-sla-tcp)#',
  'config-ipsla-http':         '{host}(config-ip-sla-http)#',
  'config-ipsla-dns':          '{host}(config-ip-sla-dns)#',
  'config-ipsla-pathecho':     '{host}(config-ip-sla-pathEcho)#',
  'config-ipsla-http-raw':     '{host}(config-ip-sla-http-raw)#',
  'config-route-map':          '{host}(config-route-map)#',
  'config-router-ospf':        '{host}(config-router)#',
  'config-router-ospfv3':      '{host}(config-rtr)#',
  'config-std-nacl':           '{host}(config-std-nacl)#',
  'config-ext-nacl':           '{host}(config-ext-nacl)#',
  'config-ipv6-nacl':          '{host}(config-ipv6-nacl)#',
  'config-isakmp':             '{host}(config-isakmp)#',
  'config-isakmp-profile':     '{host}(conf-isa-prof)#',
  'config-keyring':            '{host}(config-keyring)#',
  'config-tfset':              '{host}(cfg-crypto-trans)#',
  'config-crypto-map':         '{host}(config-crypto-map)#',
  'config-ipsec-profile':      '{host}(ipsec-profile)#',
  'config-ikev2-proposal':     '{host}(config-ikev2-proposal)#',
  'config-ikev2-policy':       '{host}(config-ikev2-policy)#',
  'config-ikev2-keyring':      '{host}(config-ikev2-keyring)#',
  'config-ikev2-keyring-peer': '{host}(config-ikev2-keyring-peer)#',
  'config-ikev2-profile':      '{host}(config-ikev2-profile)#',
  'config-gdoi-group':         '{host}(config-gdoi-group)#',
  'config-time-range':         '{host}(config-time-range)#',
  'config-cmap':               '{host}(config-cmap)#',
  'config-pmap':               '{host}(config-pmap)#',
  'config-pmap-c':             '{host}(config-pmap-c)#',
  'config-cp':                 '{host}(config-cp)#',
  'config-zone':               '{host}(config-sec-zone)#',
  'config-zone-pair':          '{host}(config-sec-zone-pair)#',
  'config-radius-server':      '{host}(config-radius-server)#',
  'config-tacacs-server':      '{host}(config-tacacs-server)#',
  'config-aaa-group':          '{host}(config-sg-radius)#',
  'config-ca-trustpoint':      '{host}(ca-trustpoint)#',
  'config-ca-certificate-map': '{host}(ca-certificate-map)#',
  'config-ca-server':          '{host}(cs-server)#',
  'config-pw':                 '{host}(config-pw)#',
  'config-vfi':                '{host}(config-vfi)#',
  'config-ca-trustpool':       '{host}(ca-trustpool)#',
  'config-isakmp-group':       '{host}(config-isakmp-group)#',
  'config-crypto-ezvpn':       '{host}(config-crypto-ezvpn)#',
  'config-browser-proxy':      '{host}(config-browser-proxy)#',
  'config-crypto-identity':    '{host}(config-crypto-identity)#',
  'config-applet':             '{host}(config-applet)#',
  'config-flow-exporter':      '{host}(config-flow-exporter)#',
  'config-flow-record':        '{host}(config-flow-record)#',
  'config-flow-monitor':       '{host}(config-flow-monitor)#',
  'config-archive':            '{host}(config-archive)#',
  'config-archive-log':        '{host}(config-archive-log-cfg)#',
  'config-dhcp-class':         '{host}(config-dhcp-class)#',
  'config-dhcp-pool-class':    '{host}(config-dhcp-pool-class)#',
  'config-ipv6-dhcp':          '{host}(config-dhcpv6)#',
  'config-keychain':           '{host}(config-keychain)#',
  'config-keychain-key':       '{host}(config-keychain-key)#',
  'config-ssh-pubkey':         '{host}(conf-ssh-pubkey)#',
  'config-ssh-pubkey-user':    '{host}(conf-ssh-pubkey-user)#',
  'config-ssh-pubkey-server':  '{host}(conf-ssh-pubkey-server)#',
  'config-ssh-pubkey-data':   '{host}(conf-ssh-pubkey-data)#',
  'config-pubkey-chain':      '{host}(config-pubkey-chain)#',
  'config-pubkey-key':        '{host}(config-pubkey-key)#',
  'config-pubkey-data':       '{host}(config-pubkey)#',
  'config-network-group':      '{host}(config-network-group)#',
};

// ─── Cisco Switch Prompt Map ──────────────────────────────────────

export const CISCO_SWITCH_PROMPTS: PromptMap = {
  ...CISCO_IOS_PROMPTS,
  'config-mst':        '{host}(config-mst)#',
  'config-ext-macl':   '{host}(config-ext-macl)#',
  'config-ra-guard':   '{host}(config-ra-guard)#',
  'config-mka-policy': '{host}(config-mka-policy)#',
  'config-keychain-macsec': '{host}(config-keychain-macsec)#',
  'config-keychain-macsec-key': '{host}(config-keychain-macsec-key)#',
  'config-acl':        '{host}(config-ext-nacl)#',
  'config-access-map': '{host}(config-access-map)#',
};

// ─── Huawei VRP Prompt Map ────────────────────────────────────────

export const HUAWEI_VRP_PROMPTS: PromptMap = {
  'user':            '<{host}>',
  'system':          '[{host}]',
  'interface':       (host, f) => `[${host}-${f.selectedInterface ?? ''}]`,
  'dhcp-pool':       (host, f) => `[${host}-ip-pool-${f.selectedPool ?? ''}]`,
  'ospf':            (host) => `[${host}-ospf-1]`,
  'ospf-area':       (host, f) => `[${host}-ospf-1-area-${f.ospfArea ?? ''}]`,
  'ike-proposal':    (host, f) => `[${host}-ike-proposal-${f.selectedIKEProposal ?? ''}]`,
  'ike-peer':        (host, f) => `[${host}-ike-peer-${f.selectedIKEPeer ?? ''}]`,
  'ipsec-proposal':  (host, f) => `[${host}-ipsec-proposal-${f.selectedIPSecProposal ?? ''}]`,
  'ipsec-policy':    (host, f) => `[${host}-ipsec-policy-${f.selectedIPSecPolicy ?? ''}-${f.selectedIPSecPolicySeq ?? ''}]`,
  'bgp':             (host, f) => `[${host}-bgp${f.bgpAsn ? '-' + f.bgpAsn : ''}]`,
  'isis':            (host, f) => `[${host}-isis-${f.isisProcessId ?? '1'}]`,
};
