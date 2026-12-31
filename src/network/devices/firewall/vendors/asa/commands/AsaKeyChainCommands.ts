import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import type { AsaKeyChainHost } from '@/cli/vendors/asa/asaKeyChainFamily';
import { renderChains } from '@/cli/commands/keychain/keyChainFamily';
import { formatKeyInstant, parseKeyInstant, type KeyChainKey } from '../../../../inspection/config/KeyChainRepository';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { ASA_KEY_CHAIN_ALGORITHM, type AsaKeyLifetime } from '../routing/AsaKeyChains';
import { clearKey } from './AsaOspfCommands';

const LONGEST_NAME = 63;
const LONGEST_KEY = 16;
const ENDLESS_DURATION = '-1';

export class AsaKeyChainCommands implements AsaKeyChainHost {
  private chain?: string;
  private keyId?: number;

  constructor(private readonly fw: AsaFirewall, private readonly enter: (mode: string) => void) {}

  private get repository() { return this.fw.dynamicRouting().keyChains.repository; }

  private key(): KeyChainKey { return this.repository.ensureKey(this.chain!, this.keyId!); }

  keyChain(name: string, present: boolean): string {
    if (!present) return this.repository.removeChain(name) ? '' : ASA_INVALID_INPUT;
    if (name.length > LONGEST_NAME) return ASA_INVALID_INPUT;
    this.repository.ensureChain(name);
    this.chain = name;
    this.enter('config-keychain');
    return '';
  }

  chainKey(id: number, present: boolean): string {
    if (this.chain === undefined) return ASA_INVALID_INPUT;
    if (!present) return this.repository.ensureChain(this.chain).keys.delete(id) ? '' : ASA_INVALID_INPUT;
    this.repository.ensureKey(this.chain, id);
    this.keyId = id;
    this.enter('config-keychain-key');
    return '';
  }

  keyString(words: string | undefined): string {
    this.key().keyString = words === undefined ? undefined : clearKey(words, LONGEST_KEY);
    return '';
  }

  keyAlgorithm(present: boolean): string {
    this.key().cryptoAlgorithm = present ? ASA_KEY_CHAIN_ALGORITHM : undefined;
    return '';
  }

  keyLifetime(which: AsaKeyLifetime, text: string | undefined): string {
    if (text === undefined) { this.key()[which] = undefined; return ''; }
    const words = WordCursor.of(text);
    const local = words.accept('local');
    const instant = (): string => {
      const parts = [words.take(), words.take(), words.take(), words.take()];
      const at = parseKeyInstant(parts.join(' '));
      return at === null ? words.refuse() : formatKeyInstant(at);
    };
    const start = instant();
    const end = words.accept('infinite') ? 'infinite'
      : words.accept('duration') ? words.require((word) => (word === ENDLESS_DURATION ? 'infinite' : /^[1-9]\d{0,9}$/.test(word) ? `duration ${word}` : undefined))
        : instant();
    words.finish();
    this.key()[which] = { start, end, ...(local ? { local } : {}) };
    return '';
  }

  showKeyChains({ name }: AsaArgs): string { return renderChains(this.repository, name); }
}
