/**
 * VtyLineConfigStore — per-device registry of VtyLineConfig blocks.
 *
 * Cisco and Huawei shells call upsert() when an operator sets
 * exec-timeout / idle-timeout / access-class / acl inbound / etc. The
 * `show running-config` (Cisco) and `display current-configuration`
 * (Huawei) renderers walk all() in insertion order to produce the
 * persisted text.
 *
 * Keys are `${first} ${last}` so the same store survives an operator
 * typing `line vty 0 4` then later `line vty 5 15`.
 */

import { VtyLineConfig, transportAdmet, type VtyLineConfigInit, type VtyTransport } from './VtyLineConfig';

export class VtyLineConfigStore {
  private readonly byKey = new Map<string, VtyLineConfig>();

  upsert(patch: VtyLineConfigInit): VtyLineConfig {
    this.splitAt(patch.first, patch.last);
    for (const [first, last] of this.uncovered(patch.first, patch.last)) {
      this.byKey.set(`${first} ${last}`, new VtyLineConfig({ ...patch, first, last }));
    }
    return this.rewriteRange(patch.first, patch.last, (block) => block.withFields(patch))!;
  }

  unset(first: number, last: number, names: readonly (keyof VtyLineConfigInit)[]): VtyLineConfig | undefined {
    if (this.within(first, last).length > 0) this.splitAt(first, last);
    return this.rewriteRange(first, last, (block) => block.withoutFields(names));
  }

  removeMethodList(
    first: number, last: number, kind: 'accounting' | 'authorization', service: string,
  ): VtyLineConfig | undefined {
    if (this.within(first, last).length > 0) this.splitAt(first, last);
    return this.rewriteRange(first, last, (block) => block.withoutMethodList(kind, service));
  }

  get(first: number, last: number): VtyLineConfig | undefined {
    return this.byKey.get(`${first} ${last}`) ?? this.within(first, last)[0];
  }

  private within(first: number, last: number): VtyLineConfig[] {
    return this.all().filter((block) => block.last >= first && block.first <= last);
  }

  private rewriteRange(first: number, last: number, rewrite: (block: VtyLineConfig) => VtyLineConfig): VtyLineConfig | undefined {
    const blocks = this.within(first, last);
    for (const block of blocks) this.byKey.set(`${block.first} ${block.last}`, rewrite(block));
    return blocks.length === 0 ? undefined : this.byKey.get(`${blocks[0].first} ${blocks[0].last}`);
  }

  private uncovered(first: number, last: number): Array<[number, number]> {
    const gaps: Array<[number, number]> = [];
    let next = first;
    for (const block of this.within(first, last).sort((a, b) => a.first - b.first)) {
      if (block.first > next) gaps.push([next, block.first - 1]);
      next = block.last + 1;
    }
    if (next <= last) gaps.push([next, last]);
    return gaps;
  }

  private splitAt(first: number, last: number): void {
    const split: VtyLineConfig[] = [];
    for (const block of this.byKey.values()) {
      if (block.last < first || block.first > last) { split.push(block); continue; }
      if (block.first < first) split.push(block.coveringOnly(block.first, first - 1));
      const start = Math.max(block.first, first);
      const end = Math.min(block.last, last);
      split.push(start === block.first && end === block.last ? block : block.coveringOnly(start, end));
      if (block.last > last) split.push(block.coveringOnly(last + 1, block.last));
    }
    this.byKey.clear();
    for (const block of split) this.byKey.set(`${block.first} ${block.last}`, block);
  }

  all(): readonly VtyLineConfig[] {
    return Array.from(this.byKey.values());
  }

  /**
   * `no line vty <first> <last>` : le bloc retourne a sa configuration
   * d'usine, ce qui ici veut dire qu'il n'existe plus — la
   * running-config ne le rend plus, et une session entrante retombe sur
   * les defauts. Rend `false` quand aucun bloc ne porte ces bornes, pour
   * que l'appelant puisse le dire plutot que de feindre une suppression.
   */
  remove(first: number, last: number): boolean {
    const removed = this.within(first, last);
    if (removed.length === 0) return false;
    this.splitAt(first, last);
    for (const block of this.within(first, last)) this.byKey.delete(`${block.first} ${block.last}`);
    return true;
  }

  clear(): void {
    this.byKey.clear();
  }

  lineCapacity(defaultCount = 5): number {
    let highest = -1;
    for (const block of this.byKey.values()) {
      if (block.last > highest) highest = block.last;
    }
    return highest >= 0 ? highest + 1 : defaultCount;
  }

  /**
   * Verdict for an incoming VTY session (telnet/SSH). Rejected when a
   * configured line mandates a line password (`login`) that has not been set —
   * IOS then answers "Password required, but none set" and closes the session.
   */
  incomingVerdict(ligne?: number | null): { accept: boolean; reason: string } {
    const bloc = ligne == null ? undefined : this.blocPourLigne(ligne);
    const candidats = bloc ? [bloc] : (ligne == null ? Array.from(this.byKey.values()) : []);
    for (const line of candidats) {
      if (line.requiresPasswordButUnset()) {
        return { accept: false, reason: 'Password required, but none set' };
      }
    }
    return { accept: true, reason: '' };
  }

  /**
   * Le bloc qui gouverne la ligne d'indice donne. `transport input`,
   * `access-class` et `login` sont des directives de LIGNE : une session
   * qui se pose sur la vty 0 obeit au bloc qui contient 0, et pas a ce
   * qu'un autre bloc declare pour d'autres lignes.
   */
  blocPourLigne(index: number): VtyLineConfig | undefined {
    for (const bloc of this.byKey.values()) {
      if (index >= bloc.first && index <= bloc.last) return bloc;
    }
    return undefined;
  }

  /**
   * Un protocole est-il admis par AU MOINS une ligne ? C'est la question
   * que pose l'ecoute : le serveur reste ouvert tant qu'une vty accepte
   * le protocole, meme si une autre le refuse.
   */
  admetQuelquePart(kind: 'ssh' | 'telnet', defaut: VtyTransport = 'all'): boolean {
    if (Array.from(this.byKey.values()).some(b => b.admetTransport(kind, defaut))) return true;
    return this.aUneLigneSansBloc() && transportAdmet(defaut, kind);
  }

  private aUneLigneSansBloc(): boolean {
    const capacite = this.lineCapacity();
    for (let i = 0; i < capacite; i++) {
      if (!this.blocPourLigne(i)) return true;
    }
    return false;
  }

  /** Used by show-config renderers: returns the lines for every block in order. */
  renderAllCisco(serviceEncryption = false): string[] {
    const out: string[] = [];
    for (const block of this.all()) {
      out.push(...block.renderCisco(serviceEncryption));
      out.push('!');
    }
    return out;
  }

  renderAllHuawei(kind: 'vty' | 'console' | 'aux' = 'vty'): string[] {
    const out: string[] = [];
    for (const block of this.all()) {
      out.push(...block.renderHuawei(kind));
      out.push('#');
    }
    return out;
  }
}
