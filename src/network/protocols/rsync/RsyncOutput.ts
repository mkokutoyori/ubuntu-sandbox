import { bytesToFileText } from '@/crypto/encoding';
import { formattedItem, isShown, type ItemContext } from './ItemLog';
import type { RsyncEntry } from './RsyncEntry';
import { RsyncExit } from './RsyncErrors';
import type { RsyncSettings } from './RsyncOptions';
import { MSG, type RsyncPeer } from './RsyncPeer';

export interface RsyncOutput {
  info(line: string): void;
  error(line: string): void;
  transferError(line: string): void;
  item(entry: RsyncEntry, flags: number, context: ItemContext): void;
  progress(size: number, transferred: number, left: number, total: number): void;
  readonly failed: boolean;
}

export interface OutputChunk {
  readonly fd: 1 | 2;
  readonly text: string;
}

const withCommas = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function humanNumber(value: number, level: number): string {
  if (level < 2) return level === 0 ? String(value) : withCommas(String(value));
  const base = level === 2 ? 1000 : 1024;
  if (value < base) return String(value);
  let scaled = value / base;
  let unit = 0;
  while (scaled >= base && unit < 4) { scaled /= base; unit++; }
  return `${scaled.toFixed(2)}${'KMGTP'[unit]}`;
}

export function humanDecimal(value: number, level: number, digits: number): string {
  const [whole, fraction] = value.toFixed(digits).split('.');
  if (level < 2 || value < 1000) return `${level === 0 ? whole : withCommas(whole)}.${fraction}`;
  return humanNumber(Math.floor(value), level);
}

export class ClientOutput implements RsyncOutput {
  readonly chunks: OutputChunk[] = [];
  failed = false;

  constructor(private readonly settings: RsyncSettings, private readonly client: boolean) {}

  private print(fd: 1 | 2, text: string): void {
    this.chunks.push({ fd, text });
  }

  info(line: string): void {
    if (!this.settings.quiet) this.print(1, `${line}\n`);
  }

  error(line: string): void {
    this.print(2, `${line}\n`);
  }

  transferError(line: string): void {
    this.failed = true;
    this.error(line);
  }

  item(entry: RsyncEntry, flags: number, context: ItemContext): void {
    const { format, formatItemizes } = this.settings;
    if (this.client && format !== null && isShown(entry, flags, formatItemizes, context.hardLink)) this.info(formattedItem(format, entry, flags, context));
  }

  progress(size: number, transferred: number, left: number, total: number): void {
    if (!this.client || this.settings.quiet || this.settings.infoLevel('progress') === 0) return;
    this.print(1, `\r${humanNumber(size, this.settings.humanReadable).padStart(15)} 100%    0.00kB/s ${'0:00:00'.padStart(10)} (xfr#${transferred}, to-chk=${left}/${total})\n`);
  }

  listen(peer: RsyncPeer, deleted: (name: string) => void, succeeded: (index: number) => void): void {
    peer.onMessage = (tag, payload) => {
      const text = bytesToFileText(payload);
      if (tag === MSG.INFO) this.info(text);
      else if (tag === MSG.ERROR_XFER) this.transferError(text);
      else if (tag === MSG.ERROR || tag === MSG.WARNING) this.error(text);
      else if (tag === MSG.DELETED) deleted(text);
      else if (tag === MSG.SUCCESS) succeeded(Number(text));
      else if (tag === MSG.NO_SEND) this.failed = true;
      else if (tag === MSG.ERROR_EXIT) throw new RsyncExit(Number(text), '');
    };
  }
}

export class PeerOutput implements RsyncOutput {
  failed = false;

  constructor(private readonly peer: RsyncPeer, private readonly logged: (entry: RsyncEntry, flags: number, context: ItemContext) => void) {}

  info(line: string): void {
    this.peer.message(MSG.INFO, line);
  }

  error(line: string): void {
    this.peer.message(MSG.ERROR, line);
  }

  transferError(line: string): void {
    this.failed = true;
    this.peer.message(MSG.ERROR_XFER, line);
  }

  item(entry: RsyncEntry, flags: number, context: ItemContext): void {
    this.logged(entry, flags, context);
  }

  progress(): void {
    return undefined;
  }
}
