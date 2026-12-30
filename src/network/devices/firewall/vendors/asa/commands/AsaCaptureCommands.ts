import { ETHERTYPE_ARP, ETHERTYPE_IPV4, ETHERTYPE_IPV6 } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT, asaAccessListMissing } from '../AsaMessages';
import { parseAclAddress } from '../acl/AsaAddress';
import type { AsaExtendedEntry } from '../acl/AsaAccessEntry';
import { asaProtocol } from '../acl/AsaLiterals';
import { carriesPorts, parsePortMatch } from '../acl/AsaService';
import { WordCursor } from '../acl/WordCursor';
import { ASA_DROP_REASONS } from '../asp/AsaDropReasons';
import { ALL_DROPS, flowOf, type AsaCaptureSettings } from '../capture/AsaCaptures';
import { packetText } from '../capture/AsaCaptureText';

const ETHER_TYPES: Readonly<Record<string, number>> = Object.freeze({
  arp: ETHERTYPE_ARP, ip: ETHERTYPE_IPV4, ip6: ETHERTYPE_IPV6, pppoed: 0x8863, pppoes: 0x8864, rarp: 0x8035, lacp: 0x8809,
});
const MATCHES_PER_LINE = 3;

const naturalNumber = (word: string): number | undefined => (/^[1-9]\d{0,8}$/.test(word) ? Number(word) : undefined);

type Draft = { -readonly [K in keyof AsaCaptureSettings]: AsaCaptureSettings[K] };

export class AsaCaptureCommands {
  constructor(private readonly fw: AsaFirewall) {}

  private get captures() { return this.fw.captures(); }

  configure(text: string | undefined): string {
    const words = WordCursor.of(text);
    const name = words.take();
    const known = this.captures.settingsOf(name);
    if (words.peek() === 'stop') {
      words.take();
      words.finish();
      if (known === undefined) return ASA_INVALID_INPUT;
      this.captures.setStopped(name, true);
      return '';
    }
    if (words.done()) words.take();
    const draft: Draft = known === undefined ? { circular: false, interfaces: new Set(), matches: [] }
      : { ...known, interfaces: new Set(known.interfaces), matches: [...known.matches] };
    const refusal = this.optionsTyped(words, draft);
    if (refusal !== undefined) return refusal;
    if (draft.dropCode !== undefined && (draft.interfaces.size > 0 || draft.etherType !== undefined)) return ASA_INVALID_INPUT;
    this.captures.configure(name, draft);
    return '';
  }

  private optionsTyped(words: WordCursor, draft: Draft): string | undefined {
    let matches = 0;
    while (!words.done()) {
      if (words.accept('type')) this.typeTyped(words, draft);
      else if (words.accept('interface')) draft.interfaces.add(this.nameifTyped(words));
      else if (words.accept('access-list')) {
        const list = words.take();
        if (this.fw.accessPolicy().lists.get(list) === undefined) return asaAccessListMissing(list);
        draft.accessList = list;
      } else if (words.accept('ethernet-type')) draft.etherType = words.require(etherTypeTyped);
      else if (words.accept('buffer')) draft.bufferBytes = words.require(naturalNumber);
      else if (words.accept('packet-length')) draft.packetBytes = words.require(naturalNumber);
      else if (words.accept('circular-buffer')) draft.circular = true;
      else if (words.accept('match') && matches < MATCHES_PER_LINE) { matches++; draft.matches.push(matchTyped(words)); }
      else { words.take(); words.refuse(); }
    }
    return undefined;
  }

  private typeTyped(words: WordCursor, draft: Draft): void {
    if (words.accept('raw-data')) { draft.dropCode = undefined; return; }
    words.expect('asp-drop');
    const code = [ALL_DROPS, ...ASA_DROP_REASONS.map((each) => each.code)].find((each) => each === words.peek());
    draft.dropCode = code ?? ALL_DROPS;
    if (code !== undefined) words.take();
  }

