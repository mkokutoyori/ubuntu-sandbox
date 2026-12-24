import type { ToolOutput } from '../../../kerberos/Krb5ToolOutput';
import type { LinuxCommandContext } from '../../LinuxCommandContext';
import type { ResolvedService } from '../../../net/ResolvedService';
import type { SystemdPalette } from '../../../systemd/SystemdColors';
import type { ResolvectlSettings } from './ResolvectlArguments';

const LOOPBACK = 'lo';
const DEFAULT_COLUMNS = 80;

export interface ResolvectlRun {
  readonly ctx: LinuxCommandContext;
  readonly service: ResolvedService;
  readonly settings: ResolvectlSettings;
  readonly palette: SystemdPalette;
  readonly out: ToolOutput;
  readonly onTerminal: boolean;
}

export function columnsOf({ ctx, onTerminal }: ResolvectlRun): number {
  return onTerminal ? ctx.executor.terminalColumns() : DEFAULT_COLUMNS;
}

export function linksOf(ctx: LinuxCommandContext): string[] {
  return [...ctx.net.getPorts().keys()].filter((name) => name !== LOOPBACK).sort((a, b) => ctx.net.getIfIndex(a) - ctx.net.getIfIndex(b));
}

export function linkNamed(ctx: LinuxCommandContext, word: string): string | null {
  if (ctx.net.getPorts().has(word)) return word;
  return [...ctx.net.getPorts().keys()].find((name) => String(ctx.net.getIfIndex(name)) === word) ?? null;
}

export function isLoopback(link: string): boolean {
  return link === LOOPBACK;
}
