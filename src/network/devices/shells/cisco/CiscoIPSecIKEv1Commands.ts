/**
 * CiscoIPSecIKEv1Commands — IKEv1 / ISAKMP global config commands
 *
 * Handles:
 *   crypto isakmp policy N        → config-isakmp mode
 *   crypto isakmp key ... address ...
 *   crypto isakmp nat keepalive N
 *   crypto isakmp keepalive N R [periodic|on-demand]
 *   crypto ipsec transform-set    → config-tfset mode
 *   crypto map NAME SEQ ipsec-isakmp  → config-crypto-map mode
 *   crypto dynamic-map NAME SEQ   → config-crypto-map mode
 *   crypto map NAME SEQ ipsec-isakmp dynamic DYNMAP
 *   crypto ipsec profile NAME     → config-ipsec-profile mode
 */

import { SubnetMask } from '@/network/core/types';
import type { SharedSecret } from '@/network/core/secrets/SharedSecret';
import type { IsakmpKeyTable } from '@/network/ipsec/IsakmpKeyTable';
import { sealAlert } from './masterKeySpecs';
import { CommandTrie } from '../CommandTrie';
import type { CiscoShellContext } from './CiscoConfigCommands';
import type { CommandSpec } from '@/cli/CommandTable';
import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { AdapterKeyword } from '@/cli/commands/trieAdapter';
import { specsFromTrieRegistrations } from '@/cli/commands/trieAdapter';
import { MODES_INTERFACE } from './CiscoConfigCommands';
import { isIosIpsecTransform } from '../../../ipsec/transforms';
import { CliInvalidInput } from '../cli/CliDiagnostic';

