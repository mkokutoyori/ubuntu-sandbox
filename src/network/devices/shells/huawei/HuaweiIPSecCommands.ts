/**
 * HuaweiIPSecCommands — IPsec/IKE commands for Huawei VRP CLI
 *
 * Implements:
 *   System view:
 *     ike proposal N            → ike-proposal sub-view
 *     ike peer NAME             → ike-peer sub-view
 *     ipsec proposal NAME       → ipsec-proposal sub-view
 *     ipsec policy NAME SEQ isakmp|manual → ipsec-policy sub-view
 *     display ike/ipsec         → show commands
 *   Interface view:
 *     ipsec policy NAME         → apply policy to interface
 */

import type { CommandTrie } from '../CommandTrie';
import type { Router } from '../../Router';
import type { IPSecEngine } from '@/network/ipsec/IPSecEngine';
import type { DPDConfig, ISAKMPPolicy } from '@/network/ipsec/IPSecTypes';
import { dhGroupNumber } from '@/network/ipsec/views/IkeAlgorithms';
import type { IkeSaView } from '@/network/ipsec/views/IpsecReadModel';
import {
  VRP_PROGRAMMED_PREFIX, programVrpIkePeers, vrpIkePeers, vrpKeyring, vrpKeyringPeer, type VrpIdentityType, type VrpKeyringPeer,
} from '@/network/ipsec/views/VrpIkePeer';
import {
  renderVrpIkeErrors, renderVrpIkePeers, renderVrpIkePeersBrief, renderVrpIkeProposals, renderVrpIkeSas,
  renderVrpIkeSasVerbose, renderVrpIpsecInterfaces, renderVrpIpsecPolicies, renderVrpIpsecPoliciesBrief,
  renderVrpIpsecProposals, renderVrpIpsecSas, renderVrpIpsecSasBrief, renderVrpIpsecStatistics, type VrpClock,
  VRP_DPD_DEFAULTS,
} from '@/network/ipsec/views/VrpIpsecViews';
import { huaweiDecipher, looksLikeReversibleCipher } from '@/crypto/passwords/huawei';
import { IPAddress } from '@/network/core/types';
import { addressMatch } from '@/network/ipsec/Ikev2Identity';
import { huaweiDisplayInterfaceName } from '../cli-utils';

// ─── Context interface for Huawei IPSec sub-modes ────────────────────

export interface HuaweiIPSecContext {
  r(): Router;
  setMode(mode: string): void;
  getSelectedInterface(): string | null;

  // IPSec sub-mode selections
  setSelectedIKEProposal(n: number | null): void;
  getSelectedIKEProposal(): number | null;
  setSelectedIKEPeer(name: string | null): void;
  getSelectedIKEPeer(): string | null;
  setSelectedIPSecProposal(name: string | null): void;
  getSelectedIPSecProposal(): string | null;
  setSelectedIPSecPolicy(name: string | null): void;
  getSelectedIPSecPolicy(): string | null;
  setSelectedIPSecPolicySeq(seq: number | null): void;
  getSelectedIPSecPolicySeq(): number | null;
}

// ─── Helper ──────────────────────────────────────────────────────────

function eng(ctx: HuaweiIPSecContext) {
  return (ctx.r() as any)._getOrCreateIPSecEngine();
}

function engOrNull(router: Router) {
  return (router as any)._getIPSecEngineInternal?.() ?? null;
}

function programsPeers(trie: CommandTrie, ctx: HuaweiIPSecContext): Pick<CommandTrie, 'registerGreedy' | 'register'> {
  const reprogram = (output: string): string => {
    const router = ctx.r();
    const engine = engOrNull(router) as IPSecEngine | null;
    if (engine) programVrpIkePeers(engine, router._getHostnameInternal());
    return output;
  };
  return {
    registerGreedy: ((path, description, action, ...rest) =>
      trie.registerGreedy(path, description, (args, rawLine) => reprogram(action(args, rawLine)), ...rest)) as CommandTrie['registerGreedy'],
    register: ((path, description, action, ...rest) =>
      trie.register(path, description, (args, rawLine) => reprogram(action(args, rawLine)), ...rest)) as CommandTrie['register'],
  };
}

function selectedPeer(ctx: HuaweiIPSecContext): VrpKeyringPeer | undefined {
  const name = ctx.getSelectedIKEPeer();
  return name === null ? undefined : vrpKeyringPeer(eng(ctx), name);
}

const WRONG_PARAMETER = "Error: Wrong parameter found at '^' position.";

const VRP_PRF_WORDS: ReadonlyMap<string, string> = new Map([
  ['hmac-md5', 'md5'], ['hmac-sha1', 'sha1'], ['hmac-sha2-256', 'sha256'], ['hmac-sha2-384', 'sha384'], ['hmac-sha2-512', 'sha512'],
]);

function boundedNumber(args: readonly string[], lowest: number, highest: number): number | string {
  if (args.length < 1) return "Error: Incomplete command found at '^' position.";
  const value = /^\d+$/.test(args[0]) ? Number(args[0]) : NaN;
  return args.length === 1 && value >= lowest && value <= highest ? value : WRONG_PARAMETER;
}

function setPeerVersion(peer: VrpKeyringPeer, version: string | undefined, enabled: boolean): string {
  if (version !== '1' && version !== '2') return WRONG_PARAMETER;
  const named = version === '1' ? 1 : 2;
  const other = named === 1 ? 2 : 1;
  if (enabled) {
    if (peer.onlyVersion === other) peer.onlyVersion = undefined;
    return '';
  }
  if (peer.onlyVersion === named) return 'Error: At least one IKE version must be enabled.';
  peer.onlyVersion = other;
  return '';
}

// ─── System view: IKE / IPSec config commands ────────────────────────

