import type { AsaDebugHost } from '@/cli/vendors/asa/asaDebugFamily';
import type { AsaDebugSession } from './AsaDebugSession';
import { ASA_DEBUG_TOPICS, DEFAULT_DEBUG_LEVEL, topicsUnder, type AsaDebugTopic } from './AsaDebugTopics';

export class AsaDebugCommands implements AsaDebugHost {
  constructor(private readonly session: AsaDebugSession) {}

  debug(topic: AsaDebugTopic, level: string | undefined): string { return this.session.enable(topic, level === undefined ? DEFAULT_DEBUG_LEVEL : Number(level)); }

  debugAll(): string { return ASA_DEBUG_TOPICS.map((topic) => this.session.enable(topic, DEFAULT_DEBUG_LEVEL)).join('\n'); }

  undebug(words: string): string { this.session.disable(topicsUnder(words)); return ''; }

  showDebug(words: string): string { return this.session.show(words); }
}
