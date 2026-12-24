import type { BitToken } from './TcpdumpTokens';

export const SYSTEM_ID_LEN = 6;
export const NODE_ID_LEN = SYSTEM_ID_LEN + 1;
export const LSP_ID_LEN = SYSTEM_ID_LEN + 2;

export const PDU_L1_LAN_IIH = 15;
export const PDU_L2_LAN_IIH = 16;
export const PDU_PTP_IIH = 17;
export const PDU_L1_LSP = 18;
export const PDU_L2_LSP = 20;
export const PDU_L1_CSNP = 24;
export const PDU_L2_CSNP = 25;
export const PDU_L1_PSNP = 26;
export const PDU_L2_PSNP = 27;

export const PDU_NAMES: Readonly<Record<number, string>> = {
  15: 'L1 Lan IIH', 16: 'L2 Lan IIH', 17: 'p2p IIH', 18: 'L1 LSP', 20: 'L2 LSP', 24: 'L1 CSNP', 25: 'L2 CSNP', 26: 'L1 PSNP', 27: 'L2 PSNP',
};

export const TLV_AREA_ADDR = 1;
export const TLV_IS_REACH = 2;
export const TLV_ESNEIGH = 3;
export const TLV_PART_DIS = 4;
export const TLV_PREFIX_NEIGH = 5;
export const TLV_ISNEIGH = 6;
export const TLV_INSTANCE_ID = 7;
export const TLV_PADDING = 8;
export const TLV_LSP = 9;
export const TLV_AUTH = 10;
export const TLV_CHECKSUM = 12;
export const TLV_POI = 13;
export const TLV_LSP_BUFFERSIZE = 14;
export const TLV_EXT_IS_REACH = 22;
export const TLV_IS_ALIAS_ID = 24;
export const TLV_DECNET_PHASE4 = 42;
export const TLV_LUCENT_PRIVATE = 66;
export const TLV_INT_IP_REACH = 128;
export const TLV_PROTOCOLS = 129;
export const TLV_EXT_IP_REACH = 130;
export const TLV_IDRP_INFO = 131;
export const TLV_IPADDR = 132;
export const TLV_IPAUTH = 133;
export const TLV_TE_ROUTER_ID = 134;
export const TLV_EXTD_IP_REACH = 135;
export const TLV_HOSTNAME = 137;
export const TLV_SHARED_RISK_GROUP = 138;
export const TLV_MT_PORT_CAP = 143;
export const TLV_MT_CAPABILITY = 144;
export const TLV_NORTEL_PRIVATE1 = 176;
export const TLV_NORTEL_PRIVATE2 = 177;
export const TLV_RESTART_SIGNALING = 211;
export const TLV_MT_IS_REACH = 222;
export const TLV_MT_SUPPORTED = 229;
export const TLV_IP6ADDR = 232;
export const TLV_MT_IP_REACH = 235;
export const TLV_IP6_REACH = 236;
export const TLV_MT_IP6_REACH = 237;
export const TLV_PTP_ADJ = 240;
export const TLV_IIH_SEQNR = 241;
export const TLV_ROUTER_CAPABILITY = 242;
export const TLV_VENDOR_PRIVATE = 250;

export const TLV_NAMES: Readonly<Record<number, string>> = {
  1: 'Area address(es)', 2: 'IS Reachability', 3: 'ES Neighbor(s)', 4: 'Partition DIS', 5: 'Prefix Neighbors', 6: 'IS Neighbor(s)',
  7: 'Instance Identifier', 8: 'Padding', 9: 'LSP entries', 10: 'Authentication', 12: 'Checksum', 13: 'Purge Originator Identifier',
  14: 'LSP Buffersize', 22: 'Extended IS Reachability', 24: 'IS Alias ID', 42: 'DECnet Phase IV', 66: 'Lucent Proprietary',
  128: 'IPv4 Internal Reachability', 129: 'Protocols supported', 130: 'IPv4 External Reachability', 131: 'Inter-Domain Information Type',
  132: 'IPv4 Interface address(es)', 133: 'IPv4 authentication (deprecated)', 134: 'Traffic Engineering Router ID',
  135: 'Extended IPv4 Reachability', 138: 'Shared Risk Link Group', 143: 'Multi-Topology-Aware Port Capability',
  144: 'Multi-Topology Capability', 176: 'Nortel Proprietary', 177: 'Nortel Proprietary', 137: 'Hostname', 211: 'Restart Signaling',
  222: 'Multi Topology IS Reachability', 229: 'Multi Topology', 232: 'IPv6 Interface address(es)', 235: 'Multi-Topology IPv4 Reachability',
  236: 'IPv6 reachability', 237: 'Multi-Topology IP6 Reachability', 240: 'Point-to-point Adjacency State', 241: 'Hello PDU Sequence Number',
  242: 'IS-IS Router Capability', 250: 'Vendor Private',
};