export function registerHuaweiIPSecSystemCommands(
  systemTrie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  const trie = programsPeers(systemTrie, ctx);

  trie.registerGreedy('ike local-name', 'Local host name used in IKE negotiation', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    vrpKeyring(eng(ctx)).localName = args[0];
    return '';
  });
  trie.register('undo ike local-name', 'Restore the default IKE local name', () => {
    vrpKeyring(eng(ctx)).localName = undefined;
    return '';
  });

  // ── ike proposal N ─────────────────────────────────────────────
  trie.registerGreedy('ike proposal', 'Create or enter IKE proposal view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const n = parseInt(args[0], 10);
    if (isNaN(n) || n < 1 || n > 100) return 'Error: Invalid proposal number (1-100).';
    eng(ctx).getOrCreateISAKMPPolicy(n);
    ctx.setSelectedIKEProposal(n);
    ctx.setMode('ike-proposal');
    return '';
  });

  // ── undo ike proposal N ────────────────────────────────────────
  trie.registerGreedy('undo ike proposal', 'Remove IKE proposal', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const n = parseInt(args[0], 10);
    if (!isNaN(n)) eng(ctx).removeISAKMPPolicy(n);
    return '';
  });

  // ── ike peer NAME ──────────────────────────────────────────────
  trie.registerGreedy('ike peer', 'Create or enter IKE peer view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = args[0];
    // Store peer config in IKEv2 keyring with the peer name
    const kr = eng(ctx).getOrCreateIKEv2Keyring('default');
    if (!kr.peers.has(name)) {
      kr.peers.set(name, { name, address: '0.0.0.0', preSharedKey: '' });
    }
    const legacyVersion = args[1]?.toLowerCase();
    if (legacyVersion !== undefined) {
      if (legacyVersion !== 'v1' && legacyVersion !== 'v2') return WRONG_PARAMETER;
      vrpKeyringPeer(eng(ctx), name)!.onlyVersion = legacyVersion === 'v1' ? 1 : 2;
    }
    ctx.setSelectedIKEPeer(name);
    ctx.setMode('ike-peer');
    return '';
  });

  // ── undo ike peer NAME ─────────────────────────────────────────
  trie.registerGreedy('undo ike peer', 'Remove IKE peer', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const kr = eng(ctx).getOrCreateIKEv2Keyring('default');
    kr.peers.delete(args[0]);
    return '';
  });

  // ── ipsec proposal NAME ────────────────────────────────────────
  trie.registerGreedy('ipsec proposal', 'Create or enter IPSec proposal view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = args[0];
    eng(ctx).getOrCreateTransformSet(name, []);
    ctx.setSelectedIPSecProposal(name);
    ctx.setMode('ipsec-proposal');
    return '';
  });

  // ── undo ipsec proposal NAME ───────────────────────────────────
  trie.registerGreedy('undo ipsec proposal', 'Remove IPSec proposal', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).removeTransformSet(args[0]);
    return '';
  });

  // ── ipsec policy NAME SEQ isakmp|manual ────────────────────────
  trie.registerGreedy('ipsec policy', 'Create or enter IPSec policy view', (args) => {
    if (args.length < 2) return 'Error: Usage: ipsec policy NAME SEQ isakmp|manual';
    const name = args[0];
    const seq = parseInt(args[1], 10);
    if (isNaN(seq)) return 'Error: Invalid sequence number.';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    if (args[2]?.toLowerCase() === 'isakmp' && args[3]?.toLowerCase() === 'template' && args[4]) {
      (entry as any).template = args[4];
      ctx.setSelectedIPSecPolicy(name);
      ctx.setSelectedIPSecPolicySeq(seq);
      return '';
    }
    ctx.setSelectedIPSecPolicy(name);
    ctx.setSelectedIPSecPolicySeq(seq);
    ctx.setMode('ipsec-policy');
    return '';
  });

  trie.registerGreedy('ipsec policy-template', 'Create or enter IPSec policy-template view', (args) => {
    if (args.length < 2) return 'Error: Usage: ipsec policy-template NAME SEQ';
    const name = args[0];
    const seq = parseInt(args[1], 10);
    if (isNaN(seq)) return 'Error: Invalid sequence number.';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    (entry as any).isTemplate = true;
    ctx.setSelectedIPSecPolicy(name);
    ctx.setSelectedIPSecPolicySeq(seq);
    ctx.setMode('ipsec-policy');
    return '';
  });
  trie.registerGreedy('undo ipsec policy-template', 'Remove IPSec policy-template', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = args[0];
    if (args.length >= 2) {
      const seq = parseInt(args[1], 10);
      if (!isNaN(seq)) { eng(ctx).removeCryptoMapEntry(name, seq); return ''; }
    }
    eng(ctx).removeCryptoMap(name);
    return '';
  });

  // ── undo ipsec policy NAME [SEQ] ───────────────────────────────
  trie.registerGreedy('undo ipsec policy', 'Remove IPSec policy', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = args[0];
    if (args.length >= 2) {
      const seq = parseInt(args[1], 10);
      if (!isNaN(seq)) {
        eng(ctx).removeCryptoMapEntry(name, seq);
        return '';
      }
    }
    eng(ctx).removeCryptoMap(name);
    return '';
  });

  // ── ipsec profile NAME ─────────────────────────────────────────
  trie.registerGreedy('ipsec profile', 'Create or enter IPSec profile view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = args[0];
    eng(ctx).getOrCreateIPSecProfile(name);
    ctx.setSelectedIPSecPolicy(name);
    ctx.setSelectedIPSecPolicySeq(0);
    ctx.setMode('ipsec-policy');
    return '';
  });

  // ── undo ipsec profile NAME ────────────────────────────────────
  trie.registerGreedy('undo ipsec profile', 'Remove IPSec profile', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).removeIPSecProfile(args[0]);
    return '';
  });

  // ── ipsec security-policy NAME [action direction [selectors]] ────
  trie.registerGreedy('ipsec security-policy', 'Define an IPSec security policy (SPD)', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = args[0];
    if (args.length < 3) {
      eng(ctx).addSecurityPolicy({
        name,
        direction: 'out',
        action: 'PROTECT',
        srcAddress: '', srcWildcard: '', dstAddress: '', dstWildcard: '',
        protocol: 0, srcPort: 0, dstPort: 0,
      });
      return '';
    }
    const action = args[1].toUpperCase();
    if (action !== 'PROTECT' && action !== 'BYPASS' && action !== 'DISCARD') {
      return 'Error: Invalid action. Use PROTECT, BYPASS, or DISCARD.';
    }
    const dirRaw = args[2].toLowerCase();
    const direction = dirRaw === 'outbound' ? 'out' : dirRaw === 'inbound' ? 'in' : dirRaw as 'in' | 'out';

    let srcAddress = '', srcWildcard = '', dstAddress = '', dstWildcard = '';
    let protocol = 0;
    let i = 3;
    while (i < args.length) {
      const kw = args[i].toLowerCase();
      if (kw === 'source' && args[i + 1]) {
        srcAddress = args[i + 1];
        srcWildcard = args[i + 2] || '0.0.0.0';
        i += 3;
      } else if (kw === 'destination' && args[i + 1]) {
        dstAddress = args[i + 1];
        dstWildcard = args[i + 2] || '0.0.0.0';
        i += 3;
      } else if (kw === 'protocol' && args[i + 1]) {
        protocol = parseInt(args[i + 1], 10) || 0;
        i += 2;
      } else {
        i++;
      }
    }

    eng(ctx).addSecurityPolicy({
      name,
      direction: direction as 'in' | 'out',
      action: action as 'PROTECT' | 'BYPASS' | 'DISCARD',
      srcAddress, srcWildcard, dstAddress, dstWildcard,
      protocol, srcPort: 0, dstPort: 0,
    });
    return '';
  });

  // ── undo ipsec security-policy NAME ────────────────────────────
  trie.registerGreedy('undo ipsec security-policy', 'Remove an IPSec security policy', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).removeSecurityPolicyByName(args[0]);
    return '';
  });

  // ── ipsec sa global-duration time-based N ──────────────────────
  trie.registerGreedy('ipsec sa global-duration time-based', 'Set global IPSec SA lifetime (seconds)', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const n = parseInt(args[0], 10);
    if (isNaN(n)) return 'Error: Invalid value.';
    eng(ctx).setGlobalSALifetime(n);
    return '';
  });

  // ── ipsec sa global-duration traffic-based N ───────────────────
  trie.registerGreedy('ipsec sa global-duration traffic-based', 'Set global IPSec SA lifetime (kilobytes)', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const n = parseInt(args[0], 10);
    if (!isNaN(n)) eng(ctx).setGlobalSALifetimeKB(n);
    return '';
  });

  trie.registerGreedy('ipsec sa anti-replay window', 'Set anti-replay window size', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const n = parseInt(args[0], 10);
    if (isNaN(n)) return 'Error: Invalid value.';
    eng(ctx).setReplayWindowSize(n);
    return '';
  });

  trie.register('ike aggressive-mode disable', 'Disable IKE aggressive mode', () => {
    eng(ctx).setAggressiveModeRefused(true);
    return '';
  });

  trie.register('undo ike aggressive-mode disable', 'Enable IKE aggressive mode (default)', () => {
    eng(ctx).setAggressiveModeRefused(false);
    return '';
  });

  // ── ipsec sa esn enable/disable ────────────────────────────────
  trie.register('ipsec sa esn enable', 'Enable Extended Sequence Numbers (ESN)', () => {
    eng(ctx).setESN(true);
    return '';
  });

  trie.register('undo ipsec sa esn', 'Disable Extended Sequence Numbers (ESN)', () => {
    eng(ctx).setESN(false);
    return '';
  });

  // ═══════════════════════════════════════════════════════════════
  // IKEv2 commands — Huawei "ike v2" equivalents of Cisco IKEv2
  // ═══════════════════════════════════════════════════════════════

  trie.registerGreedy('ike v2 proposal', 'Create or enter IKEv2 proposal view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Proposal(args[0]);
    ctx.setSelectedIPSecProposal(args[0]);
    ctx.setMode('ikev2-proposal');
    return '';
  });

  trie.registerGreedy('undo ike v2 proposal', 'Remove IKEv2 proposal', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).removeIKEv2Proposal(args[0]);
    return '';
  });

  trie.registerGreedy('ike v2 policy', 'Create or enter IKEv2 policy view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Policy(args[0]);
    ctx.setSelectedIPSecPolicy(args[0]);
    ctx.setMode('ikev2-policy');
    return '';
  });

  trie.registerGreedy('undo ike v2 policy', 'Remove IKEv2 policy', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).removeIKEv2Policy(args[0]);
    return '';
  });

  trie.registerGreedy('ike v2 keyring', 'Create or enter IKEv2 keyring view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Keyring(args[0]);
    ctx.setSelectedIKEPeer(args[0]);
    ctx.setMode('ikev2-keyring');
    return '';
  });

  trie.registerGreedy('undo ike v2 keyring', 'Remove IKEv2 keyring', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).removeIKEv2Keyring(args[0]);
    return '';
  });

  trie.registerGreedy('ike v2 profile', 'Create or enter IKEv2 profile view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Profile(args[0]);
    ctx.setSelectedIPSecProposal(args[0]);
    ctx.setMode('ikev2-profile');
    return '';
  });

  trie.registerGreedy('undo ike v2 profile', 'Remove IKEv2 profile', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).removeIKEv2Profile(args[0]);
    return '';
  });

  trie.registerGreedy('ikev2 proposal', 'Create or enter IKEv2 proposal view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Proposal(args[0]);
    ctx.setSelectedIPSecProposal(args[0]);
    ctx.setMode('ikev2-proposal');
    return '';
  });
  trie.registerGreedy('undo ikev2 proposal', 'Remove IKEv2 proposal', (args) => {
    if (args[0]) eng(ctx).removeIKEv2Proposal(args[0]);
    return '';
  });
  trie.registerGreedy('ikev2 policy', 'Create or enter IKEv2 policy view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Policy(args[0]);
    ctx.setSelectedIPSecPolicy(args[0]);
    ctx.setMode('ikev2-policy');
    return '';
  });
  trie.registerGreedy('undo ikev2 policy', 'Remove IKEv2 policy', (args) => {
    if (args[0]) eng(ctx).removeIKEv2Policy(args[0]);
    return '';
  });
  trie.registerGreedy('ikev2 keychain', 'Create or enter IKEv2 keychain view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Keyring(args[0]);
    ctx.setSelectedIKEPeer(args[0]);
    ctx.setMode('ikev2-keyring');
    return '';
  });
  trie.registerGreedy('undo ikev2 keychain', 'Remove IKEv2 keychain', (args) => {
    if (args[0]) eng(ctx).removeIKEv2Keyring(args[0]);
    return '';
  });
  trie.registerGreedy('ikev2 keyring', 'Create or enter IKEv2 keyring view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Keyring(args[0]);
    ctx.setSelectedIKEPeer(args[0]);
    ctx.setMode('ikev2-keyring');
    return '';
  });
  trie.registerGreedy('ikev2 profile', 'Create or enter IKEv2 profile view', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).getOrCreateIKEv2Profile(args[0]);
    ctx.setSelectedIPSecProposal(args[0]);
    ctx.setMode('ikev2-profile');
    return '';
  });
  trie.registerGreedy('undo ikev2 profile', 'Remove IKEv2 profile', (args) => {
    if (args[0]) eng(ctx).removeIKEv2Profile(args[0]);
    return '';
  });
}

