import type { FirewallLogRecord } from '../logging/FirewallLogStore';
import { recordField } from '../logging/FirewallLogStore';

export interface VariableSources {
  readonly record?: FirewallLogRecord;
  readonly logText: (record: FirewallLogRecord) => string;
  readonly results: string;
}

const VARIABLE = /%%(log|results)(?:\.([\w.-]+))?%%/g;

export function expandVariables(text: string, sources: VariableSources): string {
  return text.replace(VARIABLE, (_whole, source: string, property: string | undefined) => {
    if (source === 'log') {
      if (sources.record === undefined) return '';
      return property === undefined ? sources.logText(sources.record) : recordField(sources.record, property) ?? '';
    }
    return property === undefined ? sources.results : jsonProperty(sources.results, property);
  });
}

function jsonProperty(text: string, path: string): string {
  try {
    const value = path.split('.').reduce<unknown>(
      (held, key) => (typeof held === 'object' && held !== null ? (held as Record<string, unknown>)[key] : undefined), JSON.parse(text));
    if (value === undefined || value === null) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  } catch {
    return '';
  }
}