const IPV4_LITERAL_RE = /^(?:(?:25[0-5]|2[0-4]\d|[01]?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d?\d)$/;
function isIPv4Literal(s: string): boolean { return IPV4_LITERAL_RE.test(s); }

// ─── Helper: get or create IPSec engine on the router ───────────────

function eng(ctx: CiscoShellContext) {
  return (ctx.r() as any)._getOrCreateIPSecEngine();
}

// ─── Global config mode: crypto isakmp / ipsec ───────────────────────

/**
 * Les places de la famille crypto IKEv1 globale.
 *
 * `crypto isakmp key` porte son propre mode d'emploi dans son refus
 * (« Usage: crypto isakmp key KEY {address IP | hostname NAME} ») et
 * `crypto isakmp policy` explique une priorite invalide : l'analyse ne
 * peut trancher ni l'un ni l'autre, donc les places nomment leur forme
 * sans la restreindre.
 */
const IKEV1_GLOBAL_ARGUMENTS:
Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[] | null>> = {
  /*
   * La plage est DECLAREE et non annoncee par une alternative : une
   * place `REST` portant `<1-10000>` en etiquette annonce une borne
   * qu'elle n'applique pas, ce que le garde-fou
   * `probe-plage-annoncee-est-appliquee` interdit — et il avait raison,
   * `crypto isakmp policy 10001` etait accepte. IOS connait cette plage
   * a l'analyse et rend le caret.
   */
  'crypto isakmp policy': { name: 'priorite', type: 'INT',
    description: 'Priority of this IKE policy', range: [1, 10000] },
  'crypto isakmp identity': {
    name: 'forme', type: 'ENUM', description: 'Identity this peer announces',
    values: [
      { keyword: 'address', description: 'Use the interface address' },
      { keyword: 'hostname', description: 'Use the host name' },
      { keyword: 'dn', description: 'Use the distinguished name' },
    ],
  },
  'crypto isakmp invalid-spi-recovery': null,
  'crypto isakmp aggressive-mode disable': null,
  'crypto isakmp profile': { name: 'nom', type: 'WORD',
    description: 'Name of the ISAKMP profile' },
  'crypto keyring': { name: 'nom', type: 'WORD', description: 'Name of the keyring' },
  'crypto ipsec transform-set': { name: 'reste', type: 'REST',
    description: 'Name, then the transforms it carries' },
  'crypto ipsec profile': { name: 'nom', type: 'WORD',
    description: 'Name of the IPSec profile' },
  'crypto ipsec security-association lifetime seconds': {
    name: 'secondes', type: 'REST', description: 'Lifetime of a security association' },
  'crypto ipsec security-association lifetime kilobytes': {
    name: 'kilooctets', type: 'REST', description: 'Volume a security association carries' },
  'crypto ipsec security-association esn': null,
  /*
   * La place est EXIGEE : le gestionnaire refuse en dessous de trois
   * mots, et la place facultative que l'adaptateur pose par defaut
   * faisait annoncer `<cr>` par une commande que la meme machine
   * declare inutilisable seule.
   */
  'crypto ipsec security-policy': { name: 'reste', type: 'REST',
    description:
      'Name, PROTECT|BYPASS|DISCARD, in|out, then src/dst/proto selectors' },
  'crypto dynamic-map': { name: 'reste', type: 'REST',
    description: 'Name and sequence number' },
};

const KEY_PLACE: ArgumentSpec = {
  name: 'key', type: 'WORD', description: 'The pre-shared key itself',
};

const PEER_ADDRESS: ArgumentSpec = {
  name: 'address', type: 'IP_ADDR', description: 'Address of the peer',
};

const PEER_MASK: ArgumentSpec = {
  name: 'mask', type: 'SUBNET_MASK', optional: true, description: 'Mask of the peer network',
};

const PEER_HOSTNAME: ArgumentSpec = {
  name: 'hostname', type: 'WORD', description: 'Name of the peer',
  pattern: /^(?!\d+\.\d+\.\d+\.\d+$)\S+$/,
};

const DEFAULT_DPD_RETRY_SECONDS = 2;
export const IOS_DPD_RETRIES = 5;

interface KeyForm { readonly encoding?: '0' | '6'; readonly path: CommandSpec['path']; readonly description: string }

const KEY_FORMS: readonly KeyForm[] = [
  { path: [KEY_PLACE], description: 'Set IKE pre-shared key' },
  { encoding: '0', path: ['0', KEY_PLACE], description: 'Specifies an UNENCRYPTED password will follow' },
  { encoding: '6', path: ['6', KEY_PLACE], description: 'Specifies an ENCRYPTED password will follow' },
];

const secretOf = ({ encoding }: KeyForm, key: string): SharedSecret => (encoding === '6' ? { type: 6, cipher: key } : key);
const formId = ({ encoding }: KeyForm): string => (encoding === undefined ? '' : `-${encoding}`);

function isakmpKeySpecs(ctx: CiscoShellContext): CommandSpec[] {
  const base = { modes: ['config'], minPrivilege: 15 };
  const forget = (identity: string): string => { eng(ctx).removePreSharedKey(identity); return ''; };
  const withoutKey = (id: string, tail: CommandSpec['path'], identity: (args: Record<string, string>) => string): CommandSpec => ({
    ...base, id: `config-crypto-isakmp-key-${id}-only`, path: ['crypto', 'isakmp', 'key', ...tail],
    description: 'Remove IKE pre-shared key', existsOnlyNegated: true,
    run: () => '% Incomplete command.', undo: (_session, args) => forget(identity(args as Record<string, string>)),
  });
  return [
    ...KEY_FORMS.flatMap((form): CommandSpec[] => [
      {
        ...base, id: `config-crypto-isakmp-key-address${formId(form)}`,
        path: ['crypto', 'isakmp', 'key', ...form.path, 'address', PEER_ADDRESS, PEER_MASK],
        description: form.description, undoDescription: 'Remove IKE pre-shared key',
        run: (_session, { key, address, mask }) => {
          const secret = secretOf(form, key);
          eng(ctx).addPreSharedKey(address, secret, false, mask === undefined ? undefined : new SubnetMask(mask));
          return sealAlert(ctx.r(), secret);
        },
        undo: (_session, { address }) => forget(address),
      },
      {
        ...base, id: `config-crypto-isakmp-key-hostname${formId(form)}`,
        path: ['crypto', 'isakmp', 'key', ...form.path, 'hostname', PEER_HOSTNAME],
        description: form.description, undoDescription: 'Remove IKE pre-shared key',
        run: (_session, { key, hostname }) => {
          const secret = secretOf(form, key);
          eng(ctx).addPreSharedKey(hostname.toLowerCase(), secret, true);
          return sealAlert(ctx.r(), secret);
        },
        undo: (_session, { hostname }) => forget(hostname.toLowerCase()),
      },
    ]),
    withoutKey('address', ['address', PEER_ADDRESS], ({ address }) => address),
    withoutKey('hostname', ['hostname', PEER_HOSTNAME], ({ hostname }) => hostname.toLowerCase()),
  ];
}

function isakmpKeepaliveSpecs(ctx: CiscoShellContext): CommandSpec[] {
  const base = { modes: ['config'], minPrivilege: 15 };
  const interval: ArgumentSpec = {
    name: 'interval', type: 'INT', range: [10, 3600], description: 'Seconds between DPD messages',
  };
  const retries: ArgumentSpec = {
    name: 'retries', type: 'INT', range: [2, 60], description: 'Seconds between DPD retries',
  };
  const keepalive = (withRetries: boolean, mode: 'periodic' | 'on-demand' | undefined): CommandSpec => ({
    ...base, undoOmitsArguments: true,
    id: `config-crypto-isakmp-keepalive${withRetries ? '-retries' : ''}${mode ? `-${mode}` : ''}`,
    path: ['crypto', 'isakmp', 'keepalive', interval,
      ...(withRetries ? [retries] : []), ...(mode ? [mode] : [])],
    description: 'Configure IKE DPD keepalive', undoDescription: 'Disable IKE DPD',
    run: (_session, args) => {
      eng(ctx).setDPD(Number(args.interval), IOS_DPD_RETRIES, mode ?? 'on-demand',
        Number(args.retries ?? DEFAULT_DPD_RETRY_SECONDS));
      return '';
    },
    undo: () => {
      eng(ctx).clearDPD();
      return '';
    },
  });
  return [
    ...[false, true].flatMap((withRetries) =>
      [undefined, 'periodic', 'on-demand'].map((mode) =>
        keepalive(withRetries, mode as 'periodic' | 'on-demand' | undefined))),
    {
      ...base, id: 'config-crypto-logging-session',
      path: ['crypto', 'logging', 'session'],
      description: 'Generate a log message when a crypto session goes up or down',
      run: () => { eng(ctx).setSessionLogging(true); return ''; },
      undo: () => { eng(ctx).setSessionLogging(false); return ''; },
    },
    {
      ...base, id: 'config-crypto-isakmp-nat-keepalive',
      path: ['crypto', 'isakmp', 'nat', 'keepalive', {
        name: 'seconds', type: 'WORD', pattern: /^[1-9]\d{0,9}$/,
        description: 'Interval between NAT keepalives, in seconds',
        alternatives: [{ keyword: '<number>', description: 'Interval between NAT keepalives, in seconds' }],
        formsAreExhaustive: true,
      }],
      description: 'Configure NAT keepalive interval',
      run: (_session, args) => { eng(ctx).setNATKeepalive(Number(args.seconds)); return ''; },
    },
  ];
}

export function ipsecGlobalSpecs(ctx: CiscoShellContext): CommandSpec[] {
  return [...isakmpKeySpecs(ctx), ...isakmpKeepaliveSpecs(ctx), ...ipsecGlobalTrieSpecs(ctx)];
}

function ipsecGlobalTrieSpecs(ctx: CiscoShellContext): CommandSpec[] {
  return specsFromTrieRegistrations(
    (collector) => buildIPSecGlobalCommands(collector as unknown as CommandTrie, ctx),
    {
      modes: ['config'], minPrivilege: 15,
      undoFromNegatedPaths: true,
      argumentFor: (path) => IKEV1_GLOBAL_ARGUMENTS[path],
    },
  );
}

function declareTransformSet(
  ctx: CiscoShellContext, args: string[], entreDansLeMode: boolean,
): string {
  if (args.length < 2) return '% Incomplete command.';

  const transforms = normalizeTransforms(args.slice(1));
  const inconnu = transforms.find((t) => !isIosIpsecTransform(t));
  if (inconnu !== undefined) throw new CliInvalidInput({ token: inconnu.split(' ')[0] });

  eng(ctx).addTransformSet(args[0], transforms, 'tunnel');
  ctx.setSelectedTransformSet(args[0]);
  if (entreDansLeMode) ctx.setMode('config-tfset');
  return '';
}

export function buildIPSecGlobalCommands(trie: CommandTrie, ctx: CiscoShellContext): void {

  // ── crypto isakmp policy N ────────────────────────────────────────
  trie.registerGreedy('crypto isakmp policy', 'Define an IKE policy', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    const priority = parseInt(args[0], 10);
    if (isNaN(priority)) return '% Invalid priority.';
    eng(ctx).getOrCreateISAKMPPolicy(priority, 'rsa-sig');
    ctx.setSelectedISAKMPPriority(priority);
    ctx.setMode('config-isakmp');
    return '';
  });

  trie.register('crypto isakmp invalid-spi-recovery', 'Enable invalid SPI recovery', () => {
    eng(ctx).setInvalidSpiRecovery(true);
    return '';
  });
  trie.registerGreedy('crypto isakmp identity', 'Set IKE identity', (args) => {
    eng(ctx).setIsakmpIdentity(args.join(' ').toLowerCase());
    return '';
  });

  // ── no crypto isakmp policy N ────────────────────────────────────
  trie.registerGreedy('no crypto isakmp policy', 'Remove an IKE policy', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    const priority = parseInt(args[0], 10);
    if (isNaN(priority)) return '% Invalid priority.';
    eng(ctx).removeISAKMPPolicy(priority);
    return '';
  });

  // ── no crypto ipsec transform-set NAME ──────────────────────────
  trie.registerGreedy('no crypto ipsec transform-set', 'Remove IPSec transform set', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).removeTransformSet(args[0]);
    return '';
  });

  // ── no crypto dynamic-map NAME ──────────────────────────────────
  trie.registerGreedy('no crypto dynamic-map', 'Remove dynamic crypto map', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).removeDynamicCryptoMap(args[0]);
    return '';
  });

  // ── no crypto ipsec profile NAME ────────────────────────────────
  trie.registerGreedy('no crypto ipsec profile', 'Remove IPSec profile', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).removeIPSecProfile(args[0]);
    return '';
  });

  // ── crypto ipsec security-association lifetime seconds N ─────────
  trie.registerGreedy('crypto ipsec security-association lifetime seconds', 'Set global IPSec SA lifetime (seconds)', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    const n = parseInt(args[0], 10);
    if (isNaN(n) || n < 120 || n > 86400) return '% Invalid value. Range: 120-86400';
    eng(ctx).setGlobalSALifetime(n);
    return '';
  });

  // ── crypto ipsec security-association lifetime kilobytes N ──────
  trie.registerGreedy('crypto ipsec security-association lifetime kilobytes', 'Set global IPSec SA lifetime (KB)', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    const n = parseInt(args[0], 10);
    if (isNaN(n) || n < 1) return '% Invalid value.';
    eng(ctx).setGlobalSALifetimeKB(n);
    return '';
  });

  trie.register('crypto ipsec security-association esn', 'Enable Extended Sequence Numbers (64-bit)', () => {
    eng(ctx).setESN(true);
    return '';
  });

  trie.register('no crypto ipsec security-association esn', 'Disable Extended Sequence Numbers', () => {
    eng(ctx).setESN(false);
    return '';
  });

  trie.registerGreedy('crypto isakmp profile', 'Define an ISAKMP profile', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    const name = args[0];
    eng(ctx).getOrCreateISAKMPProfile(name);
    ctx.setSelectedISAKMPProfile(name);
    ctx.setMode('config-isakmp-profile');
    return '';
  });
  trie.registerGreedy('no crypto isakmp profile', 'Remove an ISAKMP profile', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).removeISAKMPProfile(args[0]);
    return '';
  });

  // ── crypto keyring NAME ───────────────────────────────────────────
  trie.registerGreedy('crypto keyring', 'Define an ISAKMP keyring', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    const name = args[0];
    eng(ctx).getOrCreateISAKMPKeyring(name);
    ctx.setSelectedISAKMPKeyring(name);
    ctx.setMode('config-keyring');
    return '';
  });
  trie.registerGreedy('no crypto keyring', 'Remove an ISAKMP keyring', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).removeISAKMPKeyring(args[0]);
    return '';
  });

  // ── crypto isakmp aggressive-mode ───────────────────────────────
  trie.register('crypto isakmp aggressive-mode disable', 'Disable Aggressive Mode', () => {
    eng(ctx).setAggressiveModeRefused(true);
    return '';
  });

  trie.register('no crypto isakmp aggressive-mode disable', 'Enable Aggressive Mode (default)', () => {
    eng(ctx).setAggressiveModeRefused(false);
    return '';
  });

  // ── crypto ipsec security-policy NAME action direction selectors ─────
  // RFC 4301 SPD configuration:
  //   crypto ipsec security-policy NAME PROTECT|BYPASS|DISCARD in|out [src SRC WILDCARD] [dst DST WILDCARD] [proto N]
  trie.registerGreedy('crypto ipsec security-policy', 'Define an IPSec security policy (SPD)', (args) => {
    if (args.length < 3) return '% Usage: crypto ipsec security-policy NAME PROTECT|BYPASS|DISCARD in|out [src IP WILDCARD] [dst IP WILDCARD] [proto N]';
    const name = args[0];
    const action = args[1].toUpperCase();
    if (action !== 'PROTECT' && action !== 'BYPASS' && action !== 'DISCARD') {
      return '% Invalid action. Use PROTECT, BYPASS, or DISCARD.';
    }
    const direction = args[2].toLowerCase();
    if (direction !== 'in' && direction !== 'out') {
      return '% Invalid direction. Use in or out.';
    }

    let srcAddress = '', srcWildcard = '', dstAddress = '', dstWildcard = '';
    let protocol = 0;
    let i = 3;
    while (i < args.length) {
      const kw = args[i].toLowerCase();
      if (kw === 'src' && args[i + 1]) {
        srcAddress = args[i + 1];
        srcWildcard = args[i + 2] || '0.0.0.0';
        i += 3;
      } else if (kw === 'dst' && args[i + 1]) {
        dstAddress = args[i + 1];
        dstWildcard = args[i + 2] || '0.0.0.0';
        i += 3;
      } else if (kw === 'proto' && args[i + 1]) {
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

  // ── no crypto ipsec security-policy NAME ──────────────────────────
  trie.registerGreedy('no crypto ipsec security-policy', 'Remove an IPSec security policy', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).removeSecurityPolicyByName(args[0]);
    return '';
  });

  // ── crypto ipsec transform-set NAME transforms... ─────────────────
  // Syntax: crypto ipsec transform-set MYTS esp-aes esp-sha-hmac
  //    OR:  crypto ipsec transform-set MYTS esp-aes 256 esp-sha256-hmac
  trie.registerGreedy('crypto ipsec transform-set', 'Define an IPSec transform set',
    (args) => declareTransformSet(ctx, args, true));

  // ── crypto dynamic-map NAME SEQ ───────────────────────────────────
  trie.registerGreedy('crypto dynamic-map', 'Define a dynamic crypto map', (args) => {
    if (args.length < 2) return '% Incomplete command.';
    const dynName = args[0];
    const seq     = parseInt(args[1], 10);
    if (isNaN(seq)) return '% Invalid sequence number.';
    eng(ctx).getOrCreateDynamicMapEntry(dynName, seq);
    ctx.setSelectedCryptoMap(dynName);
    ctx.setSelectedCryptoMapSeq(seq);
    ctx.setSelectedCryptoMapIsDynamic(true);
    ctx.setMode('config-crypto-map');
    return '';
  });

  // ── crypto ipsec profile NAME ─────────────────────────────────────
  trie.registerGreedy('crypto ipsec profile', 'Define an IPSec profile (for GRE)', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    const name = args[0];
    eng(ctx).getOrCreateIPSecProfile(name);
    ctx.setSelectedIPSecProfile(name);
    ctx.setMode('config-ipsec-profile');
    return '';
  });
}