// ─── IKE Proposal sub-view ───────────────────────────────────────────

export function buildHuaweiIKEProposalCommands(
  viewTrie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  const trie = programsPeers(viewTrie, ctx);

  trie.registerGreedy('encryption-algorithm', 'Set encryption algorithm', (args) => {
    const n = ctx.getSelectedIKEProposal();
    if (n === null) return 'Error: No IKE proposal selected.';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(n);
    const algoMap: Record<string, string> = {
      'des-cbc': 'des', '3des-cbc': '3des',
      'aes-128': 'aes', 'aes-cbc-128': 'aes',
      'aes-192': 'aes 192', 'aes-cbc-192': 'aes 192',
      'aes-256': 'aes 256', 'aes-cbc-256': 'aes 256',
    };
    const raw = args.join('-').toLowerCase();
    policy.encryption = algoMap[raw] || args.join(' ').toLowerCase();
    return '';
  });

  const setIkeHash = (args: string[]): string => {
    const n = ctx.getSelectedIKEProposal();
    if (n === null) return 'Error: No IKE proposal selected.';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(n);
    const algoMap: Record<string, string> = {
      'md5': 'md5', 'sha1': 'sha', 'sha-1': 'sha',
      'sha2-256': 'sha256', 'sha-256': 'sha256', 'hmac-sha2-256': 'sha256',
      'sha2-384': 'sha384', 'sha-384': 'sha384', 'hmac-sha2-384': 'sha384',
      'sha2-512': 'sha512', 'sha-512': 'sha512', 'hmac-sha2-512': 'sha512',
      'hmac-md5': 'md5', 'hmac-sha1': 'sha', 'hmac-sha': 'sha',
    };
    const raw = args[0]?.toLowerCase() || 'sha1';
    policy.hash = algoMap[raw] || raw;
    return '';
  };
  trie.registerGreedy('authentication-algorithm', 'Set authentication (hash) algorithm', setIkeHash);
  trie.registerGreedy('integrity-algorithm', 'Set integrity (hash) algorithm', setIkeHash);

  trie.registerGreedy('prf', 'Set the pseudo-random function used by IKEv2', (args) => {
    const n = ctx.getSelectedIKEProposal();
    if (n === null) return 'Error: No IKE proposal selected.';
    const chosen = VRP_PRF_WORDS.get(args[0]?.toLowerCase() ?? '');
    if (args.length !== 1 || chosen === undefined) return WRONG_PARAMETER;
    eng(ctx).getOrCreateISAKMPPolicy(n).prf = chosen;
    return '';
  });

  trie.registerGreedy('authentication-method', 'Set authentication method', (args) => {
    const n = ctx.getSelectedIKEProposal();
    if (n === null) return 'Error: No IKE proposal selected.';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(n);
    const method = args[0]?.toLowerCase() || 'pre-share';
    policy.auth = method === 'rsa-signature' ? 'rsa-sig' : method;
    return '';
  });

  trie.registerGreedy('dh', 'Set Diffie-Hellman group', (args) => {
    const n = ctx.getSelectedIKEProposal();
    if (n === null) return 'Error: No IKE proposal selected.';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(n);
    const groupMap: Record<string, number> = {
      'group1': 1, 'group2': 2, 'group5': 5,
      'group14': 14, 'group19': 19, 'group20': 20, 'group21': 21,
    };
    const raw = args[0]?.toLowerCase() || 'group1';
    policy.group = groupMap[raw] || parseInt(raw.replace('group', ''), 10) || 1;
    return '';
  });

  trie.registerGreedy('sa duration', 'Set IKE SA lifetime (seconds)', (args) => {
    const n = ctx.getSelectedIKEProposal();
    if (n === null) return 'Error: No IKE proposal selected.';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(n);
    const seconds = parseInt(args[0] ?? '86400', 10);
    if (!isNaN(seconds)) policy.lifetime = seconds;
    return '';
  });
}

