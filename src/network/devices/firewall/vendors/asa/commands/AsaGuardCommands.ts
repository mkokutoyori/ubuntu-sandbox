import type { AsaGuardHost } from '@/cli/vendors/asa/asaGuardFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { DEFAULT_FRAGMENTS, DEFAULT_MSS, type AsaFragmentSettings, type ResetDirection } from '../guards/AsaPacketGuards';

const LEAST_MSS = 48;
const MOST_MSS = 65535;

export class AsaGuardCommands implements AsaGuardHost {
  constructor(private readonly fw: AsaFirewall) {}

  private get guards() { return this.fw.guards(); }

  private named(): string[] {
    return this.fw.interfaceNames().flatMap((port) => this.fw.getZoneTable().zoneOf(port) ?? []);
  }

  private on(nameif: string | undefined, act: (nameif: string) => void): string {
    if (nameif !== undefined && this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    for (const each of nameif === undefined ? this.named() : [nameif]) act(each);
    return '';
  }

  reversePath(nameif: string, present: boolean): string {
    return this.on(nameif, (each) => { if (present) this.guards.reversePath.add(each); else this.guards.reversePath.delete(each); });
  }

  showReversePath(): string {
    return [...this.guards.reversePath].map((nameif) => `interface ${nameif}: ${this.guards.reversePathDrops.get(nameif) ?? 0} unicast rpf drops`).join('\n');
  }

  clearReversePath(): string { this.guards.reversePathDrops.clear(); return ''; }

  fragment(key: 'size' | 'chain' | 'timeout', text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const numbered = /^\d+$/.test(words.peek() ?? '');
    const value = numbered || present ? words.require((word) => (/^\d{1,5}$/.test(word) && Number(word) >= 1 ? Number(word) : undefined)) : undefined;
    const nameif = words.done() ? undefined : words.take();
    words.finish();
    return this.on(nameif, (each) => { this.guards.setFragments(each, { [key]: present ? value : DEFAULT_FRAGMENTS[key] }); });
  }

  reassembly(how: AsaFragmentSettings['reassembly'], nameif: string | undefined, present: boolean): string {
    return this.on(nameif, (each) => { this.guards.setFragments(each, { reassembly: present ? how : DEFAULT_FRAGMENTS.reassembly }); });
  }

  showFragments(nameif: string | undefined): string {
    const shown: string[] = [];
    const refusal = this.on(nameif, (each) => {
      const { size, chain, timeout, reassembly } = this.guards.fragmentsOn(each);
      const queued = this.fw.fragmentsQueued(each);
      const { assembled, discards } = this.guards.tally(each);
      shown.push(
        `Interface: ${each}`,
        `    Configuration: Size: ${size}, Chain: ${chain}, Timeout: ${timeout}, Reassembly: ${reassembly}`,
        `    Run-time stats: Queue: ${queued}, Full assembly: ${assembled}`,
        `    Drops: Size overflow: ${discards.size}, Timeout: ${discards.timeout},`,
        `           Chain overflow: ${discards.chain}, Fragment queue threshold exceeded: ${discards.threshold},`,
        `           Small fragments: ${discards.small}, Invalid IP len: ${discards.length},`,
        `           Reassembly overlap: ${discards.overlap}, Fraghead alloc failed: 0,`,
        '           SGT mismatch: 0, Block alloc failed: 0,',
        '           Invalid IPV6 header: 0',
      );
    });
    return refusal || shown.join('\n');
  }

  clearFragments(what: 'queue' | 'statistics', nameif: string | undefined): string {
    return this.on(nameif, (each) => { if (what === 'queue') this.fw.forgetFragments(each); else this.guards.forgetTally(each); });
  }

  maximumSegment(bytes: string | undefined, present: boolean): string {
    const value = bytes === undefined || !present ? DEFAULT_MSS.ceiling : Number(bytes);
    if (value !== 0 && (value < LEAST_MSS || value > MOST_MSS)) return ASA_INVALID_INPUT;
    this.guards.mss = { ...this.guards.mss, ceiling: value };
    return '';
  }

  minimumSegment(bytes: string | undefined, present: boolean): string {
    const value = bytes === undefined || !present ? DEFAULT_MSS.floor : Number(bytes);
    if (value !== 0 && (value < LEAST_MSS || value > MOST_MSS)) return ASA_INVALID_INPUT;
    this.guards.mss = { ...this.guards.mss, floor: value };
    return '';
  }

  holdClosed(on: boolean): string { this.fw.holdClosedConnections(on); return ''; }

  proxyArp(nameif: string, on: boolean): string {
    return this.on(nameif, (each) => { if (on) this.guards.withoutProxyArp.delete(each); else this.guards.withoutProxyArp.add(each); });
  }

  resets(direction: ResetDirection, nameif: string | undefined, on: boolean): string {
    if (nameif !== undefined && this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    this.guards.setResets(direction, nameif, on);
    return '';
  }

  resetsOutside(on: boolean): string { this.guards.resetsOutside = on; return ''; }
}