// ─── config-isakmp sub-mode ───────────────────────────────────────────

export function buildISAKMPPolicyCommands(trie: CommandTrie, ctx: CiscoShellContext): void {

  trie.registerGreedy('hash', 'Set hash algorithm', (args) => {
    const p = ctx.getSelectedISAKMPPriority();
    if (p === null) return '% No policy selected';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(p);
    policy.hash = args[0]?.toLowerCase() || 'sha';
    return '';
  });

  trie.registerGreedy('authentication', 'Set authentication method', (args) => {
    const p = ctx.getSelectedISAKMPPriority();
    if (p === null) return '% No policy selected';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(p);
    policy.auth = args[0]?.toLowerCase() || 'pre-share';
    return '';
  });

  trie.registerGreedy('group', 'Set DH group', (args) => {
    const p = ctx.getSelectedISAKMPPriority();
    if (p === null) return '% No policy selected';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(p);
    policy.group = parseInt(args[0] ?? '1', 10);
    return '';
  });

  trie.registerGreedy('lifetime', 'Set SA lifetime (seconds)', (args) => {
    const p = ctx.getSelectedISAKMPPriority();
    if (p === null) return '% No policy selected';
    const policy = eng(ctx).getOrCreateISAKMPPolicy(p);
    policy.lifetime = parseInt(args[0] ?? '86400', 10);
    return '';
  });
}

