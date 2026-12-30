import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { CommandSpec } from '@/cli/CommandTable';
import { IPAddress } from '@/network/core/types';
import type { CryptoMapEntry, DynamicCryptoMapEntry, IPSecProfile } from '@/network/ipsec/IPSecTypes';
import { REVERSE_ROUTE_DISTANCES, REVERSE_ROUTE_TAGS, type ReverseRouteSettings } from '@/network/ipsec/ReverseRoute';

export interface CryptoMapPeerEngine {
  getOrCreateCryptoMapEntry(map: string, seq: number): CryptoMapEntry;
  getOrCreateDynamicMapEntry(map: string, seq: number): DynamicCryptoMapEntry;
  getOrCreateIPSecProfile(name: string): IPSecProfile;
  addCryptoPeer(entry: CryptoMapEntry, address: IPAddress, isDefault: boolean): void;
  addDynamicCryptoPeer(entry: CryptoMapEntry, hostname: string, isDefault: boolean): void;
  removeCryptoPeer(entry: CryptoMapEntry, name?: string): void;
  resolveCryptoPeer(hostname: string): Promise<IPAddress | null>;
  refreshReverseRoutes(): void;
}

export interface CryptoMapPeerHost {
  engine(): CryptoMapPeerEngine;
  selectedCryptoMapEntry(): { map: string; seq: number; dynamic: boolean } | null;
  selectedIpsecProfile(): string | null;
  defer(work: Promise<string>): void;
}

const MAP_ENTRY = Object.freeze(['config-crypto-map']);
const ROUTED = Object.freeze(['config-crypto-map', 'config-ipsec-profile']);

const PEER: ArgumentSpec = {
  name: 'peer', type: 'WORD', description: 'Hostname of the peer',
  alternatives: [{ keyword: 'A.B.C.D', description: 'IP address of the peer' }],
};
const NEXT_HOP: ArgumentSpec = { name: 'nextHop', type: 'IP_ADDR', description: 'Next hop address' };

const REVERSE_ROUTE_OPTIONS = [
  { keyword: 'static', description: 'Create routes based on static ACLs permanently' },
];

