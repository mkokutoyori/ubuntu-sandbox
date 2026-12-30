import StreamingWorker from '@/store/streamingWorker?worker&inline';
import type { SavedContent } from './savedContent';
import { streamedContent, type Streaming } from './streamed';

const MOST_HELPERS = 3;
const ASSUMED_PROCESSORS = 2;
const FIRST_QUESTION: Streaming = { form: 'text', content: '' };

class StreamingHelper {
  owed = 0;
  private readonly worker = new StreamingWorker();
  private readonly broken = new Promise<null>((resolve) => { this.worker.onerror = () => resolve(null); });

  async saved(wanted: Streaming): Promise<SavedContent | null> {
    const { port1, port2 } = new MessageChannel();
    const answered = new Promise<SavedContent | null>((resolve) => { port1.onmessage = ({ data }) => resolve(data); });
    this.owed += wanted.content.length;
    try {
      this.worker.postMessage(wanted, [port2]);
      return await Promise.race([answered, this.broken]);
    } finally {
      this.owed -= wanted.content.length;
      port1.close();
    }
  }

  close(): void {
    this.worker.terminate();
  }
}

function startedHelpers(most: number): StreamingHelper[] {
  if (typeof Worker === 'undefined') return [];
  const spare = (navigator.hardwareConcurrency || ASSUMED_PROCESSORS) - 1;
  try {
    return Array.from({ length: Math.min(most, Math.max(1, spare)) }, () => new StreamingHelper());
  } catch {
    return [];
  }
}

export class StreamingAside {
  private constructor(private readonly helpers: readonly StreamingHelper[]) {}

  static async answering(most = MOST_HELPERS): Promise<StreamingAside> {
    const started = startedHelpers(most);
    await Promise.all(started.map((helper) => helper.saved(FIRST_QUESTION)));
    return new StreamingAside(started);
  }

  async saved(wanted: Streaming): Promise<SavedContent> {
    const [first, ...others] = this.helpers;
    const freest = first && others.reduce((least, helper) => (helper.owed < least.owed ? helper : least), first);
    return await freest?.saved(wanted) ?? streamedContent(wanted);
  }

  close(): void {
    for (const helper of this.helpers) helper.close();
  }
}