export function buildISAKMPProfileCommands(trie: CommandTrie, ctx: CiscoShellContext): void {
  const profile = () => {
    const name = ctx.getSelectedISAKMPProfile();
    if (!name) return null;
    return eng(ctx).getOrCreateISAKMPProfile(name);
  };
  trie.registerGreedy('keyring', 'Reference a keyring', (args) => {
    const p = profile(); if (!p) return '';
    p.keyring = args[0] ?? 'default';
    return '';
  });
  trie.registerGreedy('match identity address', 'Match peer identity by address', (args) => {
    const p = profile(); if (!p) return '';
    p.matchAddress = args[0];
    if (args[1]) p.matchAddressMask = args[1];
    return '';
  });
  trie.registerGreedy('match identity hostname', 'Match peer identity by hostname', (args) => {
    const p = profile(); if (!p) return '';
    p.matchHostname = args[0];
    return '';
  });
  trie.registerGreedy('self-identity', 'Set local IKE identity', (args) => {
    const p = profile(); if (!p) return '';
    p.selfIdentity = args.join(' ');
    return '';
  });
  trie.registerGreedy('vrf', 'Bind to a VRF', (args) => {
    const p = profile(); if (!p) return '';
    p.vrf = args[0];
    return '';
  });
}

// ─── config-keyring sub-mode ──────────────────────────────────────────

// ─── config-tfset sub-mode ────────────────────────────────────────────

export function buildTransformSetCommands(trie: CommandTrie, ctx: CiscoShellContext): void {

  trie.registerGreedy('mode', 'Set IPSec mode (tunnel or transport)', (args) => {
    const ts = ctx.getSelectedTransformSet();
    if (!ts) return '% No transform set selected';
    const mode = args[0]?.toLowerCase();
    if (mode === 'tunnel' || mode === 'transport') {
      eng(ctx).setTransformSetMode(ts, mode);
    } else {
      return '% Invalid mode. Use tunnel or transport.';
    }
    return '';
  });

  trie.registerGreedy('crypto ipsec transform-set', 'Define an IPSec transform set',
    (args) => declareTransformSet(ctx, args, false));
  trie.registerGreedy('crypto ipsec security-association lifetime seconds', 'Global SA lifetime (seconds)', (args) => {
    const n = parseInt(args[0] ?? '', 10);
    if (Number.isFinite(n)) eng(ctx).setGlobalSALifetime(n);
    return '';
  });
  trie.registerGreedy('crypto ipsec security-association lifetime kilobytes', 'Global SA lifetime (KB)', (args) => {
    const n = parseInt(args[0] ?? '', 10);
    if (Number.isFinite(n)) eng(ctx).setGlobalSALifetimeKB(n);
    return '';
  });
  trie.registerGreedy('crypto ipsec profile', 'Enter IPSec profile config', (args) => {
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).getOrCreateIPSecProfile(args[0]);
    ctx.setSelectedIPSecProfile(args[0]);
    ctx.setMode('config-ipsec-profile' as any);
    return '';
  });
}

