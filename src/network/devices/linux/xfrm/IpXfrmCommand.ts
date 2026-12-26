import type { IPAddress } from '../../../core/types';
import { resolveAlgorithms, type RequestedAlgorithms } from './XfrmAlgorithms';
import {
  duplicateArgument, invalidArgument, kernelRefusal, keyMaterial, missingArgument,
  XfrmArguments, XfrmCommandError, type XfrmId, type XfrmProtocolNames,
} from './XfrmArguments';
import type { XfrmDatabase, XfrmFault } from './XfrmDatabase';
import { parseXfrmMonitor } from './XfrmMonitor';
import { sadCountText, spdCountText, xfrmPolicyText, xfrmStateText, type XfrmPrintOptions } from './XfrmFormat';
import {
  ANY_ADDRESS, ANY_SELECTOR, NO_LIMITS, sameSelector,
  type XfrmDirection, type XfrmEncapsulation, type XfrmPolicy, type XfrmPolicyFlags, type XfrmSelector, type XfrmState, type XfrmStateFlag, type XfrmTemplate,
} from './XfrmTypes';

export interface IpXfrmContext {
  readonly database: XfrmDatabase;
  readonly names: XfrmProtocolNames;
  hasDevice(name: string): boolean;
  clockText(epochMs: number): string;
}

export interface IpXfrmOptions {
  readonly stats: boolean;
  readonly oneline: boolean;
}

export interface IpXfrmResult {
  readonly output: string;
  readonly exitCode: number;
}

const FAULT_TEXT: Readonly<Record<XfrmFault, string>> = Object.freeze({
  EEXIST: 'File exists', ESRCH: 'No such process', ENOENT: 'No such file or directory', EINVAL: 'Invalid argument',
});
const REPLAY_WINDOW_MAX = 4096;
const XFRM_USAGE = 'Usage: ip xfrm XFRM-OBJECT { COMMAND | help }\nwhere  XFRM-OBJECT := state | policy | monitor';

const LIMIT_USAGE = [
  'LIMIT-LIST := [ LIMIT-LIST ] limit LIMIT',
  'LIMIT := { time-soft | time-hard | time-use-soft | time-use-hard } SECONDS |',
  '         { byte-soft | byte-hard } SIZE | { packet-soft | packet-hard } COUNT',
];
const UPSPEC_USAGE = [
  'UPSPEC := proto { { tcp | udp | sctp | dccp } [ sport PORT ] [ dport PORT ] |',
  '                  { icmp | ipv6-icmp | mobility-header } [ type NUMBER ] [ code NUMBER ] |',
  '                  gre [ key { DOTTED-QUAD | NUMBER } ] | PROTO }',
];

const STATE_USAGE = [
  'Usage: ip xfrm state { add | update } ID [ ALGO-LIST ] [ mode MODE ]',
  '        [ mark MARK [ mask MASK ] ] [ reqid REQID ] [ seq SEQ ]',
  '        [ replay-window SIZE ] [ replay-seq SEQ ] [ replay-oseq SEQ ]',
  '        [ replay-seq-hi SEQ ] [ replay-oseq-hi SEQ ]',
  '        [ flag FLAG-LIST ] [ sel SELECTOR ] [ LIMIT-LIST ] [ encap ENCAP ]',
  '        [ coa ADDR[/PLEN] ] [ ctx CTX ] [ extra-flag EXTRA-FLAG-LIST ]',
  '        [ offload [dev DEV] dir DIR ]',
  '        [ output-mark OUTPUT-MARK [ mask MASK ] ]',
  '        [ if_id IF_ID ] [ tfcpad LENGTH ]',
  'Usage: ip xfrm state allocspi ID [ mode MODE ] [ mark MARK [ mask MASK ] ]',
  '        [ reqid REQID ] [ seq SEQ ] [ min SPI max SPI ]',
  'Usage: ip xfrm state { delete | get } ID [ mark MARK [ mask MASK ] ]',
  'Usage: ip xfrm state deleteall [ ID ] [ mode MODE ] [ reqid REQID ]',
  '        [ flag FLAG-LIST ]',
  'Usage: ip xfrm state list [ nokeys ] [ ID ] [ mode MODE ] [ reqid REQID ]',
  '        [ flag FLAG-LIST ]',
  'Usage: ip xfrm state flush [ proto XFRM-PROTO ]',
  'Usage: ip xfrm state count',
  'ID := [ src ADDR ] [ dst ADDR ] [ proto XFRM-PROTO ] [ spi SPI ]',
  'XFRM-PROTO := esp | ah | comp | route2 | hao',
  'ALGO-LIST := [ ALGO-LIST ] ALGO',
  'ALGO := { enc | auth } ALGO-NAME ALGO-KEYMAT |',
  '        auth-trunc ALGO-NAME ALGO-KEYMAT ALGO-TRUNC-LEN |',
  '        aead ALGO-NAME ALGO-KEYMAT ALGO-ICV-LEN |',
  '        comp ALGO-NAME',
  'MODE := transport | tunnel | beet | ro | in_trigger',
  'FLAG-LIST := [ FLAG-LIST ] FLAG',
  'FLAG := noecn | decap-dscp | nopmtudisc | wildrecv | icmp | af-unspec | align4 | esn',
  'EXTRA-FLAG-LIST := [ EXTRA-FLAG-LIST ] EXTRA-FLAG',
  'EXTRA-FLAG := dont-encap-dscp | oseq-may-wrap',
  'SELECTOR := [ src ADDR[/PLEN] ] [ dst ADDR[/PLEN] ] [ dev DEV ] [ UPSPEC ]',
  ...UPSPEC_USAGE,
  ...LIMIT_USAGE,
  'ENCAP := { espinudp | espinudp-nonike | espintcp } SPORT DPORT OADDR',
  'DIR := in | out',
].join('\n');

