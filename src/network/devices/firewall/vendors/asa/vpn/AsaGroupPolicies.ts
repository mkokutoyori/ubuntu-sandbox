import type { HtmlContentFilter } from '../webvpn/portal/PortalUrls';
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
  readonly ipv6AddressPools: readonly string[] | null;
  readonly ipv6SplitPolicy: AsaSplitPolicy;
  readonly groupLock: string | null;
  readonly accessHours: string | null;
  readonly logins: number;
  readonly mtu: number | null;
  readonly urlList: string | null;
  readonly webFilter: string | null;
  readonly homepage: string | null;
  readonly denyMessage: string | null;
  readonly contentFilter: readonly HtmlContentFilter[] | null;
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

export const DEFAULT_DENY_MESSAGE = 'Login was successful, but because certain criteria have not been met or due to some specific group policy, you do not have permission to use any of the VPN features. Contact your IT administrator for more information.';

export const DEFAULT_POLICY_ATTRIBUTES: ResolvedGroupPolicy = Object.freeze({
  filter: null, idleMinutes: 30, sessionMinutes: 'none', protocols: Object.freeze(['ikev1', 'ikev2']), dnsServers: null, winsServers: null, domain: null, banner: null,
  splitPolicy: 'tunnelall', splitList: null, addressPools: null, ipv6AddressPools: null, ipv6SplitPolicy: 'tunnelall', groupLock: null, accessHours: null, logins: 3, mtu: null, urlList: null, webFilter: null, homepage: null, denyMessage: DEFAULT_DENY_MESSAGE, contentFilter: null, keepalive: 20, clientDpd: 30, gatewayDpd: 30,
});

export type ListAttribute = 'dnsServers' | 'winsServers' | 'addressPools' | 'ipv6AddressPools';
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
  ({ groupLock }) => valued('group-lock', groupLock), ({ splitPolicy }) => plain('split-tunnel-policy', splitPolicy), ({ ipv6SplitPolicy }) => plain('ipv6-split-tunnel-policy', ipv6SplitPolicy), ({ splitList }) => valued('split-tunnel-network-list', splitList),
  ({ domain }) => valued('default-domain', domain), ({ addressPools }) => valued('address-pools', addressPools), ({ ipv6AddressPools }) => valued('ipv6-address-pools', ipv6AddressPools),
];

const clientLines = ({ urlList, webFilter, homepage, denyMessage, contentFilter, mtu, keepalive, clientDpd, gatewayDpd }: AsaGroupPolicy): string[] => {
  const lines = [
    ...valued('url-list', urlList), ...valued('filter', webFilter), ...valued('homepage', homepage), ...valued('deny-message', denyMessage),
    ...(contentFilter === undefined ? [] : [`html-content-filter ${contentFilter === null ? 'none' : contentFilter.join(' ')}`]),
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