export const ROUTER_CAPABILITY_FLAGS: readonly BitToken[] = [[0x01, 'S bit'], [0x02, 'D bit']];

export const SUBTLV_ROUTER_CAP_SR = 2;
export const ROUTER_CAPABILITY_SUBTLV_NAMES: Readonly<Record<number, string>> = { 2: 'SR-Capabilities' };
export const ROUTER_CAPABILITY_SR_FLAGS: readonly BitToken[] = [[0x80, 'ipv4'], [0x40, 'ipv6']];

export const EXT_IS_REACH_ADMIN_GROUP = 3;
export const EXT_IS_REACH_LINK_LOCAL_REMOTE_ID = 4;
export const EXT_IS_REACH_LINK_REMOTE_ID = 5;
export const EXT_IS_REACH_IPV4_INTF_ADDR = 6;
export const EXT_IS_REACH_IPV4_NEIGHBOR_ADDR = 8;
export const EXT_IS_REACH_MAX_LINK_BW = 9;
export const EXT_IS_REACH_RESERVABLE_BW = 10;
export const EXT_IS_REACH_UNRESERVED_BW = 11;
export const EXT_IS_REACH_BW_CONSTRAINTS_OLD = 12;
export const EXT_IS_REACH_TE_METRIC = 18;
export const EXT_IS_REACH_LINK_ATTRIBUTE = 19;
export const EXT_IS_REACH_LINK_PROTECTION_TYPE = 20;
export const EXT_IS_REACH_INTF_SW_CAP_DESCR = 21;
export const EXT_IS_REACH_BW_CONSTRAINTS = 22;
export const EXT_IS_REACH_LAN_ADJ_SEGMENT_ID = 32;
export const SPB_METRIC = 29;

export const EXT_IS_REACH_SUBTLV_NAMES: Readonly<Record<number, string>> = {
  3: 'Administrative groups', 4: 'Link Local/Remote Identifier', 5: 'Link Remote Identifier', 6: 'IPv4 interface address',
  8: 'IPv4 neighbor address', 9: 'Maximum link bandwidth', 10: 'Reservable link bandwidth', 11: 'Unreserved bandwidth',
  18: 'Traffic Engineering Metric', 19: 'Link Attribute', 20: 'Link Protection Type', 21: 'Interface Switching Capability',
  12: 'Bandwidth Constraints (old)', 22: 'Bandwidth Constraints', 32: 'LAN Adjacency Segment Identifier', 29: 'SPB Metric',
  250: 'Reserved for cisco specific extensions', 251: 'Reserved for cisco specific extensions', 252: 'Reserved for cisco specific extensions',
  253: 'Reserved for cisco specific extensions', 254: 'Reserved for cisco specific extensions', 255: 'Reserved for future expansion',
};

export const EXTD_IP_REACH_ADMIN_TAG32 = 1;
export const EXTD_IP_REACH_ADMIN_TAG64 = 2;
export const EXTD_IP_REACH_PREFIX_SID = 3;
export const EXTD_IP_REACH_MGMT_PREFIX_COLOR = 117;

export const EXT_IP_REACH_SUBTLV_NAMES: Readonly<Record<number, string>> = {
  1: '32-Bit Administrative tag', 2: '64-Bit Administrative tag', 3: 'Prefix SID', 117: 'Management Prefix Color',
};

export const PREFIX_SID_FLAG_V = 0x08;
export const PREFIX_SID_FLAGS: readonly BitToken[] = [
  [0x80, 'Readvertisement'], [0x40, 'Node'], [0x20, 'No-PHP'], [0x10, 'Explicit NULL'], [0x08, 'Value'], [0x04, 'Local'],
];
export const PREFIX_SID_ALGORITHMS: Readonly<Record<number, string>> = { 0: 'SPF', 1: 'strict-SPF' };

