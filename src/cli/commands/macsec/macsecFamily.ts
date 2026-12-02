import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';

export const MKA_POLICY_MODE = 'config-mka-policy';
export const MACSEC_KEY_CHAIN_MODE = 'config-keychain-macsec';
export const MACSEC_KEY_MODE = 'config-keychain-macsec-key';

export interface MacsecHost {
  enterKeyChain(name: string): string;
  removeKeyChain(name: string): string;
  enterKey(id: string): string;
  removeKey(id: string): string;
  setKeyAlgorithm(algorithm: 'aes-128-cmac' | 'aes-256-cmac'): string;
  setKeyString(hex: string): string;
  enterPolicy(name: string): string;
  removePolicy(name: string): string;
  setCipherSuite(suite: 'gcm-aes-128' | 'gcm-aes-256' | null): string;
  setKeyServerPriority(priority: number | null): string;
  setSakRekey(seconds: number | null): string;
  setInterfaceMacsec(enabled: boolean): string;
  setInterfaceAccessControl(mode: 'must-secure' | 'should-secure' | null): string;
  setInterfaceReplayWindow(window: number | null): string;
  setInterfaceMkaPolicy(name: string | null): string;
  setInterfaceKeyChain(name: string | null): string;
  showSessions(): string;
  showSummary(): string;
  showPolicy(name: string | undefined): string;
  showMacsecSummary(): string;
  showStatistics(interfaceName: string): string;
}

const NAME = (what: string): ArgumentSpec => ({ name: 'name', type: 'WORD', description: what });

