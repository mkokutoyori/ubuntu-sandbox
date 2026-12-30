import type { CommandSpec } from '../../CommandTable';
import { DEFAULT_SA_LIFETIME_KILOBYTES, DEFAULT_SA_LIFETIME_SECONDS, formatSaLifetime } from '@/network/ipsec/SaLifetime';

export interface CryptoMapShowScope {
  readonly tag?: string;
  readonly interfaceName?: string;
}

export interface IpsecShowHost {
  ipsecShow(method: string, ...args: Array<string | undefined>): string;
  cryptoMapShow(scope: CryptoMapShowScope): string;
  cryptoInterfaceName(typed: string): string;
}

const IPSEC_NOT_CONFIGURED = 'IPSec not configured.';

function ipsecText(device: unknown, method: string, ...args: Array<string | undefined>): string {
  const host = device as IpsecShowHost | null;
  return typeof host?.ipsecShow === 'function' ? host.ipsecShow(method, ...args) : IPSEC_NOT_CONFIGURED;
}

function cryptoMapText(device: unknown, scope: CryptoMapShowScope): string {
  const host = device as IpsecShowHost | null;
  return typeof host?.cryptoMapShow === 'function' ? host.cryptoMapShow(scope) : IPSEC_NOT_CONFIGURED;
}

function interfaceOf(device: unknown, typed: string): string {
  return (device as IpsecShowHost).cryptoInterfaceName(typed);
}

const DETAIL_VIEW = {
  name: 'view', type: 'ENUM' as const, optional: true,
  values: [{ keyword: 'detail', description: 'Detailed counters' }],
};

function ipsecSaMethod(view: string | undefined): string {
  return view === 'detail' ? 'showCryptoIPSecSADetail' : 'showCryptoIPSecSA';
}

