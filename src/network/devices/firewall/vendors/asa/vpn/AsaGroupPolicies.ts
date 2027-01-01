import type { IPAddress } from '@/network/core/types';

export type AsaMinutes = number | 'none';
export type AsaSplitPolicy = 'tunnelall' | 'tunnelspecified' | 'excludespecified';
export type AsaSeconds = number | 'none';

export interface ResolvedGroupPolicy {
  readonly filter: string | null;
  readonly idleMinutes: AsaMinutes;
  readonly sessionMinutes: AsaMinutes;
  readonly protocols: readonly string[];
  readonly dnsServers: readonly string[] | null;
  readonly winsServers: readonly string[] | null;
  readonly domain: string | null;
  readonly banner: readonly string[] | null;
  readonly splitPolicy: AsaSplitPolicy;
  readonly splitList: string | null;
  readonly addressPools: readonly string[] | null;
  readonly groupLock: string | null;
  readonly accessHours: string | null;
  readonly logins: number;
  readonly mtu: number | null;
  readonly keepalive: AsaSeconds;
  readonly clientDpd: AsaSeconds;
  readonly gatewayDpd: AsaSeconds;
}

export type SecondsAttribute = 'keepalive' | 'clientDpd' | 'gatewayDpd';

export type AsaGroupPolicy = { -readonly [Attribute in keyof ResolvedGroupPolicy]?: ResolvedGroupPolicy[Attribute] };

export interface AsaUserAttributes extends AsaGroupPolicy {
  groupPolicy?: string;
  framed?: { readonly address: IPAddress; readonly mask: string };
}

export const DEFAULT_GROUP_POLICY = 'DfltGrpPolicy';

export const DEFAULT_POLICY_ATTRIBUTES: ResolvedGroupPolicy = Object.freeze({
  filter: null, idleMinutes: 30, sessionMinutes: 'none', protocols: Object.freeze(['ikev1', 'ikev2']), dnsServers: null, winsServers: null, domain: null, banner: null,
  splitPolicy: 'tunnelall', splitList: null, addressPools: null, groupLock: null, accessHours: null, logins: 3, mtu: null, keepalive: 20, clientDpd: 30, gatewayDpd: 30,
});

export type ListAttribute = 'dnsServers' | 'winsServers' | 'addressPools';
export type NameAttribute = 'filter' | 'domain' | 'splitList' | 'groupLock' | 'accessHours';

type Words = (policy: AsaGroupPolicy) => readonly string[];

const valued = (word: string, value: string | readonly string[] | null | undefined): string[] => (value === undefined ? [] : value === null ? [`${word} none`] : [`${word} value ${typeof value === 'string' ? value : value.join(' ')}`]);
const plain = (word: string, value: string | number | undefined): string[] => (value === undefined ? [] : [`${word} ${value}`]);

const RENDERED: readonly Words[] = [
  ({ banner }) => (banner === null ? ['banner none'] : (banner ?? []).map((line) => `banner value ${line}`)),
  ({ winsServers }) => valued('wins-server', winsServers), ({ dnsServers }) => valued('dns-server', dnsServers),
  ({ logins }) => plain('vpn-simultaneous-logins', logins), ({ idleMinutes }) => plain('vpn-idle-timeout', idleMinutes), ({ sessionMinutes }) => plain('vpn-session-timeout', sessionMinutes),
  ({ accessHours }) => valued('vpn-access-hours', accessHours),
  ({ filter }) => valued('vpn-filter', filter), ({ protocols }) => (protocols === undefined ? [] : [`vpn-tunnel-protocol ${protocols.join(' ')} `]),
  ({ groupLock }) => valued('group-lock', groupLock), ({ splitPolicy }) => plain('split-tunnel-policy', splitPolicy), ({ splitList }) => valued('split-tunnel-network-list', splitList),
  ({ domain }) => valued('default-domain', domain), ({ addressPools }) => valued('address-pools', addressPools),
];

const clientLines = ({ mtu, keepalive, clientDpd, gatewayDpd }: AsaGroupPolicy): string[] => {
  const lines = [
    ...plain('anyconnect mtu', mtu ?? undefined), ...plain('anyconnect ssl keepalive', keepalive),
    ...plain('anyconnect dpd-interval client', clientDpd), ...plain('anyconnect dpd-interval gateway', gatewayDpd),
  ];
  return lines.length === 0 ? [] : ['webvpn', ...lines.map((line) => ` ${line}`)];
};

export const policyLines = (policy: AsaGroupPolicy): string[] => [...RENDERED.flatMap((words) => words(policy)), ...clientLines(policy)].map((line) => ` ${line}`);

export const userAttributeLines = (attributes: AsaUserAttributes): string[] => [
  ...(attributes.groupPolicy === undefined ? [] : [` vpn-group-policy ${attributes.groupPolicy}`]), ...policyLines(attributes),
  ...(attributes.framed === undefined ? [] : [` vpn-framed-ip-address ${attributes.framed.address} ${attributes.framed.mask}`]),
];
