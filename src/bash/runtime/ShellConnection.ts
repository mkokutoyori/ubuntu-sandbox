import type { Errno } from '@/network/core/Errno';

export interface NetworkPath {
  readonly protocol: 'tcp' | 'udp';
  readonly host: string;
  readonly service: string;
}

export interface ShellConnection {
  readonly protocol: 'tcp' | 'udp';
  readonly name: string;
  readonly finished: boolean;
  readonly failure: string | undefined;
  send(text: string): Errno | null;
  receive(): readonly string[];
  whenChanged(handler: () => void): () => void;
  close(): void;
}

export type ConnectionAttempt =
  | { readonly kind: 'open'; readonly connection: ShellConnection }
  | { readonly kind: 'unresolved'; readonly name: string; readonly reason: string }
  | { readonly kind: 'refused'; readonly errno: Errno };

export type WhenInterrupted = (handler: () => void) => () => void;

export interface InputWait {
  readonly satisfied: () => boolean;
  readonly limitMs: number | null;
  readonly whenInterrupted: WhenInterrupted;
}

export type WaitOutcome = 'satisfied' | 'expired' | 'interrupted';

export interface ShellNetwork {
  connect(path: NetworkPath): ConnectionAttempt;
  connectPatiently(path: NetworkPath, whenInterrupted: WhenInterrupted): Promise<ConnectionAttempt | 'interrupted'>;
  waitForInput(connection: ShellConnection, wait: InputWait): Promise<WaitOutcome>;
}

const NETWORK_PATH = /^\/dev\/(tcp|udp)\/([^/]*)\/(.*)$/s;

export function networkPath(target: string): NetworkPath | null {
  const match = NETWORK_PATH.exec(target);
  return match === null ? null : { protocol: match[1] === 'udp' ? 'udp' : 'tcp', host: match[2], service: match[3] };
}

export function mentionsNetworkPath(text: string): boolean {
  return /\/dev\/(tcp|udp)\//.test(text);
}
