import type { AsaKeyLifetime } from '../../../network/devices/firewall/vendors/asa/routing/AsaKeyChains';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaKeyChainHost {
  keyChain(name: string, present: boolean): string;
  chainKey(id: number, present: boolean): string;
  keyString(words: string | undefined): string;
  keyAlgorithm(present: boolean): string;
  keyLifetime(which: AsaKeyLifetime, text: string | undefined): string;
  showKeyChains(args: AsaArgs): string;
}

const KEY_MODE = ['config-keychain-key'] as const;
const ANY_CHAIN_MODE = ['config-keychain', ...KEY_MODE] as const;
const LIFETIME = 'Start time and date, then infinite, duration or an end time';

export function asaKeyChainFamily(host: () => AsaKeyChainHost): CommandSpec[] {
  const lifetime = (keyword: string, which: AsaKeyLifetime, description: string): CommandSpec =>
    asaSpec(`key-chain-${keyword}`, [keyword, rest('text', LIFETIME, [{ keyword: 'local', description: 'Specify time in local timezone' }])], description, KEY_MODE,
      ({ text }) => host().keyLifetime(which, text), () => host().keyLifetime(which, undefined));
  return [
    { ...asaSpec('key-chain', ['key', 'chain', word('name', 'Key-chain name')], 'Key-chain management', ['config'],
      ({ name }) => host().keyChain(name!, true), ({ name }) => host().keyChain(name!, false)), undoOmitsArguments: false } as CommandSpec,
    { ...asaSpec('key-chain-key', ['key', number('id', 'Key identifier', [1, 255])], 'Configure a key', ANY_CHAIN_MODE,
      ({ id }) => host().chainKey(Number(id), true), ({ id }) => host().chainKey(Number(id), false)), undoOmitsArguments: false } as CommandSpec,
    asaSpec('key-chain-key-string', ['key-string', rest('key', 'The key', [{ keyword: '0', description: 'Specifies an UNENCRYPTED password will follow' }])], 'Set key string', KEY_MODE,
      ({ key }) => host().keyString(key), () => host().keyString(undefined)),
    asaSpec('key-chain-algorithm', ['cryptographic-algorithm', choice([['md5', 'MD5 authentication algorithm']])], 'Set cryptographic authentication algorithm', KEY_MODE,
      () => host().keyAlgorithm(true), () => host().keyAlgorithm(false)),
    lifetime('accept-lifetime', 'acceptLifetime', 'Set accept lifetime of key'), lifetime('send-lifetime', 'sendLifetime', 'Set send lifetime of key'),
    asaSpec('show-key-chain', ['show', 'key', 'chain', word('name', 'Key-chain name', true)], 'Display key-chain information', ASA_ENABLED_MODES, (args) => host().showKeyChains(args)),
  ];
}