// ─── config-crypto-map sub-mode ──────────────────────────────────────

export function buildCryptoMapEntryCommands(trie: CommandTrie, ctx: CiscoShellContext): void {
  trie.registerGreedy('description', 'Crypto map entry description', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return '% No crypto map selected';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq) as unknown as Record<string, unknown>;
    entry.description = args.join(' ');
    return '';
  });
  trie.register('reverse-route', 'Add static routes for protected networks', () => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return '% No crypto map selected';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq) as unknown as Record<string, unknown>;
    entry.reverseRoute = true;
    return '';
  });

  trie.registerGreedy('set peer', 'Set crypto map peer', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return '% No crypto map selected';
    if (ctx.getSelectedCryptoMapIsDynamic()) return '% Dynamic maps do not have static peers';
    const filtered = args.filter(a => a && a !== 'default' && a.toLowerCase() !== 'dynamic');
    if (filtered.length === 1 && !isIPv4Literal(filtered[0])) {
      const err = eng(ctx).setDdnsPeer(mapName, seq, filtered[0]);
      return err ? `% ${err}` : '';
    }
    const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq);
    entry.peerHostname = undefined;
    entry.peers = filtered;
    return '';
  });

  trie.registerGreedy('set transform-set', 'Set transform set', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return '% No crypto map selected';
    if (ctx.getSelectedCryptoMapIsDynamic()) {
      const e = eng(ctx).getOrCreateDynamicMapEntry(mapName, seq);
      e.transformSets = args;
    } else {
      const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq);
      entry.transformSets = args;
    }
    return '';
  });

  trie.registerGreedy('match address', 'Set ACL for crypto map', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return '% No crypto map selected';
    if (ctx.getSelectedCryptoMapIsDynamic()) {
      const e = eng(ctx).getOrCreateDynamicMapEntry(mapName, seq);
      e.aclName = args[0] || '';
    } else {
      const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq);
      entry.aclName = args[0] || '';
    }
    return '';
  });

  trie.registerGreedy('set pfs', 'Set Perfect Forward Secrecy group', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return '% No crypto map selected';
    const groupStr = args[0]?.toLowerCase() || '';
    if (ctx.getSelectedCryptoMapIsDynamic()) {
      const e = eng(ctx).getOrCreateDynamicMapEntry(mapName, seq);
      e.pfsGroup = groupStr;
    } else {
      const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq);
      entry.pfsGroup = groupStr;
    }
    return '';
  });

  trie.registerGreedy('set security-association lifetime seconds', 'Set SA lifetime', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return '% No crypto map selected';
    const seconds = parseInt(args[0] ?? '3600', 10);
    if (!ctx.getSelectedCryptoMapIsDynamic()) {
      const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq);
      entry.saLifetimeSeconds = seconds;
    }
    return '';
  });

  const selectedEntry = (): { transformSets: string[]; aclName?: string; pfsGroup?: string; saLifetimeSeconds?: number; saLifetimeKilobytes?: number; peers: string[]; peerHostname?: string } | null => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null) return null;
    return ctx.getSelectedCryptoMapIsDynamic()
      ? eng(ctx).getOrCreateDynamicMapEntry(mapName, seq) as never
      : eng(ctx).getOrCreateCryptoMapEntry(mapName, seq) as never;
  };

  trie.registerGreedy('no set transform-set', 'Remove transform sets', (args) => {
    const entry = selectedEntry(); if (!entry) return '% No crypto map selected';
    entry.transformSets = args.length === 0 ? [] : entry.transformSets.filter((name) => !args.includes(name));
    return '';
  });

  trie.registerGreedy('no match address', 'Remove the crypto ACL', () => {
    const entry = selectedEntry(); if (!entry) return '% No crypto map selected';
    entry.aclName = '';
    return '';
  });

  trie.registerGreedy('set security-association lifetime kilobytes', 'Set the traffic volume an SA may protect', (args) => {
    const entry = selectedEntry(); if (!entry) return '% No crypto map selected';
    entry.saLifetimeKilobytes = Number(args[0]);
    return '';
  });

  trie.registerGreedy('no set security-association lifetime kilobytes', 'Restore the default SA volume', () => {
    const entry = selectedEntry(); if (!entry) return '% No crypto map selected';
    entry.saLifetimeKilobytes = undefined;
    return '';
  });

  trie.registerGreedy('no set security-association lifetime seconds', 'Restore the default SA lifetime', () => {
    const entry = selectedEntry(); if (!entry) return '% No crypto map selected';
    entry.saLifetimeSeconds = undefined;
    return '';
  });

  trie.registerGreedy('no set pfs', 'Remove PFS', () => {
    const entry = selectedEntry(); if (!entry) return '% No crypto map selected';
    entry.pfsGroup = '';
    return '';
  });

  trie.registerGreedy('no set peer', 'Remove peers', (args) => {
    const entry = selectedEntry(); if (!entry) return '% No crypto map selected';
    const named = args.filter((a) => a && a !== 'default' && a.toLowerCase() !== 'dynamic');
    entry.peers = named.length === 0 ? [] : entry.peers.filter((peer) => !named.includes(peer));
    if (named.length === 0) entry.peerHostname = undefined;
    return '';
  });

  trie.registerGreedy('set ikev2-profile', 'Associate IKEv2 profile', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null || ctx.getSelectedCryptoMapIsDynamic()) return '';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq);
    entry.ikev2ProfileName = args[0] || '';
    return '';
  });

  trie.registerGreedy('set isakmp-profile', 'Associate ISAKMP profile', (args) => {
    const mapName = ctx.getSelectedCryptoMap();
    const seq     = ctx.getSelectedCryptoMapSeq();
    if (!mapName || seq === null || ctx.getSelectedCryptoMapIsDynamic()) return '';
    const entry = eng(ctx).getOrCreateCryptoMapEntry(mapName, seq);
    entry.isakmpProfileName = args[0] || '';
    return '';
  });
}

