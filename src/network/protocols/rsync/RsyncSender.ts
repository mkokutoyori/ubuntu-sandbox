import { binaryStringToBytes } from '@/crypto/encoding';
import { NO_SUMS, receiveSums, sendDelta } from './DeltaTransfer';
import { ITEM, type ItemContext } from './ItemLog';
import { fullName, lstat, secondsOf, type RsyncEntry, type RsyncStation } from './RsyncEntry';
import { RERR, RsyncExit, systemError } from './RsyncErrors';
import type { RsyncSettings } from './RsyncOptions';
import type { RsyncOutput } from './RsyncOutput';
import { MSG, NDX_DONE, type RsyncPeer } from './RsyncPeer';
import type { RsyncStats } from './RsyncStats';

export class RsyncSender {
  private deliveredCount = 0;

  constructor(
    private readonly station: RsyncStation, private readonly settings: RsyncSettings, private readonly peer: RsyncPeer, private readonly entries: readonly RsyncEntry[],
    private readonly output: RsyncOutput, private readonly stats: RsyncStats, private readonly context: (bytes: number) => ItemContext,
  ) {}

  async run(): Promise<void> {
    for (let phase = 0; phase < 2; phase++) {
      for (;;) {
        const index = await this.peer.readIndex();
        if (index === NDX_DONE) break;
        await this.answer(index);
      }
      this.peer.index(NDX_DONE);
      this.peer.flush();
    }
  }

  private async answer(index: number): Promise<void> {
    const entry = this.entries[index];
    if (entry === undefined) throw new RsyncExit(RERR.PROTOCOL, 'rsync.c(302)', [`Invalid file index: ${index} (0 - ${this.entries.length - 1}) [sender]`]);
    const flags = await this.peer.readShort();
    const hardLink = (flags & ITEM.HARD_LINK) === 0 ? undefined : await this.peer.readText();
    this.stats.countItem(entry, flags);
    if ((flags & ITEM.TRANSFER) === 0) { this.output.item(entry, flags, { ...this.context(0), hardLink }); return; }
    if (this.settings.dryRun) {
      this.output.item(entry, flags, this.context(0));
      this.peer.index(index);
      this.peer.short(flags);
      return;
    }
    const sums = await receiveSums(this.peer);
    const read = this.station.fs.readFile(entry.source);
    if (!read.ok) {
      this.output.transferError(systemError('sender', `send_files failed to open ${fullName(this.station, entry.source)}`,
        this.station.fs.getEntryType(entry.source) === null ? 'No such file or directory' : 'Permission denied'));
      this.peer.message(MSG.NO_SEND, String(index));
      return;
    }
    const before = this.peer.written;
    this.peer.index(index);
    this.peer.short(flags);
    sendDelta(this.peer, binaryStringToBytes(read.value), sums ?? NO_SUMS, this.settings.compress, this.stats.data);
    this.peer.flush();
    this.output.item(entry, flags, this.context(this.peer.written - before));
    this.deliveredCount++;
    this.output.progress(entry.size, this.deliveredCount, this.entries.length - index - 1, this.entries.length);
  }

  removeSource(index: number): void {
    const entry = this.entries[index];
    if (!this.settings.removeSourceFiles || entry === undefined || entry.kind === 'directory') return;
    const now = lstat(this.station, entry.source);
    if (now === null) return;
    if (entry.kind === 'file' && (now.size !== entry.size || secondsOf(now) !== entry.seconds)) {
      this.output.transferError(`ERROR: Skipping sender remove for changed file: ${entry.name}`);
      return;
    }
    if (!this.station.fs.deleteFile(entry.source).ok) this.output.transferError(systemError('sender', `sender failed to remove ${entry.name}`, 'Permission denied'));
    else if (this.settings.infoLevel('remove') > 0) this.output.info(`sender removed ${entry.name}`);
  }
}