  private nameifTyped(words: WordCursor): string {
    return words.require((word) => {
      const port = this.fw.nameifHolder(word);
      return port === undefined ? undefined : this.fw.getZoneTable().zoneOf(port);
    });
  }

  remove(text: string | undefined): string {
    const words = WordCursor.of(text);
    const name = words.take();
    const known = this.captures.settingsOf(name);
    if (known === undefined) return ASA_INVALID_INPUT;
    if (words.done()) { this.captures.remove(name); return ''; }
    if (words.accept('stop')) { words.finish(); this.captures.setStopped(name, false); return ''; }
    const draft: Draft = { ...known, interfaces: new Set(known.interfaces) };
    while (!words.done()) {
      if (words.accept('access-list')) { words.expect(known.accessList ?? ''); draft.accessList = undefined; }
      else { words.expect('interface'); if (!draft.interfaces.delete(this.nameifTyped(words))) words.refuse(); }
    }
    this.captures.configure(name, draft);
    return '';
  }

  show(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (words.done()) return this.captures.names().map((name) => this.captures.describe(name)).join('\n');
    const name = words.require((word) => (this.captures.settingsOf(word) === undefined ? undefined : word));
    let [count, first, detail, dump] = [Number.POSITIVE_INFINITY, 1, false, false];
    let list: string | undefined;
    while (!words.done()) {
      if (words.accept('count')) count = words.require(naturalNumber);
      else if (words.accept('packet-number')) first = words.require(naturalNumber);
      else if (words.accept('detail')) detail = true;
      else if (words.accept('dump')) dump = true;
      else { words.expect('access-list'); list = words.require((word) => (this.fw.accessPolicy().lists.get(word) === undefined ? undefined : word)); }
    }
    const frames = this.captures.frames(name);
    const listed = list === undefined ? undefined : this.fw.accessPolicy().matcherOf(
      this.fw.accessPolicy().lists.get(list)!.entries.flatMap(({ entry }) => (entry.kind === 'extended' && !entry.inactive ? [entry] : [])));
    const shown = frames.map((stored, at) => ({ stored, number: at + 1 })).filter(({ stored, number }) => {
      if (number < first) return false;
      const flow = listed === undefined ? undefined : flowOf(stored.frame);
      return listed === undefined || (flow !== undefined && listed(flow));
    }).slice(0, count);
    return [
      `${frames.length} packets captured`, '', ...shown.map(({ stored, number }) => packetText(stored, number, { detail, dump })), `${shown.length} packets shown`,
    ].join('\n');
  }

  clear(text: string | undefined): string {
    const words = WordCursor.of(text);
    const names = words.accept('/all') ? this.captures.names() : [words.require((word) => (this.captures.settingsOf(word) === undefined ? undefined : word))];
    words.finish();
    for (const name of names) this.captures.empty(name);
    return '';
  }
}

function etherTypeTyped(word: string): AsaCaptureSettings['etherType'] {
  const number = ETHER_TYPES[word] ?? (/^0x[0-9a-f]{1,4}$/i.test(word) ? Number(word) : /^\d{1,5}$/.test(word) && Number(word) <= 0xffff ? Number(word) : undefined);
  return number === undefined ? undefined : { name: word, number };
}

function matchTyped(words: WordCursor): AsaExtendedEntry {
  const protocol = words.require(asaProtocol);
  const end = () => {
    const address = words.demand(() => parseAclAddress(words));
    if (address.kind === 'object' || address.kind === 'object-group' || address.kind === 'interface') words.refuse();
    return { address, port: carriesPorts(protocol) ? parsePortMatch(words, protocol) : undefined };
  };
  const [source, destination] = [end(), end()];
  return {
    kind: 'extended', action: 'permit', service: { kind: 'protocol', protocol }, inactive: false,
    source: source.address, sourcePort: source.port, destination: destination.address, destinationPort: destination.port,
  };
}