// ─── IKE Peer sub-view ───────────────────────────────────────────────

const IDENTITY_TYPES: readonly VrpIdentityType[] = ['ip', 'fqdn', 'user-fqdn', 'dn', 'key-id', 'name', 'any', 'none'];

function identityTypeOf(word: string | undefined): VrpIdentityType | undefined {
  return IDENTITY_TYPES.find((type) => type === word?.toLowerCase());
}

export function buildHuaweiIKEPeerCommands(
  viewTrie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  const trie = programsPeers(viewTrie, ctx);
  const onPeer = (action: (peer: VrpKeyringPeer, args: string[]) => string) => (args: string[]): string => {
    const peer = selectedPeer(ctx);
    if (!peer) return 'Error: No IKE peer selected.';
    return action(peer, args);
  };
  const withWord = (action: (peer: VrpKeyringPeer, word: string) => string) =>
    onPeer((peer, args) => (args[0] ? action(peer, args[0]) : 'Error: Incomplete command.'));

  trie.registerGreedy('version', 'Enable an IKE version', withWord((peer, word) => setPeerVersion(peer, word, true)));
  trie.registerGreedy('undo version', 'Disable an IKE version', withWord((peer, word) => setPeerVersion(peer, word, false)));

  trie.registerGreedy('pre-shared-key', 'Set pre-shared key', onPeer((peer, args) => {
    const form = args[0]?.toLowerCase();
    const declared = form === 'cipher' || form === 'simple' ? form : undefined;
    const typed = declared === undefined ? args[0] : args[1];
    if (!typed) return 'Error: Incomplete command.';
    peer.keyForm = declared ?? 'cipher';
    peer.preSharedKey = declared === 'cipher' && looksLikeReversibleCipher(typed) ? huaweiDecipher(typed) : typed;
    if (peer.address && peer.address !== '0.0.0.0') eng(ctx).addPreSharedKey(peer.address, peer.preSharedKey);
    return '';
  }));

  trie.registerGreedy('remote-address', 'Set remote peer IP address', withWord((peer, word) => {
    peer.address = word;
    if (peer.preSharedKey) eng(ctx).addPreSharedKey(peer.address, peer.preSharedKey);
    eng(ctx).rebindIkePeerAddress(peer.name, peer.address);
    return '';
  }));

  trie.registerGreedy('ike-proposal', 'Reference an IKE proposal', withWord((peer, word) => {
    const priority = Number(word);
    if (!Number.isInteger(priority) || priority < 1) return WRONG_PARAMETER;
    peer.proposal = priority;
    return '';
  }));

  trie.register('undo ike-proposal', 'Restore the default IKE proposal', onPeer((peer) => { peer.proposal = undefined; return ''; }));

  trie.registerGreedy('exchange-mode', 'Set IKE exchange mode (main/aggressive)', withWord((peer, word) => {
    const mode = word.toLowerCase();
    if (mode !== 'main' && mode !== 'aggressive') return WRONG_PARAMETER;
    peer.exchangeMode = mode;
    return '';
  }));

  trie.registerGreedy('local-address', 'Set local address for IKE', withWord((peer, word) => {
    if (IPAddress.tryParse(word) === null) return WRONG_PARAMETER;
    peer.localAddress = word;
    return '';
  }));

  trie.register('undo local-address', 'Use the address of the outgoing interface', onPeer((peer) => { peer.localAddress = undefined; return ''; }));

  trie.registerGreedy('local-id-type', 'Set the local identity type', withWord((peer, word) => {
    const type = identityTypeOf(word);
    if (type === undefined || type === 'any' || type === 'none') return WRONG_PARAMETER;
    peer.localIdType = type;
    return '';
  }));
  trie.registerGreedy('local-id', 'Set the local identity', withWord((peer, word) => { peer.localId = word; return ''; }));

  trie.registerGreedy('remote-id-type', 'Set remote identity type', withWord((peer, word) => {
    const type = identityTypeOf(word);
    if (type === undefined) return WRONG_PARAMETER;
    peer.remoteIdType = type;
    return '';
  }));
  trie.registerGreedy('remote-id', 'Set remote identity', withWord((peer, word) => { peer.remoteId = word; return ''; }));

  trie.registerGreedy('nat keepalive', 'Set NAT-T keepalive interval (seconds)', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const interval = parseInt(args[0], 10);
    if (isNaN(interval) || interval < 1) return 'Error: Invalid keepalive interval.';
    eng(ctx).setNATKeepalive(interval);
    return '';
  });

  trie.registerGreedy('nat traversal', 'Enable NAT traversal', () => {
    eng(ctx).setNATKeepalive(20);
    return '';
  });

  const adjustDpd = (change: Partial<DPDConfig>): string => {
    const dpd = { ...VRP_DPD_DEFAULTS, ...eng(ctx).getDPDConfig(), ...change };
    eng(ctx).setDPD(dpd.interval, dpd.retries, dpd.mode, dpd.retryInterval);
    return '';
  };
  const boundedDpd = (word: string, help: string, range: [number, number], field: 'interval' | 'retries' | 'retryInterval'): void => {
    trie.registerGreedy(`dpd ${word}`, help, (args) => {
      const value = boundedNumber(args, ...range);
      return typeof value === 'string' ? value : adjustDpd({ [field]: value });
    });
  };
  boundedDpd('idle-time', 'Set the time a silent peer is left alone (seconds)', [10, 3600], 'interval');
  boundedDpd('retransmit-interval', 'Set the time between two unanswered DPD messages (seconds)', [2, 60], 'retryInterval');
  boundedDpd('retry-limit', 'Set the number of unanswered DPD messages before the peer is dead', [3, 10], 'retries');
  boundedDpd('interval', 'Set DPD keepalive interval (seconds)', [10, 3600], 'interval');
  boundedDpd('retries', 'Set DPD retry count', [3, 10], 'retries');

  trie.register('undo dpd type', 'Disable DPD', () => {
    eng(ctx).clearDPD();
    return '';
  });

  trie.registerGreedy('dpd type', 'Set DPD mode (periodic or on-demand)', (args) =>
    adjustDpd({ mode: args[0]?.toLowerCase() === 'on-demand' ? 'on-demand' : 'periodic' }));
}

