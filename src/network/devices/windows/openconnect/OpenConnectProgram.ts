import type { IPAddress } from '@/network/core/types';
import { OpenConnectClient, type OpenConnectHost } from '@/network/sslvpn/openconnect/OpenConnectClient';
import { readOptions } from '@/network/sslvpn/openconnect/OpenConnectOptions';
import { openConnectForWindows } from '@/network/sslvpn/openconnect/OpenConnectTexts';
import { typedAnswers, VpnDaemon, vpnTerminal, type AskUser, type ReadyVpnClient, type VpnProcess } from '@/network/sslvpn/VpnClientProcess';
import type { TunInterface } from '@/network/sslvpn/VpnInterface';
import type { VpnClientHandoff } from '@/network/devices/linux/InteractiveHandoff';
import { WindowsVpncScript, type WindowsScriptHost } from './WindowsVpncScript';

export const OPENCONNECT_DIRECTORY = 'C:\\Program Files\\OpenConnect';
const BUILD = openConnectForWindows(`${OPENCONNECT_DIRECTORY}\\vpnc-script-win.js`);
const ACCESS_DENIED = 'Access is denied.';
const WINTUN_IS_EXPERIMENTAL = 'WARNING: Support for Wintun is experimental and may be unstable. If you\n  encounter problems, install the TAP-Windows driver instead. See\n  https://www.infradead.org/openconnect/building.html';

export interface OpenConnectMachine {
  readonly tcp: OpenConnectHost['tcp'];
  readonly resolve: OpenConnectHost['resolve'];
  readonly trustAnchors: OpenConnectHost['trustAnchors'];
  readonly readFile: OpenConnectHost['readFile'];
  readonly nowMs: () => number;
  readonly clockText: () => string;
  readonly after: OpenConnectHost['after'];
  readonly pathMtu: (gateway: IPAddress) => number;
  readonly udpConnect: (pid: number, ...request: Parameters<OpenConnectHost['udpConnect']>) => ReturnType<OpenConnectHost['udpConnect']>;
  readonly mayCreateAdapters: () => boolean;
  readonly createAdapter: (alias: string) => TunInterface;
  readonly script: Omit<WindowsScriptHost, 'echo'>;
  readonly spawn: (commandLine: string) => VpnProcess;
}

interface Refusal { readonly output: string; readonly exitCode: number }

const isReady = (prepared: ReadyVpnClient | Refusal): prepared is ReadyVpnClient => 'open' in prepared;

function prepare(machine: OpenConnectMachine, args: readonly string[], print: (line: string) => void): ReadyVpnClient | Refusal {
  const line = readOptions(args, machine.readFile, BUILD);
  if (line.kind === 'version') return { output: BUILD.versionText, exitCode: 0 };
  if (line.kind === 'refused') return { output: `${line.complaint === null ? '' : `${line.complaint}\n`}${line.usage ? BUILD.usage : ''}`, exitCode: 1 };
  const { settings, notices } = line;
  for (const notice of notices) print(notice);
  let client: OpenConnectClient | null = null;
  const progress = (level: number, text: string): void => { if (level <= settings.verbosity) print(`${settings.timestamps ? `[${machine.clockText()}] ` : ''}${text}`); };
  return {
    title: ['openconnect', ...args].join(' '), persistSeconds: 0, mayRun: () => true, failureCode: () => client?.exitCode ?? 1,
    open: (pid, ask) => {
      const { tcp, resolve, trustAnchors, readFile, nowMs, after, pathMtu } = machine;
      return (client = new OpenConnectClient({
        tcp, resolve, trustAnchors, readFile, nowMs, after, pathMtu, ask, print, progress, detach: () => undefined,
        udpConnect: (...request) => machine.udpConnect(pid, ...request),
        inputEnded: 'fgetws() failed: The operation completed successfully.',
        interfaceRefusal: `Could not create Wintun adapter '${settings.interfaceName ?? settings.host}': ${ACCESS_DENIED}\nAccess denied creating Wintun adapter. Are you running with Administrator privileges?`,
        createInterface: (wanted, server) => {
          if (!machine.mayCreateAdapters()) return null;
          const adapter = machine.createAdapter(wanted ?? server);
          progress(0, `Using Wintun device '${machine.script.interfaceAlias(adapter.name)}', index ${machine.script.interfaceIndex(adapter.name)}`);
          progress(0, WINTUN_IS_EXPERIMENTAL);
          return adapter;
        },
        tunnelScript: (device, tunnel, mtu) => new WindowsVpncScript({ ...machine.script, echo: print }, device, tunnel, mtu),
      }, settings));
    },
  };
}

export async function runOpenConnect(machine: OpenConnectMachine, args: readonly string[], stdin?: string): Promise<Refusal> {
  const lines: string[] = [];
  const shown = (): string => lines.map((line) => `${line}\n`).join('');
  const ready = prepare(machine, args, (line) => { lines.push(line); });
  if (!isReady(ready)) return { ...ready, output: shown() + ready.output };
  const ask: AskUser = typedAnswers(stdin, (prompt) => { lines.push(prompt); });
  const daemon = new VpnDaemon(machine.spawn(ready.title), ready, ask);
  let exitCode = 0;
  daemon.onEnd((code) => { exitCode = code; });
  await daemon.start();
  return { output: shown(), exitCode };
}

export function openConnectOnConsole(machine: OpenConnectMachine, args: readonly string[]): { readonly output: string; readonly handoff?: VpnClientHandoff } {
  const session = vpnTerminal((line) => prepare(machine, args, line), isReady, machine.spawn, machine.mayCreateAdapters());
  const early = session.early.map((line) => `${line}\n`).join('');
  return 'refusal' in session ? { output: early + session.refusal.output } : { output: early, handoff: session.handoff };
}
