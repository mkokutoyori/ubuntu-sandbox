import type { EventLogEntry } from '../PSEventLogProvider';

type EventFields = Readonly<Record<string, string>>;
type WordedEvent = Pick<EventLogEntry, 'source' | 'eventId' | 'message' | 'data'>;

export interface EventWording {
  readonly literals: readonly string[];
  readonly fields: readonly string[];
}

interface KnownWordings {
  seen: number;
  latest: string;
  readonly wordings: EventWording[];
}

const REPEATS_BEFORE_LEARNING = 3;
const MOST_WORDINGS = 8;
const SHORTEST_FIELD = 3;

export function worded({ literals, fields }: EventWording, data: EventFields): string {
  let message = literals[0];
  for (let index = 0; index < fields.length; index++) message += data[fields[index]] + literals[index + 1];
  return message;
}

function wordingOf(message: string, data: EventFields): EventWording {
  const names = Object.keys(data).filter((name) => data[name].length >= SHORTEST_FIELD).sort((left, right) => data[right].length - data[left].length);
  let literals = [message];
  let fields: string[] = [];
  for (const name of names) {
    const nextLiterals: string[] = [];
    const nextFields: string[] = [];
    literals.forEach((literal, index) => {
      const around = literal.split(data[name]);
      nextLiterals.push(...around);
      nextFields.push(...around.slice(1).map(() => name), ...fields.slice(index, index + 1));
    });
    literals = nextLiterals;
    fields = nextFields;
  }
  return { literals, fields };
}

export class EventWordings {
  private readonly known = new Map<string, KnownWordings>();

  heldFor(event: WordedEvent): string | EventWording {
    const key = `${event.eventId} ${event.source}`;
    let known = this.known.get(key);
    if (known === undefined) this.known.set(key, known = { seen: 0, latest: '', wordings: [] });
    const wording = this.wordingAmong(known, event);
    if (wording !== null) return wording;
    if (known.latest !== event.message) known.latest = event.message;
    return known.latest;
  }

  private wordingAmong(known: KnownWordings, { message, data }: WordedEvent): EventWording | null {
    if (data === undefined) return null;
    known.seen++;
    const fitting = known.wordings.find((wording) => worded(wording, data) === message);
    if (fitting !== undefined) return fitting;
    if (known.seen <= REPEATS_BEFORE_LEARNING || known.wordings.length === MOST_WORDINGS) return null;
    const learned = wordingOf(message, data);
    if (learned.fields.length === 0) return null;
    known.wordings.push(learned);
    return learned;
  }
}
