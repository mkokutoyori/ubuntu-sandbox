import type { EntryType, EventLogEntry } from '../PSEventLogProvider';
import { worded, type EventWording, type EventWordings } from './EventWordings';

export type SavedEvent = Omit<EventLogEntry, 'timeGenerated'> & { readonly timeGenerated: Date | string };

export class StoredEvent implements EventLogEntry {
  index: number;
  readonly entryType: EntryType;
  readonly source: string;
  readonly eventId: number;
  readonly category: string;
  data: Record<string, string> | undefined;
  readonly userSid: string | undefined;
  private at: number;
  private wording: string | EventWording;

  constructor(entry: SavedEvent, wordings: EventWordings) {
    this.index = entry.index;
    this.entryType = entry.entryType;
    this.source = entry.source;
    this.eventId = entry.eventId;
    this.category = entry.category;
    this.data = entry.data;
    this.userSid = entry.userSid;
    this.at = typeof entry.timeGenerated === 'string' ? Date.parse(entry.timeGenerated) : entry.timeGenerated.getTime();
    this.wording = wordings.heldFor(entry);
  }

  get timeGenerated(): Date {
    return new Date(this.at);
  }

  set timeGenerated(date: Date) {
    this.at = date.getTime();
  }

  get message(): string {
    return typeof this.wording === 'string' ? this.wording : worded(this.wording, this.data ?? {});
  }

  describe(message: string, data: Record<string, string> | undefined): void {
    this.data = data;
    this.wording = message;
  }

  toJSON(): EventLogEntry {
    const { index, timeGenerated, entryType, source, eventId, category, message, data, userSid } = this;
    return { index, timeGenerated, entryType, source, eventId, category, message, data, ...(userSid === undefined ? {} : { userSid }) };
  }
}