export function macsecFamily(host: () => MacsecHost): CommandSpec[] {
  const config = { modes: ['config'], minPrivilege: 15 };
  const chain = { modes: [MACSEC_KEY_CHAIN_MODE], minPrivilege: 15 };
  const key = { modes: [MACSEC_KEY_MODE], minPrivilege: 15 };
  const policy = { modes: [MKA_POLICY_MODE], minPrivilege: 15 };
  const iface = { modes: ['config-if'], minPrivilege: 15 };
  const show = { modes: ['user', 'privileged'], minPrivilege: 1 };
  const hex: ArgumentSpec = { name: 'hex', type: 'WORD', literal: 'HEX', description: 'Hexadecimal string' };

  return [
    {
      ...config, id: 'key-chain-macsec', path: ['key', 'chain', NAME('Name of the key chain'), 'macsec'],
      description: 'Define a MACsec key chain', undoDescription: 'Remove a MACsec key chain',
      run: (_s, args) => host().enterKeyChain(args.name),
      undo: (_s, args) => host().removeKeyChain(args.name),
    },
    {
      ...chain, id: 'macsec-key', path: ['key', { ...hex, name: 'id', description: 'Key identifier (the CKN), 2 to 64 hexadecimal digits' }],
      description: 'Define a key in this key chain', undoDescription: 'Remove a key from this key chain',
      run: (_s, args) => host().enterKey(args.id),
      undo: (_s, args) => host().removeKey(args.id),
    },
    {
      ...key, id: 'macsec-key-algorithm', path: ['cryptographic-algorithm', {
        name: 'algorithm', type: 'ENUM', description: 'Algorithm the key is used with',
        values: [
          { keyword: 'aes-128-cmac', description: 'AES-128 CMAC (128-bit CAK)' },
          { keyword: 'aes-256-cmac', description: 'AES-256 CMAC (256-bit CAK)' },
        ],
      }],
      description: 'Set cryptographic algorithm',
      run: (_s, args) => host().setKeyAlgorithm(args.algorithm as 'aes-128-cmac' | 'aes-256-cmac'),
    },
    {
      ...key, id: 'macsec-key-string', path: ['key-string', { ...hex, description: 'The CAK, 32 or 64 hexadecimal digits' }],
      description: 'Set the key string (the CAK)', run: (_s, args) => host().setKeyString(args.hex),
    },
    {
      ...key, id: 'macsec-key-string-cleartext', path: ['key-string', '0', { ...hex, description: 'The CAK, 32 or 64 hexadecimal digits' }],
      description: 'Set the key string (the CAK), unencrypted', run: (_s, args) => host().setKeyString(args.hex),
    },
    {
      ...config, id: 'mka-policy', path: ['mka', 'policy', NAME('Name of the MKA policy')],
      description: 'Configure an MKA policy', undoDescription: 'Remove an MKA policy',
      run: (_s, args) => host().enterPolicy(args.name),
      undo: (_s, args) => host().removePolicy(args.name),
    },
    {
      ...policy, id: 'mka-policy-cipher-suite', path: ['macsec-cipher-suite', {
        name: 'suite', type: 'ENUM', description: 'Cipher suite used to derive the SAK',
        values: [
          { keyword: 'gcm-aes-128', description: '128-bit GCM-AES' },
          { keyword: 'gcm-aes-256', description: '256-bit GCM-AES' },
        ],
      }],
      description: 'Configure the cipher suite for deriving the SAK', undoDescription: 'Restore the default cipher suite',
      undoOmitsArguments: true,
      run: (_s, args) => host().setCipherSuite(args.suite as 'gcm-aes-128' | 'gcm-aes-256'),
      undo: () => host().setCipherSuite(null),
    },
    {
      ...policy, id: 'mka-policy-key-server', path: ['key-server', 'priority', {
        name: 'value', type: 'INT', range: [0, 255], description: 'Key server priority',
      }],
      description: 'Configure the MKA key server priority', undoDescription: 'Remove the key server priority',
      undoOmitsArguments: true,
      run: (_s, args) => host().setKeyServerPriority(Number(args.value)),
      undo: () => host().setKeyServerPriority(null),
    },
    {
      ...policy, id: 'mka-policy-sak-rekey', path: ['sak-rekey', 'interval', {
        name: 'seconds', type: 'INT', range: [30, 65535], description: 'SAK rekey interval in seconds',
      }],
      description: 'Configure the SAK rekey interval', undoDescription: 'Stop the SAK rekey timer',
      undoOmitsArguments: true,
      run: (_s, args) => host().setSakRekey(Number(args.seconds)),
      undo: () => host().setSakRekey(null),
    },
    {
      ...iface, id: 'interface-macsec', path: ['macsec'],
      description: 'Enable MACsec on the interface', undoDescription: 'Disable MACsec on the interface',
      run: () => host().setInterfaceMacsec(true),
      undo: () => host().setInterfaceMacsec(false),
    },
    {
      ...iface, id: 'interface-macsec-access-control', path: ['macsec', 'access-control', {
        name: 'mode', type: 'ENUM', description: 'Behaviour for unprotected packets',
        values: [
          { keyword: 'must-secure', description: 'Drop unprotected packets (default)' },
          { keyword: 'should-secure', description: 'Allow unprotected packets' },
        ],
      }],
      description: 'Control the behaviour of unprotected packets', undoDescription: 'Restore must-secure',
      undoOmitsArguments: true,
      run: (_s, args) => host().setInterfaceAccessControl(args.mode as 'must-secure' | 'should-secure'),
      undo: () => host().setInterfaceAccessControl(null),
    },
    {
      ...iface, id: 'interface-macsec-replay-window', path: ['macsec', 'replay-protection', 'window-size', {
        name: 'size', type: 'INT', range: [0, 4294967295], description: 'Replay protection window size',
      }],
      description: 'Configure the MACsec replay protection window', undoDescription: 'Restore strict replay protection',
      undoOmitsArguments: true,
      run: (_s, args) => host().setInterfaceReplayWindow(Number(args.size)),
      undo: () => host().setInterfaceReplayWindow(null),
    },
    {
      ...iface, id: 'interface-mka-policy', path: ['mka', 'policy', NAME('Name of the MKA policy')],
      description: 'Apply an MKA policy to the interface', undoDescription: 'Remove the MKA policy from the interface',
      undoOmitsArguments: true,
      run: (_s, args) => host().setInterfaceMkaPolicy(args.name),
      undo: () => host().setInterfaceMkaPolicy(null),
    },
    {
      ...iface, id: 'interface-mka-psk', path: ['mka', 'pre-shared-key', 'key-chain', NAME('Name of the key chain')],
      description: 'Use a pre-shared key chain for MKA', undoDescription: 'Remove the pre-shared key chain',
      undoOmitsArguments: true,
      run: (_s, args) => host().setInterfaceKeyChain(args.name),
      undo: () => host().setInterfaceKeyChain(null),
    },
    { ...show, id: 'show-mka-sessions', path: ['show', 'mka', 'sessions'], description: 'MKA sessions', run: () => host().showSessions() },
    { ...show, id: 'show-mka-summary', path: ['show', 'mka', 'summary'], description: 'MKA summary', run: () => host().showSummary() },
    {
      ...show, id: 'show-mka-policy', path: ['show', 'mka', 'policy', { ...NAME('Name of the MKA policy'), optional: true }],
      description: 'MKA policies', run: (_s, args) => host().showPolicy(args.name),
    },
    { ...show, id: 'show-macsec-summary', path: ['show', 'macsec', 'summary'], description: 'MACsec summary', run: () => host().showMacsecSummary() },
    {
      ...show, id: 'show-macsec-statistics', path: ['show', 'macsec', 'statistics', 'interface', NAME('Interface name')],
      description: 'MACsec statistics of an interface', run: (_s, args) => host().showStatistics(args.name),
    },
  ];
}
