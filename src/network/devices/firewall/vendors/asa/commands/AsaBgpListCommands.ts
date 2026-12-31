import type { AsaBgpListHost } from '@/cli/vendors/asa/asaBgpListFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { communityTyped } from '../../../../router/policy/CommunityList';
import { kindOfNumber, type AsaCommunityList, type AsaListAction, type AsaListEntry } from '../routing/AsaBgpLists';

const MOST_COMMUNITIES = 16;
const LARGEST_LIST_NUMBER = 500;

const actionTyped = (word: string): AsaListAction | undefined => (word === 'permit' || word === 'deny' ? word : undefined);

function compiles(regexp: string): boolean {
  try { return new RegExp(regexp) instanceof RegExp; } catch { return false; }
}

export class AsaBgpListCommands implements AsaBgpListHost {
  constructor(private readonly fw: AsaFirewall) {}

  private get lists() { return this.fw.dynamicRouting().bgpLists; }

  private settle(done: boolean): string {
    if (!done) return ASA_INVALID_INPUT;
    this.fw.dynamicRouting().refresh();
    return '';
  }

  private expression(words: WordCursor): AsaListEntry {
    const action = words.require(actionTyped);
    const text = [words.take(), words.rest()].filter(Boolean).join(' ');
    return compiles(text) ? { action, text } : words.refuse();
  }

  asPathList(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const name = words.take();
    if (!present && words.done()) return this.settle(this.lists.removeAsPath(name));
    const entry = this.expression(words);
    if (!present) return this.settle(this.lists.removeAsPath(name, entry));
    this.lists.addAsPath(name, entry);
    return this.settle(true);
  }

  communityList(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const typed = (['standard', 'expanded'] as const).find((word) => words.accept(word));
    const name = words.take();
    const numbered = /^\d+$/.test(name);
    if (numbered && (typed !== undefined || Number(name) < 1 || Number(name) > LARGEST_LIST_NUMBER)) words.refuse();
    const held = this.lists.communities.get(name);
    const kind: AsaCommunityList['kind'] = typed ?? (numbered ? kindOfNumber(name) : held?.kind ?? 'standard');
    if (!present && words.done()) return this.settle(held?.kind === kind && this.lists.removeCommunity(name));
    const entry = kind === 'expanded' ? this.expression(words) : this.communities(words);
    return this.settle(present ? this.lists.addCommunity(name, kind, typed !== undefined, entry) : this.lists.removeCommunity(name, entry));
  }

  private communities(words: WordCursor): AsaListEntry {
    const action = words.require(actionTyped);
    const listed = [words.require((word) => (communityTyped(word) === undefined ? undefined : word))];
    while (!words.done()) listed.push(words.require((word) => (communityTyped(word) === undefined ? undefined : word)));
    return { action, text: listed.slice(0, MOST_COMMUNITIES).join(' ') };
  }

  communityFormat(on: boolean): string {
    this.lists.newCommunityFormat = on;
    return '';
  }

  showAsPathLists(name: string | undefined): string {
    if (name !== undefined && !this.lists.asPaths.has(name)) return ASA_INVALID_INPUT;
    return [...this.lists.asPaths].filter(([each]) => name === undefined || each === name)
      .flatMap(([each, entries]) => [`AS path access list ${each}`, ...entries.map(({ action, text }) => `    ${action} ${text}`)]).join('\n');
  }
}