const POLICY_USAGE = [
  'Usage: ip xfrm policy { add | update } SELECTOR dir DIR [ ctx CTX ]',
  '\t[ mark MARK [ mask MASK ] ] [ index INDEX ] [ ptype PTYPE ]',
  '\t[ action ACTION ] [ priority PRIORITY ] [ flag FLAG-LIST ]',
  '\t[ if_id IF_ID ] [ LIMIT-LIST ] [ TMPL-LIST ]',
  'Usage: ip xfrm policy { delete | get } { SELECTOR | index INDEX } dir DIR',
  '\t[ ctx CTX ] [ mark MARK [ mask MASK ] ] [ ptype PTYPE ]',
  '\t[ if_id IF_ID ]',
  'Usage: ip xfrm policy { deleteall | list } [ nosock ] [ SELECTOR ] [ dir DIR ]',
  '\t[ index INDEX ] [ ptype PTYPE ] [ action ACTION ] [ priority PRIORITY ]',
  '\t[ flag FLAG-LIST ]',
  'Usage: ip xfrm policy flush [ ptype PTYPE ]',
  'Usage: ip xfrm policy count',
  'Usage: ip xfrm policy set [ hthresh4 LBITS RBITS ] [ hthresh6 LBITS RBITS ]',
  'SELECTOR := [ src ADDR[/PLEN] ] [ dst ADDR[/PLEN] ] [ dev DEV ] [ UPSPEC ]',
  ...UPSPEC_USAGE,
  'DIR := in | out | fwd',
  'PTYPE := main | sub',
  'ACTION := allow | block',
  'FLAG-LIST := [ FLAG-LIST ] FLAG',
  'FLAG := localok | icmp',
  ...LIMIT_USAGE,
  'TMPL-LIST := [ TMPL-LIST ] tmpl TMPL',
  'TMPL := ID [ mode MODE ] [ reqid REQID ] [ level LEVEL ]',
  'ID := [ src ADDR ] [ dst ADDR ] [ proto XFRM-PROTO ] [ spi SPI ]',
  'XFRM-PROTO := esp | ah | comp | route2 | hao',
  'MODE := transport | tunnel | beet | ro | in_trigger',
  'LEVEL := required | use',
].join('\n');

const STATE_VERBS = ['add', 'update', 'allocspi', 'delete', 'deleteall', 'delall', 'list', 'show', 'lst', 'get', 'flush', 'count', 'help'] as const;
const POLICY_VERBS = ['add', 'update', 'delete', 'deleteall', 'delall', 'list', 'show', 'lst', 'get', 'flush', 'count', 'set', 'help'] as const;
const UNSUPPORTED_ATTRIBUTES: ReadonlySet<string> = new Set([
  'mark', 'ctx', 'coa', 'offload', 'output-mark', 'if_id', 'tfcpad', 'extra-flag',
]);

