import type { RsyncEntry, EntryKind } from './RsyncEntry';
import { humanDecimal, humanNumber } from './RsyncOutput';
import type { RsyncSettings } from './RsyncOptions';
import { ITEM } from './ItemLog';

type KindCounts = Record<EntryKind, number>;
const none = (): KindCounts => ({ file: 0, directory: 0, symlink: 0 });

export class RsyncStats {
  files = none();
  created = none();
  deleted = none();
  transferred = 0;
  totalSize = 0;
  transferredSize = 0;
  readonly data = { literal: 0, matched: 0 };
  listBytes = 0;

  countList(entries: readonly RsyncEntry[]): void {
    for (const { kind, size } of entries) {
      this.files[kind]++;
      if (kind !== 'directory') this.totalSize += size;
    }
  }

  countItem(entry: RsyncEntry, flags: number): void {
    if ((flags & ITEM.IS_NEW) !== 0) this.created[entry.kind]++;
    if ((flags & ITEM.TRANSFER) === 0) return;
    this.transferred++;
    this.transferredSize += entry.size;
  }

  lines(settings: RsyncSettings, written: number, read: number, seconds: number): string[] {
    const level = settings.infoLevel('stats');
    const human = (value: number): string => humanNumber(value, settings.humanReadable);
    const comma = (value: number): string => humanNumber(value, Math.min(1, settings.humanReadable));
    const counted = (label: string, { file, directory, symlink }: KindCounts): string => {
      const parts = [['reg', file], ['dir', directory], ['link', symlink]].filter(([, count]) => count !== 0).map(([name, count]) => `${name}: ${comma(count as number)}`);
      return `${label}: ${comma(file + directory + symlink)}${parts.length === 0 ? '' : ` (${parts.join(', ')})`}`;
    };
    const detailed = level < 2 ? [] : [
      '', counted('Number of files', this.files), counted('Number of created files', this.created), counted('Number of deleted files', this.deleted),
      `Number of regular files transferred: ${comma(this.transferred)}`, `Total file size: ${human(this.totalSize)} bytes`,
      `Total transferred file size: ${human(this.transferredSize)} bytes`, `Literal data: ${human(this.data.literal)} bytes`, `Matched data: ${human(this.data.matched)} bytes`,
      `File list size: ${human(this.listBytes)}`, 'File list generation time: 0.001 seconds', 'File list transfer time: 0.000 seconds',
      `Total bytes sent: ${human(written)}`, `Total bytes received: ${human(read)}`,
    ];
    if (level < 1) return detailed;
    return [
      ...detailed, '',
      `sent ${human(written)} bytes  received ${human(read)} bytes  ${humanDecimal((written + read) / (0.5 + seconds), settings.humanReadable, 2)} bytes/sec`,
      `total size is ${human(this.totalSize)}  speedup is ${humanDecimal(this.totalSize / Math.max(1, written + read), Math.min(1, settings.humanReadable), 2)}${settings.dryRun ? ' (DRY RUN)' : ''}`,
    ];
  }
}
