import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import type { AsaMaintenanceHost } from '@/cli/vendors/asa/asaMaintenanceFamily';
import { CliIncomplete, CliInvalidInput } from '@/network/devices/shells/cli/CliDiagnostic';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_NO_RELOAD } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { confirmation } from '../files/AsaCopy';
import { nextClock } from '../time/AsaDeviceClock';

const LONGEST_MS = 86_400_000;
const MINUTE_MS = 60_000;

interface ReloadRequest {
  readonly cancels: boolean;
  readonly unasked: boolean;
  readonly saves: boolean;
  readonly delayMs?: number;
}

const delayTyped = (word: string): number | undefined => {
  const typed = /^(?:(\d{1,2}):)?(\d{1,4})$/.exec(word);
  if (typed === null || (typed[1] !== undefined && Number(typed[2]) > 59)) return undefined;
  const delay = (Number(typed[1] ?? 0) * 60 + Number(typed[2])) * MINUTE_MS;
  return delay > 0 && delay <= LONGEST_MS ? delay : undefined;
};

const counted = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;

export class AsaReload implements AsaMaintenanceHost {
  constructor(private readonly fw: AsaFirewall, private readonly save: () => string) {}

  private parse(text: string | undefined): ReloadRequest {
    const words = WordCursor.of(text);
    let request: ReloadRequest = { cancels: false, unasked: false, saves: false };
    if (words.accept('cancel')) { words.finish(); return { ...request, cancels: true }; }
    while (!words.done()) {
      if (words.accept('noconfirm')) request = { ...request, unasked: true };
      else if (words.accept('save-config')) request = { ...request, saves: true };
      else if (words.accept('quick')) continue;
      else if (words.accept('max-hold-time')) words.require(delayTyped);
      else if (request.delayMs === undefined && words.accept('in')) request = { ...request, delayMs: words.require(delayTyped) };
      else if (request.delayMs === undefined && words.accept('at')) request = { ...request, delayMs: this.until(words) };
      else { words.take(); words.refuse(); }
    }
    return request;
  }

  private until(words: WordCursor): number {
    const clock = words.require((word) => (/^\d{1,2}:\d{2}$/.test(word) ? word : undefined));
    const dated = words.after(1) !== undefined && [words.peek()!, words.after(1)!].some((word) => /^\d{1,2}$/.test(word)) ? [words.take(), words.take()] : undefined;
    const at = nextClock(clock, dated, this.fw.localNow());
    const delay = at === undefined ? undefined : at - this.fw.localNow();
    if (delay === undefined || delay > LONGEST_MS) words.refuse();
    return delay!;
  }

  reload(text: string | undefined): string {
    const request = this.parse(text);
    if (request.cancels) return this.fw.cancelReload() ? '' : ASA_NO_RELOAD;
    if (request.saves) this.save();
    if (request.delayMs === undefined) this.fw.rebootNow();
    else this.fw.reloadIn(request.delayMs);
    return '';
  }

  showReload(): string {
    const at = this.fw.reloadPlannedAt();
    if (at === undefined) return ASA_NO_RELOAD;
    const left = Math.ceil((at - this.fw.now()) / MINUTE_MS);
    const [time, zone, weekday, month, day] = this.fw.deviceClock().weekdayStamp(at).split(' ');
    const hours = Math.floor(left / 60);
    return `Reload scheduled for ${time} ${zone} ${weekday} ${month} ${day} (in ${hours === 0 ? '' : `${counted(hours, 'hour')} and `}${counted(left % 60, 'minute')})`;
  }

  dialogue(text: string): CommandInteractionPlan | null {
    try {
      const request = this.parse(text);
      if (request.unasked || request.cancels) return null;
    } catch (refused) {
      if (refused instanceof CliIncomplete || refused instanceof CliInvalidInput) return null;
      throw refused;
    }
    return {
      steps: [
        ...confirmation(() => 'Proceed with reload? [confirm]', 'confirmed'),
        { kind: 'run', run: async (rt) => { const said = await rt.exec(`reload ${text} noconfirm`); if (said !== '') rt.output(said); } },
        { kind: 'label', name: 'over' },
      ],
    };
  }
}