const matching = <T extends string>(verbs: readonly T[], word: string): T | undefined => verbs.find(verb => verb.startsWith(word));

function required(fault: XfrmFault | null): void {
  if (fault !== null) throw kernelRefusal(FAULT_TEXT[fault]);
}

class IpXfrmSession {
  private readonly database: XfrmDatabase;

  constructor(private readonly context: IpXfrmContext, private readonly options: IpXfrmOptions) {
    this.database = context.database;
  }

  run(words: readonly string[]): string {
    const object = words[0];
    if (object === undefined) throw new XfrmCommandError(XFRM_USAGE);
    if ('state'.startsWith(object) || 'sa'.startsWith(object)) return this.state(words.slice(1));
    if ('policy'.startsWith(object)) return this.policy(words.slice(1));
    if ('monitor'.startsWith(object)) { parseXfrmMonitor(words.slice(1)); return ''; }
    throw new XfrmCommandError(XFRM_USAGE);
  }

  private printing(nokeys = false): XfrmPrintOptions {
    return {
      ...this.options, nokeys,
      protocolName: number => this.context.names.protocolName(number) ?? String(number),
      clockText: epochMs => this.context.clockText(epochMs),
    };
  }

  private stateText(state: XfrmState, nokeys = false): string {
    return xfrmStateText(state, {
      addedAtMs: this.database.addedAtMs(state), usedAtMs: state.carrier.counters().usedAtMs,
    }, this.printing(nokeys));
  }

  private policyText(policy: XfrmPolicy): string {
    return xfrmPolicyText(policy, {
      addedAtMs: this.database.addedAtMs(policy), usedAtMs: this.database.policyUsedAtMs(policy),
    }, this.printing());
  }

  private state(words: readonly string[]): string {
    if (words.length === 0) return this.listStates(new XfrmArguments([]));
    const args = new XfrmArguments(words.slice(1));
    switch (matching(STATE_VERBS, words[0])) {
      case 'add': return this.modifyState(args, false);
      case 'update': return this.modifyState(args, true);
      case 'allocspi': throw kernelRefusal('Operation not supported');
      case 'delete': this.database.deleteState(this.namedState(args)); return '';
      case 'get': return this.stateText(this.namedState(args));
      case 'deleteall':
      case 'delall':
        for (const state of this.selectedStates(args).states) this.database.deleteState(state);
        return '';
      case 'list':
      case 'show':
      case 'lst':
        return this.listStates(args);
      case 'flush': return this.flushStates(args);
      case 'count': return sadCountText(this.database.states(), this.options);
      case 'help': throw new XfrmCommandError(STATE_USAGE);
      default: throw new XfrmCommandError(`Command "${words[0]}" is unknown, try "ip xfrm state help".`);
    }
  }

  private listStates(args: XfrmArguments): string {
    const { states, nokeys } = this.selectedStates(args);
    return states.map(state => this.stateText(state, nokeys)).join('\n');
  }

  private flushStates(args: XfrmArguments): string {
    let protocol: string | null = null;
    while (args.remaining) {
      const word = args.take();
      if (word !== 'proto') throw invalidArgument('unknown', word);
      if (protocol !== null) throw duplicateArgument('proto', word);
      protocol = args.xfrmProtocol();
    }
    if (protocol === null || protocol === 'esp' || protocol === 'ipsec-any') this.database.flushStates();
    return '';
  }

  private selectedStates(args: XfrmArguments): { readonly states: readonly XfrmState[]; readonly nokeys: boolean } {
    let nokeys = false;
    let id: XfrmId | null = null;
    let states = this.database.states();
    while (args.remaining) {
      const word = args.peek();
      if (word === 'nokeys') { args.take(); nokeys = true; continue; }
      if (word === 'mode') { args.take(); const mode = args.mode(); states = states.filter(state => state.mode === mode); continue; }
      if (word === 'reqid') {
        args.take();
        const reqid = args.number('REQID value is invalid');
        states = states.filter(state => state.reqid === reqid);
        continue;
      }
      if (word === 'flag') {
        args.take();
        const flags = args.stateFlags();
        states = states.filter(state => [...flags].some(flag => state.flags.has(flag)));
        continue;
      }
      if (id !== null) throw invalidArgument('unknown', word ?? '');
      const wanted = args.id(true);
      if (args.peek() === word) throw missingArgument('ID');
      id = wanted;
      states = states.filter(state => inPrefix(state.source, wanted.source, wanted.sourcePrefix)
        && inPrefix(state.destination, wanted.destination, wanted.destinationPrefix)
        && (wanted.protocol === null || wanted.protocol === 'esp' || wanted.protocol === 'ipsec-any')
        && (wanted.spi === null || state.spi === wanted.spi));
    }
    return { states, nokeys };
  }