export function cryptoMapPeerSpecs(host: () => CryptoMapPeerHost): CommandSpec[] {
  const engine = () => host().engine();
  const staticEntry = (): CryptoMapEntry | null => {
    const selected = host().selectedCryptoMapEntry();
    return selected === null || selected.dynamic ? null : engine().getOrCreateCryptoMapEntry(selected.map, selected.seq);
  };
  const routed = (mode: string): { reverseRoute?: ReverseRouteSettings } | null => {
    if (mode === 'config-ipsec-profile') {
      const name = host().selectedIpsecProfile();
      return name === null ? null : engine().getOrCreateIPSecProfile(name);
    }
    const selected = host().selectedCryptoMapEntry();
    return selected?.dynamic ? engine().getOrCreateDynamicMapEntry(selected.map, selected.seq) : staticEntry();
  };
  const change = (mode: string, settings: Partial<ReverseRouteSettings>): string => {
    const owner = routed(mode);
    if (owner !== null) owner.reverseRoute = { ...owner.reverseRoute, ...settings };
    engine().refreshReverseRoutes();
    return '';
  };
  const settle = (entry: CryptoMapEntry, name: string, isDefault: boolean): string => {
    const literal = IPAddress.tryParse(name);
    const ipsec = engine();
    if (literal !== null) { ipsec.addCryptoPeer(entry, literal, isDefault); return ''; }
    host().defer(ipsec.resolveCryptoPeer(name).then((address) => {
      if (address === null) return `% Unable to resolve host ${name}`;
      ipsec.addCryptoPeer(entry, address, isDefault);
      return '';
    }));
    return '';
  };
  const addPeer = (name: string, dynamic: boolean, isDefault: boolean): string => {
    const entry = staticEntry();
    if (entry === null) return '% Dynamic maps do not have static peers';
    if (!dynamic) return settle(entry, name, isDefault);
    engine().addDynamicCryptoPeer(entry, name, isDefault);
    return '';
  };
  const removePeer = (name?: string): string => {
    const entry = staticEntry();
    if (entry !== null) engine().removeCryptoPeer(entry, name);
    return '';
  };
  const reverseRoute = (settings: Partial<ReverseRouteSettings>) => ({
    modes: MAP_ENTRY, minPrivilege: 15, undoOmitsArguments: true,
    run: (_session: unknown, args: Record<string, string>) => change('config-crypto-map', {
      ...settings, enabled: true, permanent: args.static !== undefined,
      remotePeer: args.nextHop === undefined ? undefined : { nextHop: new IPAddress(args.nextHop), gateway: args.gateway !== undefined },
    }),
    undo: () => change('config-crypto-map', { enabled: false, permanent: false, remotePeer: undefined }),
  });
  const setReverseRoute = (keyword: 'distance' | 'tag' | 'gateway', place: ArgumentSpec, description: string, read: (raw: string) => Partial<ReverseRouteSettings>): CommandSpec => ({
    id: `crypto-map-set-reverse-route-${keyword}`,
    path: ['set', 'reverse-route', keyword, place],
    description, undoDescription: description,
    modes: ROUTED, minPrivilege: 15, undoOmitsArguments: true,
    run: (session, args) => change(session.mode, read(args[place.name])),
    undo: (session) => change(session.mode, { [keyword]: undefined }),
  });
  return [
    {
      id: 'crypto-map-set-peer',
      path: ['set', 'peer', PEER],
      description: 'Allowed Encryption/Decryption peer.', undoDescription: 'Remove a peer',
      modes: MAP_ENTRY, minPrivilege: 15,
      options: [
        { keyword: 'dynamic', description: 'Resolve the peer name right before the tunnel is established' },
        { keyword: 'default', description: 'Designate the default peer' },
      ],
      run: (_session, args) => {
        const dynamic = args.dynamic !== undefined;
        return addPeer(args.peer, dynamic && IPAddress.tryParse(args.peer) === null, args.default !== undefined);
      },
      undo: (_session, args) => removePeer(args.peer),
    },
    {
      id: 'crypto-map-no-set-peer',
      path: ['set', 'peer'],
      description: 'Allowed Encryption/Decryption peer.', undoDescription: 'Remove every peer', existsOnlyNegated: true,
      modes: MAP_ENTRY, minPrivilege: 15,
      run: () => '',
      undo: () => removePeer(),
    },
    {
      id: 'crypto-map-reverse-route',
      path: ['reverse-route'],
      description: 'Reverse Route Injection.', undoDescription: 'Remove Reverse Route Injection',
      options: REVERSE_ROUTE_OPTIONS,
      ...reverseRoute({}),
    },
    {
      id: 'crypto-map-reverse-route-remote-peer',
      path: ['reverse-route', 'remote-peer', NEXT_HOP],
      description: 'Create route in route table for remote tunnel endpoint', undoDescription: 'Remove Reverse Route Injection',
      options: [{ keyword: 'gateway', description: 'Gateway to the remote tunnel endpoint' }, ...REVERSE_ROUTE_OPTIONS],
      ...reverseRoute({}),
    },
    setReverseRoute('distance', { name: 'distance', type: 'INT', range: REVERSE_ROUTE_DISTANCES, description: 'Distance metric for this route' },
      'Distance of the injected routes', (raw) => ({ distance: Number(raw) })),
    setReverseRoute('tag', { name: 'tag', type: 'INT', range: REVERSE_ROUTE_TAGS, description: 'Tag value' },
      'Tag of the injected routes', (raw) => ({ tag: Number(raw) })),
    setReverseRoute('gateway', NEXT_HOP, 'Gateway towards the remote peer', (raw) => ({ gateway: new IPAddress(raw) })),
  ];
}