// ─── config-ipsec-profile sub-mode ───────────────────────────────────

export function buildIPSecProfileCommands(trie: CommandTrie, ctx: CiscoShellContext): void {

  trie.registerGreedy('set transform-set', 'Set transform set for IPSec profile', (args) => {
    const name = ctx.getSelectedIPSecProfile();
    if (!name) return '% No IPSec profile selected';
    const profile = eng(ctx).getOrCreateIPSecProfile(name);
    profile.transformSetName = args[0] || '';
    return '';
  });

  trie.registerGreedy('set security-association lifetime seconds', 'Set SA lifetime', (args) => {
    const name = ctx.getSelectedIPSecProfile();
    if (!name) return '% No IPSec profile selected';
    const profile = eng(ctx).getOrCreateIPSecProfile(name);
    profile.saLifetimeSeconds = parseInt(args[0] ?? '3600', 10);
    return '';
  });
  trie.registerGreedy('set pfs', 'Set Perfect Forward Secrecy group', (args) => {
    const name = ctx.getSelectedIPSecProfile();
    if (!name) return '% No IPSec profile selected';
    const profile = eng(ctx).getOrCreateIPSecProfile(name) as any;
    profile.pfsGroup = args[0]?.toLowerCase() || 'group14';
    return '';
  });
  trie.registerGreedy('set ikev2-profile', 'Associate IKEv2 profile', (args) => {
    const name = ctx.getSelectedIPSecProfile();
    if (!name) return '% No IPSec profile selected';
    eng(ctx).getOrCreateIPSecProfile(name).ikev2Profile = args[0];
    return '';
  });
  trie.registerGreedy('set security-association lifetime kilobytes', 'Set SA lifetime KB', (args) => {
    const name = ctx.getSelectedIPSecProfile();
    if (!name) return '% No IPSec profile selected';
    const profile = eng(ctx).getOrCreateIPSecProfile(name);
    profile.saLifetimeKilobytes = Number(args[0]);
    return '';
  });
}

// ─── Interface config mode: crypto map + tunnel protection ───────────

export function ipsecInterfaceSpecs(ctx: CiscoShellContext): CommandSpec[] {
  return specsFromTrieRegistrations(
    (collector) => buildIPSecIfCommands(collector as unknown as CommandTrie, ctx),
    {
      modes: MODES_INTERFACE, minPrivilege: 15,
      undoFromNegatedPaths: true,
      argumentFor: (path) => path === 'crypto map'
        ? { name: 'carte', type: 'WORD', description: 'Name of the crypto map' } : null,
    },
  );
}

export function buildIPSecIfCommands(trie: CommandTrie, ctx: CiscoShellContext): void {

  trie.registerGreedy('crypto map', 'Apply crypto map to interface', (args) => {
    const iface = ctx.getSelectedInterface();
    if (!iface) return '% No interface selected';
    if (args.length < 1) return '% Incomplete command.';
    eng(ctx).applyCryptoMapToInterface(iface, args[0]);
    return '';
  });

  trie.register('no crypto map', 'Remove crypto map from interface', () => {
    const iface = ctx.getSelectedInterface();
    if (!iface) return '% No interface selected';
    eng(ctx).removeCryptoMapFromInterface(iface);
    return '';
  });

  // tunnel protection ipsec profile NAME [shared]

}

// ─── Privileged mode: clear crypto commands ──────────────────────────

export function buildIPSecPrivilegedCommands(trie: CommandTrie, ctx: CiscoShellContext): void {





  // ── debug crypto commands ─────────────────────────────────────────
  const debugSvc = () => ctx.r().getDebugService();
  const engineFor = () => (ctx.r() as any)._getOrCreateIPSecEngine();

  for (const [verb, kind, category] of [
    ['isakmp', 'isakmp', 'crypto.isakmp'],
    ['ipsec', 'ipsec', 'crypto.ipsec'],
    ['ikev2', 'ikev2', 'crypto.ikev2'],
  ] as const) {
    trie.registerGreedy(`debug crypto ${verb}`, `Enable ${verb.toUpperCase()} debug output`, (args) => {
      const detail = /^detail$/i.test(args.join(' ').trim());
      engineFor().setDebug(kind, true);
      engineFor().setDebugDetail?.(kind, detail);
      return detail ? debugSvc().enable(category, 'detail') : debugSvc().enable(category);
    }, ['detail']);
    trie.registerGreedy(`no debug crypto ${verb}`, `Disable ${verb.toUpperCase()} debug output`, () => {
      (ctx.r() as any)._getIPSecEngineInternal()?.setDebug(kind, false);
      return debugSvc().disable(category);
    }, ['detail']);
  }

  // ── show crypto engine ─────────────────────────────────────────────
  trie.register('show crypto engine brief', 'Display crypto engine information', () => {
    const engine = (ctx.r() as any)._getIPSecEngineInternal();
    if (!engine) return 'IPSec not configured.';
    return engine.showCryptoEngineBrief();
  });

  trie.register('show crypto engine configuration', 'Display crypto engine config', () => {
    const engine = (ctx.r() as any)._getIPSecEngineInternal();
    if (!engine) return 'IPSec not configured.';
    return engine.showCryptoEngineConfiguration();
  });
}

// ─── Normalise transform names (handle "aes 256" split across args) ──

export function normalizeTransforms(args: string[]): string[] {
  const transforms: string[] = [];
  let i = 0;
  while (i < args.length) {
    const t = args[i].toLowerCase();
    // Handle "esp-aes 256", "esp-aes 192", "esp-gcm 256", "ah-sha256-hmac" etc.
    if ((t === 'esp-aes' || t === 'esp-gcm') && args[i + 1] && /^\d+$/.test(args[i + 1])) {
      transforms.push(`${t} ${args[i + 1]}`);
      i += 2;
    } else {
      transforms.push(t);
      i++;
    }
  }
  return transforms;
}

