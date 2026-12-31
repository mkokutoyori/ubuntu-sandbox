import type { AsaDebugTracer } from './AsaDebugTracer';
import { ASA_DEBUG_TOPICS, enabledLine, topicsUnder, type AsaDebugTopic } from './AsaDebugTopics';

export class AsaDebugSession {
  private readonly levels = new Map<AsaDebugTopic, number>();
  private sink?: (line: string) => void;

  constructor(private readonly tracer: () => AsaDebugTracer) {}

  levelOf(topic: AsaDebugTopic): number { return this.levels.get(topic) ?? 0; }

  isIdle(): boolean { return this.levels.size === 0; }

  enable(topic: AsaDebugTopic, level: number): string {
    this.levels.set(topic, level);
    this.tracer().follow(this);
    return enabledLine(topic, level);
  }

  disable(topics: readonly AsaDebugTopic[]): void {
    for (const topic of topics) this.levels.delete(topic);
    this.tracer().follow(this);
  }

  show(words: string): string {
    if (words === '') return ASA_DEBUG_TOPICS.filter((topic) => this.levels.has(topic)).map((topic) => enabledLine(topic, this.levelOf(topic))).join('\n');
    return topicsUnder(words).map((topic) => (this.levels.has(topic) ? enabledLine(topic, this.levelOf(topic)) : `debug ${topic} is disabled.`)).join('\n');
  }

  open(sink: (line: string) => void): () => void {
    this.sink = sink;
    return () => { this.sink = undefined; this.disable(ASA_DEBUG_TOPICS); };
  }

  print(line: string): void { this.sink?.(line); }
}
