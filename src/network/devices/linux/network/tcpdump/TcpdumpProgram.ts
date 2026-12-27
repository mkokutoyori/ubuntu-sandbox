import type { TimeZone } from '@/network/core/time/TimeZone';
import type { CaptureFrame } from './CaptureFrame';
import type { CaptureNames } from './TcpdumpNames';

export interface TcpdumpDeps {
  capturePermitted: boolean;
  interfaceNames(): string[];
  interfaceExists(name: string): boolean;
  interfaceUp(name: string): boolean;
  interfaceCarrier?(name: string): boolean;
  interfaceMac?(name: string): string | null;
  interfaceNetwork?(name: string): { address: string; mask: string } | null;
  openCapture(iface: string, sink: (frame: CaptureFrame) => void): () => void;
  now(): Date;
  zone(): TimeZone;
  delay(ms: number): Promise<void>;
  onCancelRequested(cb: () => void): () => void;
  runsSupervised?(): boolean;
  interruptEchoed?(): boolean;
  runsDetached?(): boolean;
  onListening?(): void;
  readFile(path: string): string | null;
  writeFile(path: string, content: string, asUser?: string): boolean;
  writeRefusal(path: string, asUser?: string): string | null;
  userExists?(name: string): boolean;
  names?: CaptureNames;
  stream?: { line(text: string, fd: 1 | 2): void };
}

export interface TranscriptEntry {
  fd: 1 | 2;
  text: string;
  blank?: true;
}

export interface TcpdumpResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  transcript: TranscriptEntry[];
}

export function withFinalTerminator(text: string): string {
  return text.endsWith('\n') ? `${text}\n` : text;
}

export function interleaveTcpdumpStreams(result: TcpdumpResult): string {
  return withFinalTerminator(result.transcript.filter((e) => e.text.length > 0 || e.blank).map((e) => e.text).join('\n'));
}

type TcpdumpRunner = typeof import('./TcpdumpRunner');

let runner: TcpdumpRunner | null = null;
let loading: Promise<TcpdumpRunner> | null = null;

export function registerTcpdumpRunner(loaded: TcpdumpRunner): void {
  runner = loaded;
}

export function __forgetTcpdumpRunner(): void {
  runner = null;
}

function loadTcpdumpRunner(): Promise<TcpdumpRunner> {
  loading ??= import('./TcpdumpRunner').then((loaded) => {
    runner = loaded;
    return loaded;
  }).finally(() => { loading = null; });
  return loading;
}

export function tcpdumpWantedBy(line: string): Promise<unknown> | null {
  return runner === null && /(?:^|[^\w-])tcpdump(?![\w-])/.test(line) ? loadTcpdumpRunner() : null;
}

export async function runTcpdump(tokens: string[], deps: TcpdumpDeps): Promise<TcpdumpResult> {
  return (runner ?? await loadTcpdumpRunner()).runTcpdump(tokens, deps);
}