const CRYPTO_ENUM = (
  name: string, description: string,
  valeurs: ReadonlyArray<readonly [string, string]>,
): ArgumentSpec => ({
  name, type: 'ENUM', description,
  values: valeurs.map(([keyword, texte]) => ({ keyword, description: texte })),
});

const ISAKMP_ARGUMENTS:
Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[] | null>> = {
  hash: CRYPTO_ENUM('condense', 'Hash algorithm', [
    ['md5', 'Message Digest 5'],
    ['sha', 'Secure Hash Standard'],
    ['sha256', 'Secure Hash Standard 2 (256 bit)'],
    ['sha384', 'Secure Hash Standard 2 (384 bit)'],
    ['sha512', 'Secure Hash Standard 2 (512 bit)'],
  ]),
  authentication: CRYPTO_ENUM('methode', 'Authentication method', [
    ['pre-share', 'Pre-Shared Key'],
    ['rsa-encr', 'Rivest-Shamir-Adleman Encryption'],
    ['rsa-sig', 'Rivest-Shamir-Adleman Signature'],
  ]),
  group: CRYPTO_ENUM('groupe', 'Diffie-Hellman group', [
    ['1', 'Diffie-Hellman group 1 (768 bit)'],
    ['2', 'Diffie-Hellman group 2 (1024 bit)'],
    ['5', 'Diffie-Hellman group 5 (1536 bit)'],
    ['14', 'Diffie-Hellman group 14 (2048 bit)'],
    ['15', 'Diffie-Hellman group 15 (3072 bit)'],
    ['16', 'Diffie-Hellman group 16 (4096 bit)'],
    ['19', 'Diffie-Hellman group 19 (256 bit ECP)'],
    ['20', 'Diffie-Hellman group 20 (384 bit ECP)'],
    ['21', 'Diffie-Hellman group 21 (521 bit ECP)'],
    ['24', 'Diffie-Hellman group 24 (2048 bit, 256 bit subgroup)'],
  ]),
  lifetime: {
    name: 'secondes', type: 'INT', range: [60, 86400],
    description: 'Security association lifetime in seconds',
  },
};

const GROUPE_PFS = CRYPTO_ENUM('groupe', 'Diffie-Hellman group', [
  ['group1', 'Diffie-Hellman group 1 (768 bit)'],
  ['group2', 'Diffie-Hellman group 2 (1024 bit)'],
  ['group5', 'Diffie-Hellman group 5 (1536 bit)'],
  ['group14', 'Diffie-Hellman group 14 (2048 bit)'],
  ['group15', 'Diffie-Hellman group 15 (3072 bit)'],
  ['group16', 'Diffie-Hellman group 16 (4096 bit)'],
  ['group19', 'Diffie-Hellman group 19 (256 bit ECP)'],
  ['group20', 'Diffie-Hellman group 20 (384 bit ECP)'],
  ['group21', 'Diffie-Hellman group 21 (521 bit ECP)'],
  ['group24', 'Diffie-Hellman group 24 (2048 bit, 256 bit subgroup)'],
]);

const NOM_JEU: ArgumentSpec = {
  name: 'nom', type: 'WORD', description: 'Name of the transform set',
};

const DUREE_SA: ArgumentSpec = {
  name: 'secondes', type: 'INT', range: [120, 86400],
  description: 'Security association duration in seconds',
};

const VOLUME_SA: ArgumentSpec = {
  name: 'kilooctets', type: 'INT', description: 'Security association duration in kilobytes of traffic',
};

const TFSET_ARGUMENTS:
Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[] | null>> = {
  mode: CRYPTO_ENUM('encapsulation', 'IPSec encapsulation mode', [
    ['transport', 'Transport mode'],
    ['tunnel', 'Tunnel mode'],
  ]),
  'crypto ipsec profile': {
    name: 'nom', type: 'WORD', description: 'Name of the IPSec profile',
  },
  'crypto ipsec transform-set': [
    { name: 'nom', type: 'WORD', description: 'Name of the transform set' },
    { name: 'transformations', type: 'REST', description: 'Transforms to apply' },
  ],
  'crypto ipsec security-association lifetime seconds': DUREE_SA,
  'crypto ipsec security-association lifetime kilobytes': VOLUME_SA,
};

const IPSEC_PROFILE_ARGUMENTS:
Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[] | null>> = {
  'set transform-set': NOM_JEU,
  'set pfs': GROUPE_PFS,
  'set security-association lifetime seconds': DUREE_SA,
  'set security-association lifetime kilobytes': VOLUME_SA,
  'set ikev2-profile': {
    name: 'nom', type: 'WORD', description: 'Name of the IKEv2 profile',
  },
};

const ISAKMP_PROFILE_ARGUMENTS:
Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[] | null>> = {
  keyring: { name: 'nom', type: 'WORD', description: 'Name of the keyring' },
  'match identity address': [
    { name: 'adresse', type: 'IP_ADDR', description: 'Address of the peer' },
    { name: 'masque', type: 'SUBNET_MASK', optional: true, description: 'Mask of the peer address' },
  ],
  'match identity hostname': {
    name: 'hote', type: 'WORD', description: 'Hostname of the peer',
  },
  'self-identity': [CRYPTO_ENUM('identite', 'Local IKE identity', [
    ['address', 'Use the interface address as the identity'],
    ['dn', 'Use the certificate distinguished name'],
    ['fqdn', 'Use the fully qualified domain name'],
    ['user-fqdn', 'Use a user fully qualified domain name'],
  ]), { name: 'nom', type: 'REST', optional: true, values: [], description: '' }],
  vrf: { name: 'nom', type: 'WORD', description: 'Name of the VRF' },
};

