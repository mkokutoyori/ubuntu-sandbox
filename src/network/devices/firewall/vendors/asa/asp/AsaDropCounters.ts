import { asaDropReason, ASA_DROP_REASONS, type AsaDropReason } from './AsaDropReasons';
import type { PacketContext } from '../../../pipeline/PacketContext';

const ROW_WIDTH = 78;

export type AsaDropSection = 'frame' | 'flow';
const TITLES: Readonly<Record<AsaDropSection, string>> = { frame: 'Frame drop:', flow: 'Flow drop:' };

export class AsaDropCounters {
  private readonly frames = new Map<string, number>();
  private readonly cleared: Partial<Record<AsaDropSection, string>> = {};

  count(context: PacketContext): AsaDropReason | undefined {
    const reason = asaDropReason(context);
    if (reason !== undefined) this.frames.set(reason.code, (this.frames.get(reason.code) ?? 0) + 1);
    return reason;
  }

  add({ code }: AsaDropReason): void { this.frames.set(code, (this.frames.get(code) ?? 0) + 1); }

  clear(sections: readonly AsaDropSection[], stamp: string): void {
    for (const section of sections) {
      if (section === 'frame') this.frames.clear();
      this.cleared[section] = stamp;
    }
  }

  render(sections: readonly AsaDropSection[], only?: string): string {
    return sections.map((section) => [
      TITLES[section], ...(section === 'frame' ? this.rows(only) : []), '', `Last clearing: ${this.cleared[section] ?? 'Never'}`,
    ].join('\n')).join('\n\n');
  }

  private rows(only: string | undefined): string[] {
    return ASA_DROP_REASONS.filter(({ code }) => this.frames.has(code) && (only === undefined || only === code)).map(({ code, text }) => {
      const label = `  ${text} (${code})`;
      return `${label}${String(this.frames.get(code)).padStart(Math.max(ROW_WIDTH - label.length, 2))}`;
    });
  }
}
