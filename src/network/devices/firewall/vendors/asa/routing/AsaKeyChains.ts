import type { OspfKeyRing } from '@/network/ospf/types';
import { KeyChainRepository, lifetimeContains, type KeyChainKey } from '../../../../inspection/config/KeyChainRepository';

export const ASA_KEY_CHAIN_ALGORITHM = 'md5';
const ENDLESS = 'duration -1';

export type AsaKeyLifetime = 'acceptLifetime' | 'sendLifetime';

export interface AsaKeyClock {
  readonly utcMs: () => number;
  readonly localMs: () => number;
}

export class AsaKeyRing implements OspfKeyRing {
  constructor(readonly chain: string, private readonly active: (chain: string, which: AsaKeyLifetime) => readonly KeyChainKey[]) {}

  sendKeys(): ReadonlyMap<number, string> {
    return new Map(this.active(this.chain, 'sendLifetime').map((key) => [key.id, key.keyString!]));
  }

  acceptedKey(id: number): string | undefined {
    return this.active(this.chain, 'acceptLifetime').find((key) => key.id === id)?.keyString;
  }

  toJSON(): string { return this.chain; }
}

export class AsaKeyChains {
  readonly repository = new KeyChainRepository();

  constructor(private readonly clock: AsaKeyClock) {}

  ring(chain: string): AsaKeyRing { return new AsaKeyRing(chain, (name, which) => this.active(name, which)); }

  private active(chain: string, which: AsaKeyLifetime): readonly KeyChainKey[] {
    return [...(this.repository.getChain(chain)?.keys.values() ?? [])].filter((key) => {
      if (key.keyString === undefined || key.cryptoAlgorithm !== ASA_KEY_CHAIN_ALGORITHM) return false;
      const lifetime = key[which];
      return lifetime === undefined || lifetimeContains(lifetime, lifetime.local === true ? this.clock.localMs() : this.clock.utcMs());
    });
  }

  clear(name?: string): void {
    for (const chain of [...this.repository.list()]) if (name === undefined || chain.name === name) this.repository.removeChain(chain.name);
  }

  lines(): string[] {
    const lifetime = (key: KeyChainKey, which: AsaKeyLifetime, words: string): string[] => {
      const held = key[which];
      return held === undefined ? [] : [`  ${words} ${held.local === true ? 'local ' : ''}${held.start} ${held.end === 'infinite' ? ENDLESS : held.end}`];
    };
    return this.repository.list().flatMap((chain) => [
      `key chain ${chain.name}`,
      ...[...chain.keys.values()].sort((left, right) => left.id - right.id).flatMap((key) => [
        ` key ${key.id}`,
        ...(key.keyString === undefined ? [] : [`  key-string ${key.keyString}`]),
        ...lifetime(key, 'acceptLifetime', 'accept-lifetime'), ...lifetime(key, 'sendLifetime', 'send-lifetime'),
        ...(key.cryptoAlgorithm === undefined ? [] : [`  cryptographic-algorithm ${key.cryptoAlgorithm}`]),
      ]),
    ]);
  }
}
