import { asaClock } from '../AsaClock';

const LONGEST = 1193 * 3600;

interface TimeoutPlace {
  readonly line: number;
  readonly initial: number;
  readonly least: number;
  readonly most: number;
  readonly zeroDisables?: boolean;
  readonly hiddenAtDefault?: boolean;
}

const place = (line: number, initial: number, least: number, most = LONGEST, zeroDisables = false): TimeoutPlace => ({ line, initial, least, most, zeroDisables });

export const ASA_TIMEOUT_PLACES = Object.freeze({
  xlate: place(1, 10800, 60),
  'pat-xlate': place(2, 30, 30, 300),
  conn: place(3, 3600, 300, LONGEST, true),
  'half-closed': place(3, 600, 30, LONGEST, true),
  udp: place(3, 120, 60, LONGEST, true),
  sctp: place(3, 120, 60),
  icmp: place(3, 2, 2),
  sunrpc: place(4, 600, 60, LONGEST, true),
  h323: place(4, 300, 0),
  h225: place(4, 3600, 0),
  mgcp: place(4, 300, 0),
  'mgcp-pat': place(4, 300, 0),
  sip: place(5, 1800, 300, LONGEST, true),
  sip_media: place(5, 120, 60, LONGEST, true),
  'sip-invite': place(5, 180, 60),
  'sip-disconnect': place(5, 120, 1, 600),
  'sip-provisional-media': place(6, 120, 60),
  uauth: place(6, 300, 0),
  'tcp-proxy-reassembly': place(7, 60, 10),
  'floating-conn': place(8, 0, 30, LONGEST, true),
  'conn-holddown': place(9, 15, 0, 15),
  'igp stale-route': place(10, 70, 10, 100),
  'icmp-error': { ...place(11, 0, 0, 60), hiddenAtDefault: true },
  'sip-callinit-timeout': { ...place(12, 32, 1), hiddenAtDefault: true },
}) satisfies Readonly<Record<string, TimeoutPlace>>;

export type AsaTimeoutName = keyof typeof ASA_TIMEOUT_PLACES;

export const ASA_TIMEOUT_NAMES = Object.keys(ASA_TIMEOUT_PLACES) as readonly AsaTimeoutName[];

export class AsaTimeouts {
  private readonly chosen = new Map<AsaTimeoutName, number>();
  uauthMode: 'absolute' | 'inactivity' = 'absolute';

  get(name: AsaTimeoutName): number { return this.chosen.get(name) ?? ASA_TIMEOUT_PLACES[name].initial; }

  idle(name: AsaTimeoutName): number { return this.get(name) || Number.POSITIVE_INFINITY; }

  set(name: AsaTimeoutName, seconds: number): boolean {
    const { least, most, zeroDisables }: TimeoutPlace = ASA_TIMEOUT_PLACES[name];
    const ceiling = name === 'icmp-error' ? Math.min(most, this.get('icmp')) : most;
    if (!(seconds === 0 && zeroDisables === true) && (seconds < least || seconds > ceiling)) return false;
    this.chosen.set(name, seconds);
    return true;
  }

  reset(name?: AsaTimeoutName): void {
    if (name === undefined || name === 'uauth') this.uauthMode = 'absolute';
    if (name === undefined) this.chosen.clear(); else this.chosen.delete(name);
  }

  lines(): string[] {
    const byLine = new Map<number, string>();
    for (const name of ASA_TIMEOUT_NAMES) {
      const { line, initial, hiddenAtDefault }: TimeoutPlace = ASA_TIMEOUT_PLACES[name];
      if (hiddenAtDefault === true && this.get(name) === initial) continue;
      const text = ` ${name} ${asaClock(this.get(name))}${name === 'uauth' ? ` ${this.uauthMode}` : ''}`;
      byLine.set(line, `${byLine.get(line) ?? 'timeout'}${text}`);
    }
    return [...byLine.values()];
  }
}