export const SHOW_CRYPTO_FAMILY: readonly CommandSpec[] = Object.freeze([
  {
    id: 'show-crypto-isakmp-sa',
    path: ['show', 'crypto', 'isakmp', 'sa'],
    description: 'Display IKEv1 ISAKMP SAs',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoISAKMPSA'),
  },
  {
    id: 'show-crypto-isakmp-sa-detail',
    path: ['show', 'crypto', 'isakmp', 'sa', 'detail'],
    description: 'Display detailed IKEv1 ISAKMP SAs',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoISAKMPSADetail'),
  },
  {
    id: 'show-crypto-isakmp-policy',
    path: ['show', 'crypto', 'isakmp', 'policy'],
    description: 'Display IKEv1 ISAKMP policies',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoISAKMPPolicy'),
  },
  {
    id: 'show-crypto-isakmp-default-policy',
    path: ['show', 'crypto', 'isakmp', 'default', 'policy'],
    description: 'Display the default IKE policies in use',
    modes: ['privileged'],
    minPrivilege: 15,
    run: (session) => ipsecText(session.device, 'showCryptoISAKMPDefaultPolicy'),
  },
  {
    id: 'show-crypto-isakmp-peers',
    path: ['show', 'crypto', 'isakmp', 'peers', { name: 'address', type: 'IP_ADDR', optional: true, description: 'Peer address' }],
    description: 'Display the ISAKMP peers',
    modes: ['privileged'],
    minPrivilege: 15,
    run: (session, args) => args.address === undefined
      ? ipsecText(session.device, 'showCryptoISAKMPPeers')
      : ipsecText(session.device, 'showCryptoISAKMPPeers', args.address),
  },
  {
    id: 'show-crypto-ipsec-transform-set-default',
    path: ['show', 'crypto', 'ipsec', 'transform-set', 'default'],
    description: 'Display the default IPsec transform sets in use',
    modes: ['privileged'],
    minPrivilege: 15,
    run: (session) => ipsecText(session.device, 'showCryptoIPSecTransformSetDefault'),
  },
  {
    id: 'show-crypto-isakmp',
    path: ['show', 'crypto', 'isakmp'],
    description: 'Display IKE global config',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoISAKMP'),
  },
  {
    id: 'show-crypto-ipsec-sa',
    path: ['show', 'crypto', 'ipsec', 'sa'],
    description: 'Display IPSec SAs',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIPSecSA'),
  },
  {
    id: 'show-crypto-ipsec-sa-detail',
    path: ['show', 'crypto', 'ipsec', 'sa', 'detail'],
    description: 'Display detailed IPSec SAs',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIPSecSADetail'),
  },
  {
    id: 'show-crypto-ipsec-sa-peer',
    path: ['show', 'crypto', 'ipsec', 'sa', 'peer', { name: 'peer', type: 'IP_ADDR', description: 'Peer address' }, DETAIL_VIEW],
    description: 'IPsec SAs established with this peer',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session, args) => ipsecText(session.device, ipsecSaMethod(args.view), args.peer),
  },
  {
    id: 'show-crypto-ipsec-sa-interface',
    path: ['show', 'crypto', 'ipsec', 'sa', 'interface', { name: 'iface', type: 'INTERFACE', description: 'Interface name' }, DETAIL_VIEW],
    description: 'IPsec SAs created for this interface',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session, args) => ipsecText(
      session.device, ipsecSaMethod(args.view), undefined, interfaceOf(session.device, args.iface)),
  },
  {
    id: 'show-crypto-engine-connections-active',
    path: ['show', 'crypto', 'engine', 'connections', 'active'],
    description: 'Active crypto engine connections',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoEngineConnections'),
  },
  {
    id: 'show-crypto-ipsec-transform-set',
    path: ['show', 'crypto', 'ipsec', 'transform-set'],
    description: 'Display IPSec transform sets',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIPSecTransformSet'),
  },
  {
    id: 'show-crypto-ipsec-profile',
    path: ['show', 'crypto', 'ipsec', 'profile'],
    description: 'Display IPSec profiles',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIPSecProfile'),
  },
  {
    id: 'show-crypto-map',
    path: ['show', 'crypto', 'map'],
    description: 'Display crypto maps',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => cryptoMapText(session.device, {}),
  },
  {
    id: 'show-crypto-map-tag',
    path: ['show', 'crypto', 'map', 'tag', { name: 'tag', type: 'WORD', description: 'Crypto map tag' }],
    description: 'Crypto map set with this tag',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session, args) => cryptoMapText(session.device, { tag: args.tag }),
  },
  {
    id: 'show-crypto-map-interface',
    path: ['show', 'crypto', 'map', 'interface', { name: 'iface', type: 'INTERFACE', description: 'Interface name' }],
    description: 'Crypto map set applied to this interface',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session, args) => cryptoMapText(session.device, { interfaceName: interfaceOf(session.device, args.iface) }),
  },
  {
    id: 'show-crypto-dynamic-map',
    path: ['show', 'crypto', 'dynamic-map'],
    description: 'Display dynamic crypto maps',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoDynamicMap'),
  },
  {
    id: 'show-crypto-route',
    path: ['show', 'crypto', 'route'],
    description: 'Show crypto VPN routes',
    modes: ['privileged'],
    minPrivilege: 15,
    run: (session) => ipsecText(session.device, 'showCryptoRoute'),
  },
  {
    id: 'show-crypto-ikev2-sa',
    path: ['show', 'crypto', 'ikev2', 'sa'],
    description: 'Display IKEv2 SAs',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2SA'),
  },
  {
    id: 'show-crypto-ikev2-sa-detailed',
    path: ['show', 'crypto', 'ikev2', 'sa', 'detailed'],
    description: 'Display detailed IKEv2 SAs',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2SADetail'),
  },
  {
    id: 'show-crypto-ikev2-session',
    path: ['show', 'crypto', 'ikev2', 'session'],
    description: 'Display active IKEv2 sessions',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2Session'),
  },
  {
    id: 'show-crypto-ikev2-session-detailed',
    path: ['show', 'crypto', 'ikev2', 'session', 'detailed'],
    description: 'Display active IKEv2 sessions with their child SAs',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2SessionDetail'),
  },
  {
    id: 'show-crypto-session',
    path: ['show', 'crypto', 'session', {
      name: 'view', type: 'ENUM', optional: true,
      values: [
        { keyword: 'brief', description: 'One line per session' },
        { keyword: 'detail', description: 'Detailed session information' },
      ],
    }],
    description: 'Display crypto session status',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session, args) => ipsecText(session.device, 'showCryptoSession', args.view ?? 'plain'),
  },
  {
    id: 'show-crypto-ipsec-sa-lifetime',
    path: ['show', 'crypto', 'ipsec', 'security-association', 'lifetime'],
    description: 'Display the security association lifetime',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => {
      const text = ipsecText(session.device, 'showCryptoIPSecSALifetime');
      return text === IPSEC_NOT_CONFIGURED ? formatSaLifetime(DEFAULT_SA_LIFETIME_KILOBYTES, DEFAULT_SA_LIFETIME_SECONDS) : text;
    },
  },
  {
    id: 'show-crypto-ipsec-security-policy',
    path: ['show', 'crypto', 'ipsec', 'security-policy'],
    description: 'Display IPSec security policies (SPD)',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showSecurityPolicy'),
  },
  {
    id: 'show-crypto-ikev2-proposal',
    path: ['show', 'crypto', 'ikev2', 'proposal'],
    description: 'Display IKEv2 proposals',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2Proposal'),
  },
  {
    id: 'show-crypto-ikev2-policy',
    path: ['show', 'crypto', 'ikev2', 'policy'],
    description: 'Display IKEv2 policies',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2Policy'),
  },
  {
    id: 'show-crypto-ikev2-profile',
    path: ['show', 'crypto', 'ikev2', 'profile'],
    description: 'Display IKEv2 profiles',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2Profile'),
  },
  {
    id: 'show-crypto-ikev2-keyring',
    path: ['show', 'crypto', 'ikev2', 'keyring'],
    description: 'Display IKEv2 keyrings',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoIKEv2Keyring'),
  },
  {
    id: 'show-crypto-isakmp-key',
    path: ['show', 'crypto', 'isakmp', 'key'],
    description: 'Display ISAKMP pre-shared keys',
    modes: ['user', 'privileged'],
    minPrivilege: 1,
    run: (session) => ipsecText(session.device, 'showCryptoISAKMPKey'),
  },
]);