// ─── IPSec Proposal sub-view ─────────────────────────────────────────

export function buildHuaweiIPSecProposalCommands(
  trie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {

  trie.registerGreedy('transform', 'Set transform mode (esp/ah/ah-esp)', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IPSec proposal selected.';
    const protocol = args[0]?.toLowerCase() || 'esp';
    const ts = eng(ctx).getOrCreateTransformSet(name, []);
    (ts as any).protocol = protocol;
    return '';
  });

  trie.registerGreedy('encapsulation-mode', 'Set encapsulation mode (tunnel/transport)', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IPSec proposal selected.';
    const mode = args[0]?.toLowerCase();
    if (mode === 'tunnel' || mode === 'transport') {
      eng(ctx).setTransformSetMode(name, mode);
    }
    return '';
  });

  trie.registerGreedy('esp authentication-algorithm', 'Set ESP authentication algorithm', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IPSec proposal selected.';
    const ts = eng(ctx).getOrCreateTransformSet(name, []);
    const algoMap: Record<string, string> = {
      'md5': 'esp-md5-hmac', 'sha1': 'esp-sha-hmac',
      'sha2-256': 'esp-sha256-hmac', 'sha2-384': 'esp-sha384-hmac',
      'sha2-512': 'esp-sha512-hmac',
    };
    const raw = args[0]?.toLowerCase() || 'sha1';
    const transform = algoMap[raw] || `esp-${raw}-hmac`;
    // Replace existing auth transform
    ts.transforms = ts.transforms.filter(t => !t.includes('hmac'));
    ts.transforms.push(transform);
    return '';
  });

  trie.registerGreedy('esp encryption-algorithm', 'Set ESP encryption algorithm', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IPSec proposal selected.';
    const ts = eng(ctx).getOrCreateTransformSet(name, []);
    const algoMap: Record<string, string> = {
      'des': 'esp-des', '3des': 'esp-3des',
      'aes-128': 'esp-aes', 'aes-192': 'esp-aes 192', 'aes-256': 'esp-aes 256',
      'gcm-128': 'esp-gcm', 'aes-128-gcm': 'esp-gcm',
      'gcm-256': 'esp-gcm 256', 'aes-256-gcm': 'esp-gcm 256',
    };
    const raw = args[0]?.toLowerCase() || 'aes-128';
    const transform = algoMap[raw] || `esp-${raw}`;
    // Replace existing encryption transform
    ts.transforms = ts.transforms.filter(t => !t.match(/^esp-(aes|des|3des|gcm)/));
    ts.transforms.push(transform);
    return '';
  });

  trie.registerGreedy('ah authentication-algorithm', 'Set AH authentication algorithm', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IPSec proposal selected.';
    const ts = eng(ctx).getOrCreateTransformSet(name, []);
    const algoMap: Record<string, string> = {
      'md5': 'ah-md5-hmac', 'sha1': 'ah-sha-hmac',
      'sha2-256': 'ah-sha256-hmac',
    };
    const raw = args[0]?.toLowerCase() || 'sha1';
    const transform = algoMap[raw] || `ah-${raw}-hmac`;
    ts.transforms = ts.transforms.filter(t => !t.startsWith('ah-'));
    ts.transforms.push(transform);
    return '';
  });
}

// ─── IPSec Policy sub-view ───────────────────────────────────────────

export function buildHuaweiIPSecPolicyCommands(
  viewTrie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  const trie = programsPeers(viewTrie, ctx);

  trie.registerGreedy('security acl', 'Set traffic selection ACL', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return 'Error: No IPSec policy selected.';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    entry.aclName = args[0] || '';
    return '';
  });

  trie.registerGreedy('ike-peer', 'Reference IKE peer', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return 'Error: No IPSec policy selected.';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    const peerName = args[0] || '';
    entry.ikePeerName = peerName;
    const peer = eng(ctx).getOrCreateIKEv2Keyring('default').peers.get(peerName);
    entry.peers = peer && peer.address !== '0.0.0.0' ? [peer.address] : [];
    return '';
  });

  trie.registerGreedy('proposal', 'Reference IPSec proposal', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return 'Error: No IPSec policy selected.';
    if (seq === 0) {
      // Entered via 'ipsec profile NAME' (tunnel-protection profile), not a
      // numbered crypto-map entry — real VRP 'ipsec policy' sequence numbers
      // start at 1, so seq 0 is the profile-mode sentinel set by that command.
      const profile = eng(ctx).getOrCreateIPSecProfile(name);
      profile.transformSetName = args.filter(a => a.trim())[0] || '';
      return '';
    }
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    entry.transformSets = args.filter(a => a.trim());
    return '';
  });

  trie.registerGreedy('pfs', 'Set Perfect Forward Secrecy', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return 'Error: No IPSec policy selected.';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    const group = dhGroupNumber(args[0]);
    if (group === null) return args[0] ? WRONG_PARAMETER : 'Error: Incomplete command.';
    entry.pfsGroup = `group${group}`;
    return '';
  });

  trie.registerGreedy('sa duration time-based', 'Set SA lifetime (seconds)', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return 'Error: No IPSec policy selected.';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    entry.saLifetimeSeconds = parseInt(args[0] ?? '3600', 10);
    return '';
  });

  trie.registerGreedy('undo sa duration time-based', 'Restore the default SA lifetime', () => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return 'Error: No IPSec policy selected.';
    eng(ctx).getOrCreateCryptoMapEntry(name, seq).saLifetimeSeconds = undefined;
    return '';
  });

  trie.registerGreedy('sa duration traffic-based', 'Set SA lifetime (kilobytes)', (args) => {
    const kb = parseInt(args[0] ?? '4608000', 10);
    if (!isNaN(kb)) eng(ctx).setGlobalSALifetimeKB(kb);
    return '';
  });

  trie.registerGreedy('tunnel local', 'Set IPSec tunnel local endpoint', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null || !args[0]) return '';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    (entry as any).tunnelLocal = args[0];
    if (args[1]?.toLowerCase() === 'remote' && args[2]) {
      (entry as any).tunnelRemote = args[2];
    }
    return '';
  });

  trie.registerGreedy('tunnel remote', 'Set IPSec tunnel remote endpoint', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null || !args[0]) return '';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    (entry as any).tunnelRemote = args[0];
    return '';
  });

  trie.registerGreedy('sa spi', 'Set IPSec manual SPI', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return '';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    const direction = args[0]?.toLowerCase();
    const proto = args[1]?.toLowerCase();
    const spi = parseInt(args[2] ?? '', 10);
    if (direction && proto && !isNaN(spi)) {
      (entry as any).manualSa = (entry as any).manualSa || {};
      (entry as any).manualSa[`${direction}_${proto}_spi`] = spi;
    }
    return '';
  });

  trie.registerGreedy('sa string-key', 'Set IPSec manual string-key', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    const seq = ctx.getSelectedIPSecPolicySeq();
    if (!name || seq === null) return '';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(name, seq);
    const direction = args[0]?.toLowerCase();
    const proto = args[1]?.toLowerCase();
    const cipherIdx = args.indexOf('cipher');
    const key = cipherIdx >= 0 ? args[cipherIdx + 1] : args[2];
    if (direction && proto && key) {
      (entry as any).manualSa = (entry as any).manualSa || {};
      (entry as any).manualSa[`${direction}_${proto}_key`] = key;
    }
    return '';
  });
}

