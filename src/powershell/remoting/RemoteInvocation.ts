import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { RemoteScript, RemoteStreamItem } from '@/powershell/runtime/PSRuntime';
import { decodeWireValue, encodeWireValue, type WireValue } from './WireValue';

export interface ScriptHost {
  beginScript(request: RemoteScript): RemoteStreamItem[] | null;
  finishScript(): Promise<RemoteStreamItem[]>;
  setVariable(name: string, value: PSValue): void;
}

function wireList(raw: unknown): PSValue[] {
  return Array.isArray(raw) ? raw.map(item => decodeWireValue(item as WireValue)) : [];
}

export function encodeInvocation(request: RemoteScript): Record<string, unknown> {
  return {
    script: request.script,
    arguments: request.arguments.map(value => encodeWireValue(value)),
    input: request.input.map(value => encodeWireValue(value)),
    variables: Object.entries(request.variables).map(([name, value]) => [name, encodeWireValue(value)]),
  };
}

export function decodeInvocation(raw: Record<string, unknown>): RemoteScript {
  const variables = Array.isArray(raw.variables) ? raw.variables as Array<[string, WireValue]> : [];
  return {
    script: String(raw.script ?? ''),
    arguments: wireList(raw.arguments),
    input: wireList(raw.input),
    variables: Object.fromEntries(variables.map(([name, value]) => [name, decodeWireValue(value)])),
  };
}

export function encodeItems(items: readonly RemoteStreamItem[]): Record<string, unknown> {
  return { ok: true, items: items.map(item => ({ kind: item.kind, value: encodeWireValue(item.value), text: item.text })) };
}

export function decodeItems(reply: Record<string, unknown>): RemoteStreamItem[] {
  if (!Array.isArray(reply.items)) return [];
  return (reply.items as Array<{ kind: RemoteStreamItem['kind']; value: WireValue; text?: string }>)
    .map(item => ({ kind: item.kind, value: decodeWireValue(item.value), ...(item.text === undefined ? {} : { text: item.text }) }));
}