  private namedState(args: XfrmArguments): XfrmState {
    let id: XfrmId | null = null;
    while (args.remaining) {
      const word = args.peek() ?? '';
      if (word === 'mark') throw kernelRefusal('Operation not supported');
      if (id !== null) throw invalidArgument('unknown', word);
      id = args.id(false);
    }
    const state = id === null || id.protocol !== 'esp' ? undefined : this.database.states().find(candidate =>
      candidate.destination.equals(id.destination ?? ANY_ADDRESS) && candidate.spi === (id.spi ?? 0));
    if (state === undefined) throw kernelRefusal(FAULT_TEXT.ESRCH);
    return state;
  }

  private modifyState(args: XfrmArguments, update: boolean): string {
    let id: XfrmId | null = null;
    let mode: XfrmState['mode'] = 'transport';
    let reqid = 0;
    let sequence = 0;
    let replayWindow = 0;
    let inboundSequence = 0;
    let outboundSequence = 0;
    let flags: ReadonlySet<XfrmStateFlag> = new Set();
    let selector: XfrmSelector | null = null;
    let limits = NO_LIMITS;
    let encapsulation: XfrmEncapsulation | null = null;
    let compression = false;
    let unsupported = false;
    const requested: { -readonly [K in keyof RequestedAlgorithms]: RequestedAlgorithms[K] } = { cipher: null, digest: null, aead: null };

    while (args.remaining) {
      const word = args.peek() ?? '';
      if (UNSUPPORTED_ATTRIBUTES.has(word)) throw kernelRefusal('Operation not supported');
      switch (word) {
        case 'mode': args.take(); mode = args.mode(); break;
        case 'reqid': args.take(); reqid = args.number('REQID value is invalid'); break;
        case 'seq': args.take(); sequence = args.number('SEQ value is invalid'); break;
        case 'replay-window': args.take(); replayWindow = args.number('value after "replay-window" is invalid'); break;
        case 'replay-seq': args.take(); inboundSequence = args.number('value after "replay-seq" is invalid'); break;
        case 'replay-oseq': args.take(); outboundSequence = args.number('value after "replay-oseq" is invalid'); break;
        case 'replay-seq-hi': args.take(); unsupported ||= args.number('value after "replay-seq-hi" is invalid') !== 0; break;
        case 'replay-oseq-hi': args.take(); unsupported ||= args.number('value after "replay-oseq-hi" is invalid') !== 0; break;
        case 'flag': args.take(); flags = args.stateFlags(); break;
        case 'sel': args.take(); selector = args.selector(this.context.names, name => this.context.hasDevice(name)); break;
        case 'limit': args.take(); limits = args.limit(limits); break;
        case 'encap': args.take(); encapsulation = this.encapsulation(args); break;
        case 'enc': {
          args.take();
          if (requested.cipher !== null || requested.aead !== null) throw duplicateArgument('ALGO-TYPE', word);
          const name = args.takeOr('ALGO-NAME');
          requested.cipher = { name, key: keyMaterial(args.takeOr('ALGO-KEYMAT')) };
          break;
        }
        case 'auth':
        case 'auth-trunc': {
          args.take();
          if (requested.digest !== null || requested.aead !== null) throw duplicateArgument('ALGO-TYPE', word);
          const name = args.takeOr('ALGO-NAME');
          const key = keyMaterial(args.takeOr('ALGO-KEYMAT'));
          const truncationBits = word === 'auth' ? null : args.number('ALGO-TRUNC-LEN value is invalid');
          requested.digest = { name, key, truncationBits };
          break;
        }
        case 'aead': {
          args.take();
          if (requested.cipher !== null || requested.digest !== null || requested.aead !== null) throw duplicateArgument('ALGO-TYPE', word);
          const name = args.takeOr('ALGO-NAME');
          const key = keyMaterial(args.takeOr('ALGO-KEYMAT'));
          requested.aead = { name, key, icvBits: args.number('ALGO-ICV-LEN value is invalid') };
          break;
        }
        case 'comp': args.take(); args.takeOr('ALGO-NAME'); compression = true; break;
        default:
          if (id !== null) throw invalidArgument('unknown', word);
          id = args.id(false);
      }
    }
    if (flags.has('esn') && replayWindow === 0) throw new XfrmCommandError('Error: esn flag set without replay-window.');
    if (replayWindow > REPLAY_WINDOW_MAX) {
      throw new XfrmCommandError(`Error: replay-window (${replayWindow}) > XFRMA_REPLAY_ESN_MAX (${REPLAY_WINDOW_MAX}).`);
    }
    if (id === null) throw new XfrmCommandError('Not enough information: ID is required', 1);
    this.requireAlgorithms(id, requested, compression);
    if (unsupported) throw kernelRefusal('Operation not supported');
    if (id.protocol !== 'esp') throw kernelRefusal('Protocol not supported');
    const resolved = resolveAlgorithms(requested);
    if (resolved === 'unknown') throw kernelRefusal('Function not implemented');
    if (resolved === 'invalid') throw kernelRefusal(FAULT_TEXT.EINVAL);
    required(this.database.addStaticState({
      source: id.source ?? ANY_ADDRESS, destination: id.destination ?? ANY_ADDRESS, spi: id.spi ?? 0, mode, reqid, replayWindow, flags,
      algorithms: resolved.algorithms, keys: resolved.keys, encapsulation, limits, sequence, inboundSequence, outboundSequence,
      selector: selector ?? { ...ANY_SELECTOR, specified: !flags.has('af-unspec') },
    }, update));
    return '';
  }