const CRYPTO_MAP_ARGUMENTS:
Readonly<Record<string, ArgumentSpec | readonly ArgumentSpec[] | null>> = {
  description: {
    name: 'texte', type: 'REST', literal: 'LINE',
    description: 'Up to 80 characters describing this entry',
  },
  'match address': {
    name: 'liste', type: 'WORD',
    description: 'Access list name',
    alternatives: [
      { keyword: '<100-199>', description: 'IP extended access list number' },
    ],
  },
  'set peer': [{
    name: 'pair', type: 'WORD', description: 'Hostname of the peer',
    alternatives: [{ keyword: 'A.B.C.D', description: 'IP address of the peer' }],
  }, { name: 'options', type: 'REST', optional: true, values: [], description: '' }],
  'set transform-set': [NOM_JEU,
    { name: 'autres', type: 'REST', optional: true, values: [], description: '' }],
  'set pfs': GROUPE_PFS,
  'set security-association lifetime seconds': DUREE_SA,
  'set security-association lifetime kilobytes': VOLUME_SA,
  'set ikev2-profile': {
    name: 'nom', type: 'WORD', description: 'Name of the IKEv2 profile',
  },
  'set isakmp-profile': {
    name: 'nom', type: 'WORD', description: 'Name of the ISAKMP profile',
  },
};

function isakmpEncryptionSpecs(ctx: CiscoShellContext): CommandSpec[] {
  const base = { modes: ['config-isakmp'], minPrivilege: 15 };
  const apply = (value: string): string => {
    const priority = ctx.getSelectedISAKMPPriority();
    if (priority === null) return '% No policy selected';
    eng(ctx).getOrCreateISAKMPPolicy(priority).encryption = value;
    return '';
  };
  return [
    {
      ...base, id: 'isakmp-encryption-3des', path: ['encryption', '3des'],
      description: 'Three key triple DES', run: () => apply('3des'),
    },
    {
      ...base, id: 'isakmp-encryption-des', path: ['encryption', 'des'],
      description: 'DES - Data Encryption Standard (56 bit keys)', run: () => apply('des'),
    },
    {
      ...base, id: 'isakmp-encryption-aes',
      path: ['encryption', 'aes', {
        name: 'size', type: 'ENUM', optional: true, description: 'Key size',
        values: [
          { keyword: '128', description: 'Key size 128' },
          { keyword: '192', description: 'Key size 192' },
          { keyword: '256', description: 'Key size 256' },
        ],
      }],
      description: 'AES - Advanced Encryption Standard',
      run: (_session, args) => apply(args.size ? `aes ${args.size}` : 'aes'),
    },
  ];
}

export function isakmpPolicySpecs(ctx: CiscoShellContext): CommandSpec[] {
  return [...isakmpEncryptionSpecs(ctx), ...isakmpPolicyTrieSpecs(ctx)];
}

function isakmpPolicyTrieSpecs(ctx: CiscoShellContext): CommandSpec[] {
  return specsFromTrieRegistrations(
    (collector) =>
      buildISAKMPPolicyCommands(collector as unknown as CommandTrie, ctx),
    {
      modes: ['config-isakmp'], minPrivilege: 15,
      argumentFor: (path) => ISAKMP_ARGUMENTS[path],
    },
  );
}

export function isakmpProfileSpecs(ctx: CiscoShellContext): CommandSpec[] {
  return specsFromTrieRegistrations(
    (collector) =>
      buildISAKMPProfileCommands(collector as unknown as CommandTrie, ctx),
    {
      modes: ['config-isakmp-profile'], minPrivilege: 15,
      argumentFor: (path) => ISAKMP_PROFILE_ARGUMENTS[path],
    },
  );
}

export function isakmpKeyringSpecs(ctx: CiscoShellContext): CommandSpec[] {
  const keyring = (): IsakmpKeyTable | undefined => {
    const name = ctx.getSelectedISAKMPKeyring();
    return name ? eng(ctx).getOrCreateISAKMPKeyring(name).peers : undefined;
  };
  const peers = [
    { kind: 'address', path: ['address', PEER_ADDRESS], description: 'Identify the peer by address' },
    { kind: 'network', path: ['address', PEER_ADDRESS, { ...PEER_MASK, optional: false }], description: 'Identify the peers of a network' },
    { kind: 'hostname', path: ['hostname', PEER_HOSTNAME], description: 'Identify the peer by host name' },
  ];
  return peers.flatMap((peer) => KEY_FORMS.map((form): CommandSpec => ({
    modes: ['config-keyring'], minPrivilege: 15, id: `config-keyring-pre-shared-key-${peer.kind}${formId(form)}`,
    path: ['pre-shared-key', ...peer.path, 'key', ...form.path], description: form.encoding === undefined ? peer.description : form.description,
    undoDescription: 'Remove the pre-shared key',
    run: (_session, { address, mask, hostname, key }) => {
      const secret = secretOf(form, key);
      keyring()?.set({
        identity: hostname?.toLowerCase() ?? address, byHostname: hostname !== undefined, mask: mask === undefined ? undefined : new SubnetMask(mask), key: secret,
      });
      return sealAlert(ctx.r(), secret);
    },
    undo: (_session, { address, hostname }) => { keyring()?.remove(hostname?.toLowerCase() ?? address); return ''; },
  })));
}

export function transformSetSpecs(ctx: CiscoShellContext): CommandSpec[] {
  return specsFromTrieRegistrations(
    (collector) =>
      buildTransformSetCommands(collector as unknown as CommandTrie, ctx),
    {
      modes: ['config-tfset'], minPrivilege: 15,
      argumentFor: (path) => TFSET_ARGUMENTS[path],
    },
  );
}

export function cryptoMapEntrySpecs(ctx: CiscoShellContext): CommandSpec[] {
  return specsFromTrieRegistrations(
    (collector) =>
      buildCryptoMapEntryCommands(collector as unknown as CommandTrie, ctx),
    {
      modes: ['config-crypto-map'], minPrivilege: 15,
      undoFromNegatedPaths: true,
      argumentFor: (path) => CRYPTO_MAP_ARGUMENTS[path],
    },
  );
}

export function ipsecProfileSpecs(ctx: CiscoShellContext): CommandSpec[] {
  return specsFromTrieRegistrations(
    (collector) =>
      buildIPSecProfileCommands(collector as unknown as CommandTrie, ctx),
    {
      modes: ['config-ipsec-profile'], minPrivilege: 15,
      argumentFor: (path) => IPSEC_PROFILE_ARGUMENTS[path],
    },
  );
}
