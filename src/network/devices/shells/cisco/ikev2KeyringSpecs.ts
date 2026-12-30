import type { ArgumentType } from '@/cli/ArgumentTypes';
import type { CommandSpec } from '@/cli/CommandTable';
import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import type { Ikev2RemoteMatch } from '@/network/ipsec/Ikev2Identity';
import type { IKEv2Keyring, IKEv2KeyringPeer, Ikev2KeyText } from '@/network/ipsec/Ikev2Keyring';
import type { SealedSecret, SharedSecret } from '@/network/core/secrets/SharedSecret';
import { CISCO_ERRORS } from '../cli-utils';
import { hostIdentity, NAMED_IDENTITIES } from './ikev2IdentitySpecs';

const PEER_MODE = { modes: ['config-ikev2-keyring-peer'], minPrivilege: 15 };
const HEX_KEY = /^(?:[0-9a-f]{2})+$/i;

const place = (name: string, type: ArgumentType, description: string, optional = false) => ({ name, type, description, ...(optional ? { optional } : {}) });

export interface KeyringSelection {
  keyring(): IKEv2Keyring | null;
  peer(): IKEv2KeyringPeer | null;
  enterPeer(name: string): void;
  sealAlert(secret: SharedSecret): string;
}

export function ikev2KeyringSpecs(selection: KeyringSelection): CommandSpec[] {
  return [{
    id: 'ikev2-keyring-peer', path: ['peer', place('name', 'WORD', 'Name of the peer block')], description: 'Configure a Peer and associated keys',
    modes: ['config-ikev2-keyring', 'config-ikev2-keyring-peer'], minPrivilege: 15,
    run: (_session, { name }) => {
      const keyring = selection.keyring();
      if (keyring && !keyring.peers.has(name)) keyring.peers.set(name, { name, address: '', preSharedKey: '' });
      selection.enterPeer(name);
      return '';
    },
    undo: (_session, { name }) => { selection.keyring()?.peers.delete(name); return ''; },
  }];
}

export function ikev2KeyringPeerSpecs(selection: KeyringSelection): CommandSpec[] {
  const set = (id: string, path: CommandSpec['path'], description: string,
    apply: (peer: IKEv2KeyringPeer, args: Record<string, string>) => string | void, clear: (peer: IKEv2KeyringPeer) => void): CommandSpec => ({
    ...PEER_MODE, id: `ikev2-keyring-${id}`, path, description, undoOmitsArguments: true,
    run: (_session, args) => {
      const peer = selection.peer();
      const answer = peer ? apply(peer, args as Record<string, string>) : '';
      return typeof answer === 'string' ? answer : '';
    },
    undo: () => { const peer = selection.peer(); if (peer) clear(peer); return ''; },
  });

  const clearAddress = (peer: IKEv2KeyringPeer): void => { peer.address = ''; delete peer.mask; delete peer.prefixLength; };
  const clearIdentity = (peer: IKEv2KeyringPeer): void => { delete peer.identity; };
  const identity = (id: string, path: CommandSpec['path'], description: string, read: (args: Record<string, string>) => Ikev2RemoteMatch | null): CommandSpec =>
    set(`identity-${id}`, ['identity', ...path], description, (peer, args) => {
      const match = read(args);
      if (match === null) return CISCO_ERRORS.INVALID_INPUT;
      peer.identity = match;
    }, clearIdentity);

  const key = (id: string, side: readonly string[], description: string, store: (peer: IKEv2KeyringPeer, typed: Ikev2KeyText | null) => void): CommandSpec[] => [
    set(`key-${id}`, ['pre-shared-key', ...side, place('key', 'WORD', 'The UNENCRYPTED (cleartext) user password')], description,
      (peer, { key: text }) => store(peer, { text, hex: false }), (peer) => store(peer, null)),
    set(`key-${id}-clear`, ['pre-shared-key', ...side, '0', place('key', 'WORD', 'The UNENCRYPTED (cleartext) user password')], 'Specifies an UNENCRYPTED password will follow',
      (peer, { key: text }) => store(peer, { text, hex: false }), (peer) => store(peer, null)),
    set(`key-${id}-sealed`, ['pre-shared-key', ...side, '6', place('key', 'WORD', 'The ENCRYPTED user password')], 'Specifies an ENCRYPTED password will follow',
      (peer, { key: cipher }) => {
        const text: SealedSecret = { type: 6, cipher };
        store(peer, { text, hex: false });
        return selection.sealAlert(text);
      }, (peer) => store(peer, null)),
    set(`key-${id}-hex`, ['pre-shared-key', ...side, 'hex', place('key', 'WORD', 'Hexadecimal string')], 'Key entered in hex string', (peer, { key: text }) => {
      if (!HEX_KEY.test(text)) return CISCO_ERRORS.INVALID_INPUT;
      store(peer, { text, hex: true });
    }, (peer) => store(peer, null)),
  ];
  const asymmetric = (peer: IKEv2KeyringPeer): void => { delete peer.sharedKey; };

  return [
    set('description', ['description', place('text', 'REST', 'Up to 80 characters describing this peer')], 'Specify a description of this peer',
      (peer, { text }) => { peer.description = text; }, (peer) => { delete peer.description; }),
    set('hostname', ['hostname', place('name', 'WORD', 'Hostname of the peer')], 'Hostname of peer',
      (peer, { name }) => { peer.hostname = name; }, (peer) => { delete peer.hostname; }),
    set('address', ['address', place('address', 'IP_ADDR', 'IPv4 Address'), place('mask', 'SUBNET_MASK', 'Mask of the peer network', true)], 'Specify IPv4/IPv6 address of peer',
      (peer, { address, mask }) => {
        clearAddress(peer);
        peer.address = new IPAddress(address).toString();
        if (mask !== undefined) peer.mask = new SubnetMask(mask);
      }, clearAddress),
    set('prefix', ['address', place('prefix', 'IPV6_PREFIX', 'IPv6 address/prefix')], 'Specify IPv4/IPv6 address of peer', (peer, { prefix }) => {
      const [address, length] = prefix.split('/');
      const parsed = IPv6Address.tryParse(address);
      if (parsed === null) return CISCO_ERRORS.INVALID_INPUT;
      clearAddress(peer);
      peer.address = parsed.toString();
      peer.prefixLength = Number(length ?? 128);
    }, clearAddress),
    identity('address', ['address', place('address', 'IP_ANY', 'IPv4 or IPv6 address')], 'IP address', ({ address }) => hostIdentity(address)),
    ...NAMED_IDENTITIES.map((form) => identity(form.id, form.path, form.description, form.read)),
    ...key('symmetric', [], 'Specify the pre-shared key', (peer, typed) => {
      delete peer.localKey;
      delete peer.remoteKey;
      peer.sharedKey = typed ?? undefined;
    }),
    ...key('local', ['local'], 'Signing key', (peer, typed) => { asymmetric(peer); peer.localKey = typed ?? undefined; }),
    ...key('remote', ['remote'], 'Verifying key', (peer, typed) => { asymmetric(peer); peer.remoteKey = typed ?? undefined; }),
  ];
}

export function ikev2KeyringLegends(): Array<[string[], string, string[]]> {
  const { modes } = PEER_MODE;
  return [
    [['identity'], 'Specify IKE identity to use', modes],
    [['identity', 'fqdn'], 'Fully qualified domain name string', modes],
    [['identity', 'email'], 'Email identity', modes],
    [['pre-shared-key'], 'Specify the pre-shared key', modes],
    [['pre-shared-key', 'local'], 'Signing key', modes],
    [['pre-shared-key', 'remote'], 'Verifying key', modes],
  ];
}