  private requireAlgorithms(id: XfrmId, requested: RequestedAlgorithms, compression: boolean): void {
    const { cipher, digest, aead } = requested;
    const problem = ((): string | null => {
      switch (id.protocol) {
        case 'esp':
          if (compression) return 'ALGO-TYPE value "comp" is invalid with XFRM-PROTO value "esp"';
          return cipher === null && aead === null ? 'ALGO-TYPE value "enc" or "aead" is required with XFRM-PROTO value "esp"' : null;
        case 'ah':
          if (cipher !== null || aead !== null || compression) {
            return 'ALGO-TYPE values "enc", "aead", and "comp" are invalid with XFRM-PROTO value "ah"';
          }
          return digest === null ? 'ALGO-TYPE value "auth" or "auth-trunc" is required with XFRM-PROTO value "ah"' : null;
        case 'comp':
          if (cipher !== null || digest !== null || aead !== null) {
            return 'ALGO-TYPE values "enc", "auth", "auth-trunc", and "aead" are invalid with XFRM-PROTO value "comp"';
          }
          return compression ? null : 'ALGO-TYPE value "comp" is required with XFRM-PROTO value "comp"';
        default:
          return cipher !== null || digest !== null || aead !== null || compression
            ? `ALGO is invalid with XFRM-PROTO value "${id.protocol}"` : null;
      }
    })();
    if (problem !== null) throw new XfrmCommandError(problem, 1);
  }

  private encapsulation(args: XfrmArguments): XfrmEncapsulation {
    const type = args.take();
    if (type === 'espinudp-nonike' || type === 'espintcp') throw kernelRefusal('Protocol not supported');
    if (type !== 'espinudp') throw invalidArgument('ENCAP-TYPE value is invalid', type);
    const sourcePort = args.number('SPORT value after "encap" is invalid', 0xffff);
    const destinationPort = args.number('DPORT value after "encap" is invalid', 0xffff);
    return { sourcePort, destinationPort, originalAddress: args.prefix().address };
  }

  private policy(words: readonly string[]): string {
    if (words.length === 0) return this.listPolicies(new XfrmArguments([]));
    const args = new XfrmArguments(words.slice(1));
    switch (matching(POLICY_VERBS, words[0])) {
      case 'add': return this.modifyPolicy(args, false);
      case 'update': return this.modifyPolicy(args, true);
      case 'delete': this.database.deletePolicy(this.namedPolicy(args)); return '';
      case 'get': return this.policyText(this.namedPolicy(args));
      case 'deleteall':
      case 'delall':
        for (const policy of this.selectedPolicies(args)) if (!policy.socket) this.database.deletePolicy(policy);
        return '';
      case 'list':
      case 'show':
      case 'lst':
        return this.listPolicies(args);
      case 'flush':
        while (args.remaining) {
          const word = args.take();
          if (word !== 'ptype') throw invalidArgument('unknown', word);
          this.policyType(args);
        }
        this.database.flushPolicies();
        return '';
      case 'count': return spdCountText(this.database.policies(), this.options);
      case 'set': throw kernelRefusal('Operation not supported');
      case 'help': throw new XfrmCommandError(POLICY_USAGE);
      default: throw new XfrmCommandError(`Command "${words[0]}" is unknown, try "ip xfrm policy help".`);
    }
  }

