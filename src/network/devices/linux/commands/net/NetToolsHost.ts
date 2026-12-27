import { inetAton } from '@/network/core/InetAton';
import type { IPAddress } from '@/network/core/types';
import type { LinuxCommandContext } from '../LinuxCommandContext';

const TEMPORARY_FAILURE = 'Temporary failure in name resolution';

export class NetToolsExit extends Error {
  constructor(readonly exitCode: number, readonly stderr: string, readonly stdout = '') { super(stderr); }
}

export interface NetToolsResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export async function resolveOperand(ctx: LinuxCommandContext, name: string, status: number): Promise<IPAddress> {
  const literal = inetAton(name);
  if (literal !== null) return literal;
  const address = await ctx.net.resolveHostname(name);
  if (address !== null) return address;
  const temporary = ctx.net.lookupFailure(name) === TEMPORARY_FAILURE;
  throw new NetToolsExit(status, `${name}: ${temporary ? 'Host name lookup failure' : 'Unknown host'}`);
}

export async function settled(run: () => Promise<string>): Promise<NetToolsResult> {
  try {
    return { output: await run(), stderr: '', exitCode: 0 };
  } catch (error) {
    if (!(error instanceof NetToolsExit)) throw error;
    return { output: error.stdout, stderr: error.stderr, exitCode: error.exitCode };
  }
}

export const spoken = ({ output, stderr }: NetToolsResult): string => [output, stderr].filter(Boolean).join('\n');