// ─── IKEv2 Proposal sub-view ────────────────────────────────────────

export function buildHuaweiIKEv2ProposalCommands(
  trie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  trie.registerGreedy('encryption-algorithm', 'Set encryption algorithm(s)', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 proposal selected.';
    const prop = eng(ctx).getOrCreateIKEv2Proposal(name);
    prop.encryption = args.map(a => a.toLowerCase());
    return '';
  });

  trie.registerGreedy('integrity-algorithm', 'Set integrity algorithm(s)', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 proposal selected.';
    const prop = eng(ctx).getOrCreateIKEv2Proposal(name);
    prop.integrity = args.map(a => a.toLowerCase());
    return '';
  });

  trie.registerGreedy('dh', 'Set DH group(s)', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 proposal selected.';
    const prop = eng(ctx).getOrCreateIKEv2Proposal(name);
    prop.dhGroup = args.map(a => a.toLowerCase());
    return '';
  });

  trie.registerGreedy('prf', 'Set PRF algorithm(s)', (args) => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 proposal selected.';
    const prop = eng(ctx).getOrCreateIKEv2Proposal(name);
    (prop as any).prf = args.map(a => a.toLowerCase());
    return '';
  });
}

// ─── IKEv2 Policy sub-view ──────────────────────────────────────────

export function buildHuaweiIKEv2PolicyCommands(
  trie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  trie.registerGreedy('proposal', 'Reference an IKEv2 proposal', (args) => {
    const name = ctx.getSelectedIPSecPolicy();
    if (!name) return 'Error: No IKEv2 policy selected.';
    const pol = eng(ctx).getOrCreateIKEv2Policy(name);
    pol.proposalNames = args.filter(a => a.trim());
    return '';
  });

  trie.registerGreedy('match local address', 'Match local address for policy', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    return '';
  });
  trie.registerGreedy('match local-address', 'Match local address for policy', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = ctx.getSelectedIPSecPolicy();
    if (name) {
      const pol = eng(ctx).getOrCreateIKEv2Policy(name);
      (pol as any).matchLocalAddress = args[0];
    }
    return '';
  });
}

// ─── IKEv2 Keyring sub-view ────────────────────────────────────────

export function buildHuaweiIKEv2KeyringCommands(
  trie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  trie.registerGreedy('peer', 'Define a keyring peer', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const krName = ctx.getSelectedIKEPeer();
    if (!krName) return 'Error: No keyring selected.';
    const kr = eng(ctx).getOrCreateIKEv2Keyring(krName);
    const peerName = args[0];
    if (!kr.peers.has(peerName)) {
      kr.peers.set(peerName, { name: peerName, address: '0.0.0.0', preSharedKey: '' });
    }
    ctx.setSelectedIPSecProposal(peerName);
    ctx.setMode('ikev2-keyring-peer');
    return '';
  });
}

// ─── IKEv2 Keyring Peer sub-view ───────────────────────────────────

export function buildHuaweiIKEv2KeyringPeerCommands(
  trie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  trie.registerGreedy('address', 'Set peer IP address', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const krName = ctx.getSelectedIKEPeer();
    const peerName = ctx.getSelectedIPSecProposal();
    if (!krName || !peerName) return 'Error: No keyring peer selected.';
    const kr = eng(ctx).getOrCreateIKEv2Keyring(krName);
    const peer = kr.peers.get(peerName);
    if (peer) peer.address = args[0];
    return '';
  });

  trie.registerGreedy('pre-shared-key', 'Set pre-shared key', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const krName = ctx.getSelectedIKEPeer();
    const peerName = ctx.getSelectedIPSecProposal();
    if (!krName || !peerName) return 'Error: No keyring peer selected.';
    const kr = eng(ctx).getOrCreateIKEv2Keyring(krName);
    const peer = kr.peers.get(peerName);
    if (peer) {
      let i = 0;
      if (args[i]?.toLowerCase() === 'cipher' || args[i]?.toLowerCase() === 'simple') i++;
      peer.preSharedKey = args.slice(i).join(' ');
    }
    return '';
  });
}

// ─── IKEv2 Profile sub-view ────────────────────────────────────────

export function buildHuaweiIKEv2ProfileCommands(
  trie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {
  trie.registerGreedy('match remote identity address', 'Match remote identity by address', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 profile selected.';
    const address = IPAddress.tryParse(args[0]);
    if (address === null) return 'Error: Wrong parameter found.';
    eng(ctx).getOrCreateIKEv2Profile(name).remoteIdentities = [addressMatch(address)];
    return '';
  });

  trie.register('match remote identity any', 'Match any remote identity', () => {
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 profile selected.';
    eng(ctx).getOrCreateIKEv2Profile(name).remoteIdentities = [{ kind: 'any' }];
    return '';
  });

  trie.registerGreedy('authentication-method local', 'Set local authentication method', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 profile selected.';
    const profile = eng(ctx).getOrCreateIKEv2Profile(name);
    profile.authLocal = args[0].toLowerCase();
    return '';
  });

  trie.registerGreedy('authentication-method remote', 'Set remote authentication method', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 profile selected.';
    const profile = eng(ctx).getOrCreateIKEv2Profile(name);
    profile.authRemote = [args[0].toLowerCase()];
    return '';
  });

  trie.registerGreedy('keyring', 'Associate keyring with profile', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 profile selected.';
    const profile = eng(ctx).getOrCreateIKEv2Profile(name);
    profile.keyringName = args[0];
    return '';
  });
  trie.registerGreedy('keychain', 'Associate keychain with profile', (args) => {
    if (args.length < 1) return 'Error: Incomplete command.';
    const name = ctx.getSelectedIPSecProposal();
    if (!name) return 'Error: No IKEv2 profile selected.';
    const profile = eng(ctx).getOrCreateIKEv2Profile(name);
    profile.keyringName = args[0];
    return '';
  });
}

// ─── Interface view: ipsec policy binding ────────────────────────────

export function registerHuaweiIPSecInterfaceCommands(
  trie: CommandTrie,
  ctx: HuaweiIPSecContext,
): void {

  trie.registerGreedy('ipsec policy', 'Apply IPSec policy to interface', (args) => {
    const iface = ctx.getSelectedInterface();
    if (!iface) return 'Error: No interface selected.';
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).applyCryptoMapToInterface(iface, args[0]);
    return '';
  });

  trie.registerGreedy('undo ipsec policy', 'Remove IPSec policy from interface', () => {
    const iface = ctx.getSelectedInterface();
    if (!iface) return 'Error: No interface selected.';
    eng(ctx).removeCryptoMapFromInterface(iface);
    return '';
  });

  trie.registerGreedy('ipsec profile', 'Apply IPSec profile to tunnel interface', (args) => {
    const iface = ctx.getSelectedInterface();
    if (!iface) return 'Error: No interface selected.';
    if (args.length < 1) return 'Error: Incomplete command.';
    eng(ctx).setTunnelProtection(iface, args[0], false);
    return '';
  });

  trie.registerGreedy('undo ipsec profile', 'Remove IPSec profile from interface', () => {
    const iface = ctx.getSelectedInterface();
    if (!iface) return 'Error: No interface selected.';
    eng(ctx).removeTunnelProtection(iface);
    return '';
  });
}