export const LINK_ATTRIBUTE_FLAGS: readonly BitToken[] = [
  [0x01, 'Local Protection Available'], [0x02, 'Link excluded from local protection path'], [0x04, 'Local maintenance required'],
];

export const LAN_ADJ_SID_FLAGS: readonly BitToken[] = [
  [0x80, 'Address family IPv6'], [0x40, 'Backup'], [0x20, 'Value'], [0x10, 'Local significance'], [0x08, 'Set of adjacencies'], [0x04, 'Persistent'],
];

export const SUBTLV_AUTH_SIMPLE = 1;
export const SUBTLV_AUTH_GENERIC = 3;
export const SUBTLV_AUTH_MD5 = 54;
export const SUBTLV_AUTH_MD5_LEN = 16;
export const SUBTLV_AUTH_PRIVATE = 255;
export const AUTH_NAMES: Readonly<Record<number, string>> = {
  1: 'simple text password', 3: 'Generic Crypto key-id', 54: 'HMAC-MD5 password', 255: 'Routing Domain private password',
};

export const IDRP_NAMES: Readonly<Record<number, string>> = { 0: 'Reserved', 1: 'Routing-Domain Specific', 2: 'AS Number Tag' };

export const SPB_MCID = 4;
export const SPB_DIGEST = 5;
export const SPB_BVID = 6;
export const SPB_INSTANCE = 1;
export const SPBM_SI = 3;
export const SPB_MCID_LEN = 51;
export const SPB_MCID_MIN_LEN = 102;
export const SPB_DIGEST_MIN_LEN = 33;
export const SPB_INSTANCE_MIN_LEN = 19;
export const SPB_INSTANCE_VLAN_TUPLE_LEN = 8;

export const MT_PORT_CAP_SUBTLV_NAMES: Readonly<Record<number, string>> = { 4: 'SPB MCID', 5: 'SPB Digest', 6: 'SPB BVID' };
export const MT_CAPABILITY_SUBTLV_NAMES: Readonly<Record<number, string>> = { 1: 'SPB Instance', 3: 'SPBM Service Identifier and Unicast Address' };

export const MT_FLAGS: readonly BitToken[] = [[0x4000, 'ATT bit set'], [0x8000, 'Overload bit set']];
export const MT_NAMES: Readonly<Record<number, string>> = {
  0: 'IPv4 unicast', 1: 'In-Band Management', 2: 'IPv6 unicast', 3: 'Multicast', 4095: 'Development, Experimental or Proprietary',
};

export const IIH_CIRCUIT_TYPES: Readonly<Record<number, string>> = { 1: 'Level 1 only', 2: 'Level 2 only', 3: 'Level 1, Level 2' };

export const LSP_IS_TYPES: Readonly<Record<number, string>> = { 0: 'Unused 0x0 (invalid)', 1: 'L1 IS', 2: 'Unused 0x2 (invalid)', 3: 'L2 IS' };

export const PTP_ADJACENCY_STATES: Readonly<Record<number, string>> = { 0: 'Up', 1: 'Initializing', 2: 'Down' };

export const IS_REACH_VIRTUAL: Readonly<Record<number, string>> = { 0: 'IsNotVirtual', 1: 'IsVirtual' };

export const RESTART_FLAGS: readonly BitToken[] = [[0x1, 'Restart Request'], [0x2, 'Restart Acknowledgement'], [0x4, 'Suppress adjacency advertisement']];

export const NLPID_NAMES: Readonly<Record<number, string>> = {
  0x00: 'NULL', 0x08: 'Q.933', 0x09: 'LMI', 0x80: 'SNAP', 0x81: 'CLNP', 0x82: 'ES-IS', 0x83: 'IS-IS', 0x84: 'CONS', 0x85: 'IDRP',
  0xc1: 'ISIS_SPB', 0xb1: 'FRF.15', 0xcc: 'IPv4', 0xcf: 'PPP', 0x8a: 'X25 ES-IS', 0x8e: 'IPv6',
};