  private listPolicies(args: XfrmArguments): string {
    return this.selectedPolicies(args).map(policy => this.policyText(policy)).join('\n');
  }

  private policyType(args: XfrmArguments): void {
    const word = args.take();
    if (word === 'sub') throw kernelRefusal(FAULT_TEXT.EINVAL);
    if (word !== 'main') throw invalidArgument('PTYPE value is invalid', word);
  }

  private direction(args: XfrmArguments): XfrmDirection {
    const word = args.take();
    if (word === 'in' || word === 'out' || word === 'fwd') return word;
    throw invalidArgument('DIR value is invalid', word);
  }

  private action(args: XfrmArguments): XfrmPolicy['action'] {
    const word = args.take();
    if (word === 'allow' || word === 'block') return word;
    throw invalidArgument('ACTION value is invalid\n', word);
  }

  private policyFlags(args: XfrmArguments): XfrmPolicyFlags {
    let localOk = false;
    let icmp = false;
    for (;;) {
      if (args.peek() === 'localok') localOk = true;
      else if (args.peek() === 'icmp') icmp = true;
      else return { localOk, icmp };
      args.take();
    }
  }

  private selectedPolicies(args: XfrmArguments): readonly XfrmPolicy[] {
    let policies = this.database.policies();
    let selected = false;
    while (args.remaining) {
      const word = args.peek() ?? '';
      switch (word) {
        case 'dir': { args.take(); const direction = this.direction(args); policies = policies.filter(p => !p.socket && p.direction === direction); break; }
        case 'index': { args.take(); const index = args.number('INDEX value is invalid'); policies = policies.filter(p => p.index === index); break; }
        case 'ptype': args.take(); this.policyType(args); break;
        case 'action': { args.take(); const action = this.action(args); policies = policies.filter(p => p.action === action); break; }
        case 'priority': {
          args.take();
          const priority = args.number('PRIORITY value is invalid');
          policies = policies.filter(p => p.priority === priority);
          break;
        }
        case 'flag': {
          args.take();
          const flags = this.policyFlags(args);
          policies = policies.filter(p => (flags.localOk && p.flags.localOk) || (flags.icmp && p.flags.icmp));
          break;
        }
        case 'nosock': args.take(); policies = policies.filter(p => !p.socket); break;
        default: {
          if (selected) throw invalidArgument('unknown', word);
          selected = true;
          const wanted = args.selector(this.context.names, name => this.context.hasDevice(name));
          if (args.peek() === word) throw invalidArgument('unknown', word);
          policies = policies.filter(p => inPrefix(p.selector.source, wanted.source, wanted.sourcePrefix)
            && inPrefix(p.selector.destination, wanted.destination, wanted.destinationPrefix)
            && (wanted.protocol === 0 || p.selector.protocol === wanted.protocol)
            && (wanted.sourcePort === null || p.selector.sourcePort === wanted.sourcePort)
            && (wanted.destinationPort === null || p.selector.destinationPort === wanted.destinationPort)
            && (wanted.device === null || p.selector.device === wanted.device));
        }
      }
    }
    return policies;
  }

