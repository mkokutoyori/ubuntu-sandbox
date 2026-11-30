import { hexToBytes } from '@/crypto/encoding';
import { DEFAULT_MKA_POLICY, type MacsecAccessControl, type MkaPolicy, type MkaPortConfig } from './MkaAgent';
import type { MacsecCipherSuite } from './MacsecSecY';

export type MacsecKeyAlgorithm = 'aes-128-cmac' | 'aes-256-cmac';

export interface MacsecKey {
  readonly id: string;
  algorithm?: MacsecKeyAlgorithm;
  keyString?: string;
}

export interface MacsecKeyChain {
  readonly name: string;
  readonly keys: Map<string, MacsecKey>;
}

export interface MacsecPortSettings {
  enabled: boolean;
  accessControl: MacsecAccessControl;
  policy: string | null;
  pskChain: string | null;
  replayWindow: number;
}

export interface MkaPolicyDraft {
  name: string;
  cipherSuite: MacsecCipherSuite;
  keyServerPriority: number;
  sakRekeySeconds: number | null;
}

const HEX = /^([0-9a-f]{2})+$/i;

export function isHexBytes(text: string, maxBytes: number): boolean {
  return HEX.test(text) && text.length / 2 <= maxBytes;
}

export class MacsecConfigStore {
  readonly keyChains = new Map<string, MacsecKeyChain>();
  readonly policies = new Map<string, MkaPolicyDraft>();
  readonly ports = new Map<string, MacsecPortSettings>();

  ensureKeyChain(name: string): MacsecKeyChain {
    let chain = this.keyChains.get(name);
    if (!chain) { chain = { name, keys: new Map() }; this.keyChains.set(name, chain); }
    return chain;
  }

  ensureKey(chain: string, id: string): MacsecKey {
    const keys = this.ensureKeyChain(chain).keys;
    let key = keys.get(id.toLowerCase());
    if (!key) { key = { id: id.toLowerCase() }; keys.set(key.id, key); }
    return key;
  }

  ensurePolicy(name: string): MkaPolicyDraft {
    let policy = this.policies.get(name);
    if (!policy) {
      policy = { name, cipherSuite: 'gcm-aes-128', keyServerPriority: 0, sakRekeySeconds: null };
      this.policies.set(name, policy);
    }
    return policy;
  }

  portSettings(port: string): MacsecPortSettings {
    let settings = this.ports.get(port);
    if (!settings) {
      settings = { enabled: false, accessControl: 'must-secure', policy: null, pskChain: null, replayWindow: 0 };
      this.ports.set(port, settings);
    }
    return settings;
  }

  policyOf(port: string): MkaPolicy {
    const named = this.ports.get(port)?.policy;
    const draft = named === null || named === undefined ? undefined : this.policies.get(named);
    if (!draft) return { ...DEFAULT_MKA_POLICY, replayWindow: this.ports.get(port)?.replayWindow ?? 0 };
    return {
      name: draft.name, cipherSuite: draft.cipherSuite, keyServerPriority: draft.keyServerPriority,
      replayWindow: this.ports.get(port)?.replayWindow ?? 0, sakRekeySeconds: draft.sakRekeySeconds, confidentiality: true,
    };
  }

  effective(port: string): MkaPortConfig | null {
    const settings = this.ports.get(port);
    if (!settings?.enabled || settings.pskChain === null) return null;
    const chain = this.keyChains.get(settings.pskChain);
    for (const key of chain?.keys.values() ?? []) {
      if (!key.keyString || !key.algorithm) continue;
      const cak = hexToBytes(key.keyString);
      const expected = key.algorithm === 'aes-256-cmac' ? 32 : 16;
      if (cak.length !== expected) continue;
      const policy = this.policyOf(port);
      return { policy, cak, ckn: hexToBytes(key.id), accessControl: settings.accessControl };
    }
    return null;
  }

  runningConfigLines(): string[] {
    const lines: string[] = [];
    for (const chain of this.keyChains.values()) {
      lines.push(`key chain ${chain.name} macsec`);
      for (const key of chain.keys.values()) {
        lines.push(` key ${key.id}`);
        if (key.algorithm) lines.push(`  cryptographic-algorithm ${key.algorithm}`);
        if (key.keyString) lines.push(`  key-string ${key.keyString}`);
      }
    }
    for (const policy of this.policies.values()) {
      lines.push(`mka policy ${policy.name}`);
      if (policy.cipherSuite !== 'gcm-aes-128') lines.push(` macsec-cipher-suite ${policy.cipherSuite}`);
      if (policy.keyServerPriority !== 0) lines.push(` key-server priority ${policy.keyServerPriority}`);
      if (policy.sakRekeySeconds !== null) lines.push(` sak-rekey interval ${policy.sakRekeySeconds}`);
    }
    return lines;
  }

  interfaceConfigLines(port: string): string[] {
    const settings = this.ports.get(port);
    if (!settings) return [];
    const lines: string[] = [];
    if (settings.enabled) lines.push(' macsec');
    if (settings.replayWindow !== 0) lines.push(` macsec replay-protection window-size ${settings.replayWindow}`);
    if (settings.accessControl !== 'must-secure') lines.push(` macsec access-control ${settings.accessControl}`);
    if (settings.policy !== null) lines.push(` mka policy ${settings.policy}`);
    if (settings.pskChain !== null) lines.push(` mka pre-shared-key key-chain ${settings.pskChain}`);
    return lines;
  }
}
