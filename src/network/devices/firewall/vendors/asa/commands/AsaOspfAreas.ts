import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import { networkAddress } from '@/network/core/ip';
import { nssaOptionsChanged, nssaOptionsTyped } from '../../../../shells/cisco/ciscoOspfText';
import { isAreaId, isBackboneAreaId } from '../../../../../ospf/types';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import {
  areaKey, type AsaOspfAdjacency, type AsaOspfArea, type AsaOspfAuthentication, type AsaOspfProcess,
} from '../routing/AsaOspfState';

export const LONGEST_SIMPLE_KEY = 8;
export const LONGEST_DIGEST_KEY = 16;
const LARGEST_KEY_ID = 255;
const LARGEST_INTERVAL = 65535;

const INTERVALS = {
  'hello-interval': 'helloSec', 'dead-interval': 'deadSec', 'retransmit-interval': 'retransmitSec', 'transmit-delay': 'transmitDelaySec',
} as const satisfies Record<string, keyof AsaOspfAdjacency>;

type VirtualLinkInterval = keyof typeof INTERVALS;

const bounded = (most: number) => (word: string): number | undefined => {
  const value = /^\d+$/.test(word) ? Number(word) : NaN;
  return value >= 1 && value <= most ? value : undefined;
};

export function keyWord(cursor: WordCursor, longest: number): string {
  if (cursor.after(1) !== undefined) cursor.accept('0');
  return cursor.require((word) => (word.length <= longest ? word : undefined));
}

export class AsaOspfAreas {
  constructor(private readonly process: () => AsaOspfProcess, private readonly settle: () => string) {}

  change(area: string | undefined, change: (settings: AsaOspfArea) => boolean | void): string {
    if (area === undefined) return ASA_INCOMPLETE;
    if (!isAreaId(area)) return ASA_INVALID_INPUT;
    const process = this.process();
    const key = areaKey(process, area);
    const settings = process.areas.get(key) ?? {};
    if (change(settings) === false) return ASA_INVALID_INPUT;
    process.areas.set(key, settings);
    if (Object.values(settings).every((value) => value === undefined)) process.areas.delete(key);
    return this.settle();
  }

  stub(area: string | undefined, noSummary: boolean, present: boolean): string {
    if (area !== undefined && isBackboneAreaId(area)) return ASA_INVALID_INPUT;
    return this.change(area, (settings) => {
      if (present) {
        settings.stub = noSummary ? 'stub no-summary' : 'stub';
        settings.nssa = undefined;
      } else settings.stub = noSummary && settings.stub !== undefined ? 'stub' : undefined;
    });
  }

  nssa(area: string | undefined, args: AsaArgs, present: boolean): string {
    if (area !== undefined && isBackboneAreaId(area)) return ASA_INVALID_INPUT;
    return this.change(area, (settings) => {
      const wanted = nssaOptionsChanged(settings.nssa, nssaOptionsTyped(args), present);
      if (wanted === null) return false;
      if (present) settings.stub = undefined;
      settings.nssa = wanted;
      return true;
    });
  }

  range(area: string | undefined, network: string | undefined, mask: string | undefined, hidden: boolean, present: boolean): string {
    if (network === undefined || mask === undefined) return ASA_INCOMPLETE;
    const prefix = networkAddress(network, mask);
    return this.change(area, (settings) => {
      const others = (settings.ranges ?? []).filter((range) => range.prefix !== prefix || range.mask !== mask);
      if (!present && others.length === (settings.ranges ?? []).length) return false;
      const ranges = present || hidden ? [...others, { prefix, mask, advertise: !present || !hidden }] : others;
      settings.ranges = ranges.length === 0 ? undefined : ranges;
      return true;
    });
  }

  filterList(area: string | undefined, list: string | undefined, direction: string | undefined, present: boolean): string {
    if (list === undefined || direction === undefined) return ASA_INCOMPLETE;
    const field = direction === 'in' ? 'filterIn' : 'filterOut';
    return this.change(area, (settings) => {
      if (!present && settings[field] !== list) return false;
      settings[field] = present ? list : undefined;
      return true;
    });
  }

  virtualLink(area: string | undefined, peer: string | undefined, options: string | undefined, present: boolean): string {
    if (peer === undefined) return ASA_INCOMPLETE;
    if (area !== undefined && isBackboneAreaId(area)) return ASA_INVALID_INPUT;
    const words = WordCursor.of(options);
    return this.change(area, (settings) => {
      if (settings.stub !== undefined || settings.nssa !== undefined) return false;
      const links = new Map(settings.virtualLinks);
      const held = links.get(peer);
      if (!present && held === undefined) return false;
      if (!present && words.done()) links.delete(peer);
      else {
        const link: AsaOspfAdjacency = { ...held, digestKeys: new Map(held?.digestKeys) };
        while (!words.done()) this.changeLink(link, words, present);
        links.set(peer, link);
      }
      settings.virtualLinks = links.size === 0 ? undefined : links;
      return true;
    });
  }

  private changeLink(link: AsaOspfAdjacency, words: WordCursor, present: boolean): void {
    const option = words.take();
    if (option in INTERVALS) {
      const seconds = present || !words.done() ? words.require(bounded(LARGEST_INTERVAL)) : undefined;
      link[INTERVALS[option as VirtualLinkInterval]] = present ? seconds : undefined;
    } else if (option === 'authentication') {
      const kind = (['key-chain', 'message-digest', 'null'] as const).find((word) => words.accept(word));
      const chain = kind === 'key-chain' ? words.take() : undefined;
      link.authentication = present ? kind ?? 'simple' satisfies AsaOspfAuthentication : undefined;
      link.keyChain = present ? chain : undefined;
    } else if (option === 'authentication-key') {
      const key = present || !words.done() ? keyWord(words, LONGEST_SIMPLE_KEY) : undefined;
      link.authenticationKey = present ? key : undefined;
    } else if (option === 'message-digest-key') {
      const id = words.require(bounded(LARGEST_KEY_ID));
      if (!present && words.done()) { link.digestKeys.delete(id); return; }
      words.expect('md5');
      const key = keyWord(words, LONGEST_DIGEST_KEY);
      if (present) link.digestKeys.set(id, key);
      else link.digestKeys.delete(id);
    } else words.refuse();
  }
}
