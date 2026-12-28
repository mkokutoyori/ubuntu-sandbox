import type { JournalImage } from './format/JournalImage';
import type { JournalField, JournalRecord } from './JournalRecord';

export class StoredRecord implements JournalRecord {
  private read: readonly JournalField[] | null = null;

  constructor(private readonly image: JournalImage, private readonly entry: number, readonly seqnumId: string, readonly bootId: string) {}

  get fields(): readonly JournalField[] {
    this.read ??= this.image.entryFields(this.entry);
    return this.read;
  }

  get realtimeUsec(): number {
    return this.image.realtimeOf(this.entry);
  }

  get monotonicUsec(): number {
    return this.image.monotonicOf(this.entry);
  }

  get seqnum(): number {
    return this.image.seqnumOf(this.entry);
  }

  get xorHash(): string {
    return this.image.xorHashOf(this.entry).toString(16);
  }
}