  private namedPolicy(args: XfrmArguments): XfrmPolicy {
    let direction: XfrmDirection | null = null;
    let selector: XfrmSelector | null = null;
    let index: number | null = null;
    while (args.remaining) {
      const word = args.peek() ?? '';
      if (UNSUPPORTED_ATTRIBUTES.has(word)) throw kernelRefusal('Operation not supported');
      switch (word) {
        case 'dir':
          args.take();
          if (direction !== null) throw duplicateArgument('dir', word);
          direction = this.direction(args);
          break;
        case 'index': args.take(); index = args.number('INDEX value is invalid'); break;
        case 'ptype': args.take(); this.policyType(args); break;
        default:
          if (selector !== null) throw invalidArgument('unknown', word);
          selector = args.selector(this.context.names, name => this.context.hasDevice(name));
      }
    }
    if (direction === null) throw new XfrmCommandError('Not enough information: DIR is required.', 1);
    if (selector === null && index === null) {
      throw new XfrmCommandError('Not enough information: either SELECTOR or INDEX is required.', 1);
    }
    if (selector !== null && index !== null) {
      throw new XfrmCommandError('Error: either "SELECTOR" is duplicate, or "INDEX" is a garbage.');
    }
    const found = this.database.policies().find(policy => !policy.socket && policy.direction === direction
      && (selector === null ? policy.index === index : sameSelector(policy.selector, selector)));
    if (found === undefined) throw kernelRefusal(FAULT_TEXT.ENOENT);
    return found;
  }

  private modifyPolicy(args: XfrmArguments, update: boolean): string {
    let direction: XfrmDirection | null = null;
    let selector: XfrmSelector | null = null;
    let action: XfrmPolicy['action'] = 'allow';
    let priority = 0;
    let index = 0;
    let flags: XfrmPolicyFlags = { localOk: false, icmp: false };
    let limits = NO_LIMITS;
    const templates: XfrmTemplate[] = [];
    while (args.remaining) {
      const word = args.peek() ?? '';
      if (UNSUPPORTED_ATTRIBUTES.has(word)) throw kernelRefusal('Operation not supported');
      switch (word) {
        case 'dir':
          args.take();
          if (direction !== null) throw duplicateArgument('dir', word);
          direction = this.direction(args);
          break;
        case 'index': args.take(); index = args.number('INDEX value is invalid'); break;
        case 'ptype': args.take(); this.policyType(args); break;
        case 'action': args.take(); action = this.action(args); break;
        case 'priority': args.take(); priority = args.number('PRIORITY value is invalid'); break;
        case 'flag': args.take(); flags = this.policyFlags(args); break;
        case 'limit': args.take(); limits = args.limit(limits); break;
        case 'tmpl': args.take(); templates.push(this.template(args)); break;
        default:
          if (selector !== null) throw duplicateArgument('unknown', word);
          selector = args.selector(this.context.names, name => this.context.hasDevice(name));
      }
    }
    if (direction === null) throw new XfrmCommandError('Not enough information: DIR is required.', 1);
    const added = this.database.addPolicy({
      direction, socket: false, selector: selector ?? ANY_SELECTOR, selectorFamily: 'inet', action, priority, flags, limits, templates, index,
    }, update);
    if (typeof added === 'string') required(added);
    return '';
  }

  private template(args: XfrmArguments): XfrmTemplate {
    let id: XfrmId | null = null;
    let mode: XfrmTemplate['mode'] = 'transport';
    let reqid = 0;
    let optional = false;
    let known = true;
    if (!args.remaining) args.take();
    while (known && args.remaining) {
      switch (args.peek()) {
        case 'mode': args.take(); mode = args.mode(); break;
        case 'reqid': args.take(); reqid = args.number('REQID value is invalid'); break;
        case 'level': {
          args.take();
          const level = args.take();
          if (level !== 'required' && level !== 'use') throw invalidArgument('LEVEL value is invalid\n', level);
          optional = level === 'use';
          break;
        }
        default:
          if (id !== null) known = false;
          else id = args.id(false);
      }
    }
    if (id !== null && id.protocol !== 'esp' && id.protocol !== null) throw kernelRefusal('Protocol not supported');
    return {
      source: id?.source ?? ANY_ADDRESS, destination: id?.destination ?? ANY_ADDRESS, spi: id?.spi ?? 0, reqid, mode, optional,
    };
  }
}

function inPrefix(address: IPAddress, network: IPAddress | null, bits: number): boolean {
  if (network === null || bits === 0) return true;
  const shift = 32 - bits;
  return (address.toUint32() >>> shift) === (network.toUint32() >>> shift);
}

export function executeIpXfrm(context: IpXfrmContext, options: IpXfrmOptions, words: readonly string[]): IpXfrmResult {
  try {
    return { output: new IpXfrmSession(context, options).run(words), exitCode: 0 };
  } catch (error) {
    if (error instanceof XfrmCommandError) return { output: error.message, exitCode: error.exitCode };
    throw error;
  }
}