// ─── Display commands (available in all views) ───────────────────────

export function registerHuaweiIPSecDisplayCommands(
  trie: CommandTrie,
  getRouter: () => Router,
): void {

  const engine = (): IPSecEngine | null => engOrNull(getRouter()) as IPSecEngine | null;
  const clock: VrpClock = {
    dateTime: (epochMs) => new Date(epochMs).toISOString().slice(0, 19).replace('T', ' '),
  };
  const aclRule = (accessList: string): number | null =>
    getRouter()._getAccessListsInternal().find((acl) => (acl.name ?? String(acl.id)) === accessList)?.entries[0]?.sequence ?? null;
  const peerFilter = (args: string[]): { address?: string; refused: boolean } => {
    const words = args.map((word) => word.toLowerCase());
    if (words.length === 0) return { refused: false };
    if (words[0] !== 'remote' || words.length !== 2 || IPAddress.tryParse(words[1]) === null) return { refused: true };
    return { address: words[1], refused: false };
  };
  const ikeSas = (address?: string): IkeSaView[] =>
    (engine()?.ikeSecurityAssociations() ?? []).filter((sa) => address === undefined || sa.remoteAddress === address);
  const forPeer = (render: (address: string | undefined) => string) => (args: string[]): string => {
    const filter = peerFilter(args);
    return filter.refused ? WRONG_PARAMETER : render(filter.address);
  };

  trie.registerGreedy('display ike proposal', 'Display IKE proposals', (args) => {
    const configured = [...(engine()?.getISAKMPPolicies() ?? [])].sort((a: ISAKMPPolicy, b: ISAKMPPolicy) => a.priority - b.priority);
    if (args.length === 0) return renderVrpIkeProposals(configured);
    if (args[0].toLowerCase() !== 'number' || !/^\d+$/.test(args[1] ?? '')) return WRONG_PARAMETER;
    return renderVrpIkeProposals(configured.filter((proposal) => proposal.priority === Number(args[1])));
  });

  trie.registerGreedy('display ike sa', 'Display IKE SAs', forPeer((address) =>
    renderVrpIkeSas(ikeSas(address), engine()?.ipsecSecurityAssociations(address) ?? [])));
  trie.registerGreedy('display ike sa verbose', 'Display detailed IKE SAs', forPeer((address) =>
    renderVrpIkeSasVerbose(ikeSas(address), clock)));

  trie.registerGreedy('display ipsec proposal', 'Display IPSec proposals', (args) => {
    const configured = engine()?.getTransformSets() ?? [];
    if (args.length === 0) return renderVrpIpsecProposals(configured);
    if (args[0].toLowerCase() !== 'name' || !args[1]) return WRONG_PARAMETER;
    return renderVrpIpsecProposals(configured.filter((proposal) => proposal.name === args[1]));
  });

  trie.registerGreedy('display ipsec policy', 'Display IPSec policies', (args) => {
    const configured = engine();
    if (args.length > 0 && (args[0].toLowerCase() !== 'name' || !args[1])) return WRONG_PARAMETER;
    if (!configured) return '';
    const policies = configured.ipsecPolicies().filter((policy) => args.length === 0 || policy.name === args[1]);
    return renderVrpIpsecPolicies(policies, configured.ipsecDefaults(), huaweiDisplayInterfaceName);
  });
  trie.register('display ipsec policy brief', 'Display IPSec policies (brief)', () =>
    renderVrpIpsecPoliciesBrief(engine()?.ipsecPolicies() ?? []));

  trie.registerGreedy('display ipsec sa', 'Display IPSec SAs', forPeer((address) =>
    renderVrpIpsecSas(engine()?.ipsecSecurityAssociations(address) ?? [], aclRule, huaweiDisplayInterfaceName)));
  trie.register('display ipsec sa brief', 'Display IPSec SAs (brief)', () =>
    renderVrpIpsecSasBrief(engine()?.ipsecSecurityAssociations() ?? []));

  trie.register('display ipsec interface brief', 'Display interfaces with IPSec', () => {
    const configured = engine();
    return configured ? renderVrpIpsecInterfaces(configured.ipsecPolicies(), configured.protectedTunnels(), huaweiDisplayInterfaceName) : '';
  });

  trie.register('display ipsec profile', 'Display IPSec profiles', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IPSec configuration.';
    return e.showCryptoIPSecProfile();
  });

  trie.registerGreedy('display ike peer', 'Display configured IKE peers', (args) => {
    const configured = engine();
    const peers = configured ? vrpIkePeers(configured) : [];
    const words = args.map((word) => word.toLowerCase());
    if (words[0] === 'brief' && words.length === 1) return renderVrpIkePeersBrief(peers);
    const named = words[0] === 'name' && args[1] ? args[1] : undefined;
    const trailing = named === undefined ? words : words.slice(2);
    if (trailing.length > 1 || (trailing.length === 1 && trailing[0] !== 'verbose')) return WRONG_PARAMETER;
    if (!configured) return 'Number of IKE peers: 0';
    return renderVrpIkePeers(peers.filter((peer) => named === undefined || peer.name === named), configured.ipsecDefaults());
  }, ['brief', 'name', 'verbose']);

  trie.registerGreedy('display ipsec statistics', 'Display IPSec statistics', (args) => {
    const protocol = args[0]?.toLowerCase();
    if (args.length > 1 || (protocol !== undefined && protocol !== 'esp' && protocol !== 'ah')) return WRONG_PARAMETER;
    return renderVrpIpsecStatistics((engine()?.ipsecSecurityAssociations() ?? [])
      .filter(({ sa }) => protocol === undefined || (protocol === 'esp' ? sa.hasESP : sa.hasAH)));
  }, ['esp', 'ah']);
  trie.register('display ike error-info', 'Display IKE error info', () => renderVrpIkeErrors(ikeSas(), engine()?.phaseTwoFailures() ?? [], clock));

  trie.register('display ikev2 proposal', 'Display IKEv2 proposals', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKEv2 configuration.';
    const props = (e as any).ikev2Proposals as Map<string, any> | undefined;
    if (!props || props.size === 0) return 'Info: No IKEv2 proposal configured.';
    const lines: string[] = [];
    for (const [name, p] of props) {
      if (name.startsWith(VRP_PROGRAMMED_PREFIX)) continue;
      lines.push(`IKEv2 proposal: ${name}`);
      if (p.encryption?.length) lines.push(`  Encryption  : ${p.encryption.join(', ')}`);
      if (p.integrity?.length) lines.push(`  Integrity   : ${p.integrity.join(', ')}`);
      if (p.dhGroup?.length) lines.push(`  DH Group    : ${p.dhGroup.join(', ')}`);
      if (p.prf?.length) lines.push(`  PRF         : ${p.prf.join(', ')}`);
    }
    return lines.join('\n');
  });

  trie.register('display ikev2 policy', 'Display IKEv2 policies', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKEv2 configuration.';
    const pols = (e as any).ikev2Policies as Map<string, any> | undefined;
    if (!pols || pols.size === 0) return 'Info: No IKEv2 policy configured.';
    const lines: string[] = [];
    for (const [name, p] of pols) {
      lines.push(`IKEv2 policy: ${name}`);
      if (p.matchLocalAddress) lines.push(`  Match local : ${p.matchLocalAddress}`);
      if (p.proposalNames?.length) lines.push(`  Proposals   : ${p.proposalNames.join(', ')}`);
    }
    return lines.join('\n');
  });

  trie.register('display ikev2 profile', 'Display IKEv2 profiles', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKEv2 configuration.';
    const profs = (e as any).ikev2Profiles as Map<string, any> | undefined;
    if (!profs || profs.size === 0) return 'Info: No IKEv2 profile configured.';
    const lines: string[] = [];
    for (const [name, p] of profs) {
      if (name.startsWith(VRP_PROGRAMMED_PREFIX)) continue;
      lines.push(`IKEv2 profile: ${name}`);
      for (const match of p.remoteIdentities ?? []) lines.push(`  Match remote: ${match.kind === 'address' ? match.address : 'any'}`);
      if (p.authLocal) lines.push(`  Auth local  : ${p.authLocal}`);
      if (p.authRemote.length > 0) lines.push(`  Auth remote : ${p.authRemote.join(', ')}`);
      if (p.keyringName) lines.push(`  Keychain    : ${p.keyringName}`);
    }
    return lines.join('\n');
  });

  trie.register('display ipsec security-policy', 'Display IPSec security policies (SPD)', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IPSec configuration.';
    return e.showSecurityPolicy();
  });

  trie.register('display ike global-config', 'Display IKE global configuration', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKE configuration.';
    return e.showCryptoISAKMP();
  });

  trie.register('display ipsec session', 'Display IPSec session status', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IPSec sessions.';
    return e.showCryptoSession();
  });

  trie.register('display ike pre-shared-key', 'Display IKE pre-shared keys', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKE pre-shared keys configured.';
    return e.showCryptoISAKMPKey();
  });

  trie.register('display ipsec dynamic-policy', 'Display IPSec dynamic policies', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No dynamic IPSec policies.';
    return e.showCryptoDynamicMap();
  });

  // ── reset commands (privileged) ────────────────────────────────

  const resetTargets = (args: string[], connIds: () => ReadonlyArray<{ connId: number; peer: string }>): string[] | null | undefined => {
    if (args.length === 0) return undefined;
    const keyword = args[0].toLowerCase();
    if (args.length !== 2) return null;
    if (keyword === 'remote') return IPAddress.tryParse(args[1]) === null ? null : [args[1]];
    if (keyword !== 'conn-id' || !/^\d+$/.test(args[1])) return null;
    return connIds().filter(({ connId }) => connId === Number(args[1])).map(({ peer }) => peer);
  };

  trie.registerGreedy('reset ike sa', 'Clear IKE SAs', (args) => {
    const targets = resetTargets(args, () => ikeSas().map((sa) => ({ connId: sa.connId, peer: sa.remoteAddress })));
    if (targets === null) return WRONG_PARAMETER;
    if (targets === undefined) engine()?.clearAllSAs();
    else for (const peer of targets) engine()?.clearSAsForPeer(peer);
    return '';
  }, ['conn-id', 'remote']);

  trie.registerGreedy('reset ipsec sa', 'Clear IPSec SAs', (args) => {
    const targets = args[0]?.toLowerCase() === 'conn-id' ? null : resetTargets(args, () => []);
    if (targets === null) return WRONG_PARAMETER;
    if (targets === undefined) engine()?.clearIPSecSAs();
    else for (const peer of targets) engine()?.clearIPSecSAs(peer);
    return '';
  }, ['remote']);

  trie.registerGreedy('debugging ike', 'Enable IKE debug output', () => {
    const e = engOrNull(getRouter());
    if (!e) (getRouter() as any)._getOrCreateIPSecEngine().setDebug('isakmp', true);
    else e.setDebug('isakmp', true);
    return 'Info: IKE debugging is on.';
  });

  trie.registerGreedy('undo debugging ike', 'Disable IKE debug output', () => {
    engOrNull(getRouter())?.setDebug('isakmp', false);
    return 'Info: IKE debugging is off.';
  });

  trie.registerGreedy('debugging ipsec', 'Enable IPSec debug output', () => {
    const e = engOrNull(getRouter());
    if (!e) (getRouter() as any)._getOrCreateIPSecEngine().setDebug('ipsec', true);
    else e.setDebug('ipsec', true);
    return 'Info: IPSec debugging is on.';
  });

  trie.registerGreedy('undo debugging ipsec', 'Disable IPSec debug output', () => {
    engOrNull(getRouter())?.setDebug('ipsec', false);
    return 'Info: IPSec debugging is off.';
  });


  // ── IKEv2 display commands ────────────────────────────────────

  trie.register('display ike v2 proposal', 'Display IKEv2 proposals', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKEv2 configuration.';
    return e.showCryptoIKEv2Proposal?.() ?? 'Info: No IKEv2 proposals.';
  });

  trie.register('display ike v2 policy', 'Display IKEv2 policies', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKEv2 configuration.';
    return e.showCryptoIKEv2Policy?.() ?? 'Info: No IKEv2 policies.';
  });

  trie.register('display ike v2 profile', 'Display IKEv2 profiles', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKEv2 configuration.';
    return e.showCryptoIKEv2Profile?.() ?? 'Info: No IKEv2 profiles.';
  });

  trie.register('display ike v2 keyring', 'Display IKEv2 keyrings', () => {
    const e = engOrNull(getRouter());
    if (!e) return 'Info: No IKEv2 configuration.';
    return e.showCryptoIKEv2Keyring?.() ?? 'Info: No IKEv2 keyrings.';
  });

  const ikev2Sas = (): string => renderVrpIkeSas(
    ikeSas().filter((sa) => sa.version === 2),
    (engine()?.ipsecSecurityAssociations() ?? []).filter((view) => view.ikeVersion === 2));
  trie.register('display ike v2 sa', 'Display IKEv2 SAs', ikev2Sas);
  trie.register('display ikev2 sa', 'Display IKEv2 SAs', ikev2Sas);
  trie.register('display ike v2 sa verbose', 'Display detailed IKEv2 SAs', () =>
    renderVrpIkeSasVerbose(ikeSas().filter((sa) => sa.version === 2), clock));

  trie.register('reset ike v2 sa', 'Clear all IKEv2 SAs', () => {
    engine()?.clearIKEv2SAs();
    return '';
  });

  trie.register('debugging ike v2', 'Enable IKEv2 debug output', () => {
    const e = engOrNull(getRouter());
    if (!e) {
      (getRouter() as any)._getOrCreateIPSecEngine().setDebug('ikev2', true);
    } else {
      e.setDebug('ikev2', true);
    }
    return 'Info: IKEv2 debugging is on.';
  });

  trie.register('undo debugging ike v2', 'Disable IKEv2 debug output', () => {
    engOrNull(getRouter())?.setDebug('ikev2', false);
    return 'Info: IKEv2 debugging is off.';
  });
}
