import type { RmanCommandContext } from '../commands/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import type { RmanError } from './RmanError';
import { channelsInForce } from './channelAllocation';
import { credentialsOf, identifierOf, NO_IDENTIFIER } from './connectString';
import { RMAN_ERRORS, rmanMessage, rmanStack } from './RmanMessages';

const CONNECT_OPERAND = /\bCONNECT\s+(?:'([^']*)'|"([^"]*)")/i;
const OPENS_THE_CHANNELS = /^(?:BACKUP|RESTORE|RECOVER|VALIDATE|CROSSCHECK|DELETE|CONVERT|DUPLICATE|CHANGE\b.*\b(?:CROSSCHECK|DELETE|VALIDATE))\b/i;

export function channelConnectionRefusal(channel: string, options: string | undefined, ctx: Pick<IRmanOracleContext, 'connectPeer'>): RmanError | null {
  const operand = CONNECT_OPERAND.exec(options ?? '');
  const connectString = operand?.[1] ?? operand?.[2] ?? '';
  const identifier = identifierOf(connectString);
  if (identifier === undefined) return null;
  const outcome = ctx.connectPeer?.(identifier, credentialsOf(connectString)) ?? { ok: false as const, error: NO_IDENTIFIER };
  if (outcome.ok === false) return rmanStack(rmanMessage(RMAN_ERRORS.RMAN_12001, channel), RMAN_ERRORS.RMAN_10008, RMAN_ERRORS.RMAN_10003, outcome.error);
  outcome.context.disconnect?.();
  return null;
}

export function configuredConnectionRefusal(statement: string, { userChannels, config, ctx }: Pick<RmanCommandContext, 'userChannels' | 'config' | 'ctx'>): RmanError | null {
  if (!OPENS_THE_CHANNELS.test(statement) || (userChannels?.size ?? 0) > 0) return null;
  for (const { name, options } of channelsInForce(undefined, config?.snapshot())) {
    const refusal = channelConnectionRefusal(name, options, ctx);
    if (refusal !== null) return refusal;
  }
  return null;
}
