export const NETDEV_FEATURE_NAMES: readonly string[] = [
  'tx-scatter-gather',
  'tx-checksum-ipv4',
  'tx-checksum-ip-generic',
  'tx-checksum-ipv6',
  'highdma',
  'tx-scatter-gather-fraglist',
  'tx-vlan-hw-insert',
  'rx-vlan-hw-parse',
  'rx-vlan-filter',
  'tx-vlan-stag-hw-insert',
  'rx-vlan-stag-hw-parse',
  'rx-vlan-stag-filter',
  'vlan-challenged',
  'tx-generic-segmentation',
  'tx-lockless',
  'netns-local',
  'rx-gro',
  'rx-gro-hw',
  'rx-lro',
  'tx-tcp-segmentation',
  'tx-gso-robust',
  'tx-tcp-ecn-segmentation',
  'tx-tcp-mangleid-segmentation',
  'tx-tcp6-segmentation',
  'tx-fcoe-segmentation',
  'tx-gre-segmentation',
  'tx-gre-csum-segmentation',
  'tx-ipxip4-segmentation',
  'tx-ipxip6-segmentation',
  'tx-udp_tnl-segmentation',
  'tx-udp_tnl-csum-segmentation',
  'tx-gso-partial',
  'tx-tunnel-remcsum-segmentation',
  'tx-sctp-segmentation',
  'tx-esp-segmentation',
  'tx-udp-segmentation',
  'tx-gso-list',
  'tx-checksum-fcoe-crc',
  'tx-checksum-sctp',
  'fcoe-mtu',
  'rx-ntuple-filter',
  'rx-hashing',
  'rx-checksum',
  'tx-nocache-copy',
  'loopback',
  'rx-fcs',
  'rx-all',
  'l2-fwd-offload',
  'hw-tc-offload',
  'esp-hw-offload',
  'esp-tx-csum-hw-offload',
  'rx-udp_tunnel-port-offload',
  'tls-hw-record',
  'tls-hw-tx-offload',
  'tls-hw-rx-offload',
  'rx-gro-list',
  'macsec-hw-offload',
  'rx-udp-gro-forwarding',
  'hsr-tag-ins-offload',
  'hsr-tag-rm-offload',
  'hsr-fwd-offload',
  'hsr-dup-offload',
];

type FeatureSet = ReadonlySet<string>;

export interface NetdevFeatureState {
  readonly hw: FeatureSet;
  readonly active: FeatureSet;
  readonly nochange: FeatureSet;
}

const LEGACY_FLAGS: ReadonlyArray<readonly [string, string]> = [
  ['rx-checksumming', 'rx-checksum'],
  ['tx-checksumming', 'tx-checksum-*'],
  ['scatter-gather', 'tx-scatter-gather*'],
  ['tcp-segmentation-offload', 'tx-tcp*-segmentation'],
  ['generic-segmentation-offload', 'tx-generic-segmentation'],
  ['generic-receive-offload', 'rx-gro'],
  ['large-receive-offload', 'rx-lro'],
  ['rx-vlan-offload', 'rx-vlan-hw-parse'],
  ['tx-vlan-offload', 'tx-vlan-hw-insert'],
  ['ntuple-filters', 'rx-ntuple-filter'],
  ['receive-hashing', 'rx-hashing'],
];

const NEVER_CHANGE: FeatureSet = new Set(['vlan-challenged', 'tx-lockless', 'netns-local']);

function patternMatches(name: string, pattern: string): boolean {
  const star = pattern.indexOf('*');
  if (star === -1) return name === pattern;
  if (name.length + 1 < pattern.length) return false;
  if (!name.startsWith(pattern.slice(0, star))) return false;
  return name.endsWith(pattern.slice(star + 1));
}

function line(state: NetdevFeatureState, name: string, label: string, prefix: string): string {
  const fixed = !state.hw.has(name) || state.nochange.has(name);
  return `${prefix}${label}: ${state.active.has(name) ? 'on' : 'off'}${fixed ? ' [fixed]' : ''}`;
}

export function renderNetdevFeatures(device: string, state: NetdevFeatureState): string {
  const owner = NETDEV_FEATURE_NAMES.map((name) => LEGACY_FLAGS.findIndex(([, pattern]) => patternMatches(name, pattern)));
  const lines = [`Features for ${device}:`];
  LEGACY_FLAGS.forEach(([label], flag) => {
    const members = NETDEV_FEATURE_NAMES.filter((_, index) => owner[index] === flag);
    if (members.length !== 1) lines.push(`${label}: ${members.some((name) => state.active.has(name)) ? 'on' : 'off'}`);
    if (members.length === 0) return;
    for (const name of members) lines.push(line(state, name, members.length === 1 ? label : name, members.length === 1 ? '' : '\t'));
  });
  NETDEV_FEATURE_NAMES.forEach((name, index) => {
    if (owner[index] < 0) lines.push(line(state, name, name, ''));
  });
  return lines.join('\n');
}

export function e1000FeatureState(): NetdevFeatureState {
  const driverHw = ['tx-scatter-gather', 'tx-checksum-ip-generic', 'rx-vlan-hw-parse', 'tx-tcp-segmentation'];
  const driverFeatures = ['tx-vlan-hw-insert', 'rx-vlan-filter', ...driverHw, 'highdma'];
  const hw = new Set([...driverHw, 'rx-checksum', 'rx-all', 'rx-fcs', 'tx-generic-segmentation', 'rx-gro', 'rx-gro-list',
    'rx-udp-gro-forwarding', 'tx-nocache-copy', 'tx-tcp-mangleid-segmentation']);
  const active = new Set([...driverFeatures, 'tx-generic-segmentation', 'rx-gro']);
  return { hw, active, nochange: NEVER_CHANGE };
}
