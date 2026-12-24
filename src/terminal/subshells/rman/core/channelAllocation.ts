import type { IChannelPool } from '../channel/IChannelPool';
import type { ChannelHandle } from '../channel/types';
import type { RmanConfigSnapshot } from '../session/RmanConfig';

const OPTIONS = new WeakMap<ChannelHandle, string>();

export const FIRST_AUTOMATIC_CHANNEL = 'ORA_DISK_1';

export function automaticChannelOpening(pool: Pick<IChannelPool, 'sidOf'> | undefined): string[] {
  return [`allocated channel: ${FIRST_AUTOMATIC_CHANNEL}`, `channel ${FIRST_AUTOMATIC_CHANNEL}: SID=${pool?.sidOf(FIRST_AUTOMATIC_CHANNEL) ?? 0} device type=DISK`];
}

export function rememberChannelOptions(handle: ChannelHandle, options: string): void {
  if (options.trim() !== '') OPTIONS.set(handle, options);
}

function formatOf(options: string | undefined): string | undefined {
  return /\bFORMAT\s+'([^']*)'/i.exec(options ?? '')?.[1];
}

export interface ChannelSettings {
  readonly options: string | undefined;
  readonly format: string | undefined;
}

export interface JobChannel extends ChannelSettings {
  readonly name: string;
}

export function channelsInForce(
  allocated: ReadonlyMap<string, ChannelHandle> | undefined, configured: RmanConfigSnapshot | undefined,
): ReadonlyArray<JobChannel> {
  if (allocated !== undefined && allocated.size > 0) {
    return [...allocated].map(([name, handle]) => {
      const options = OPTIONS.get(handle);
      return { name, options, format: formatOf(options) };
    });
  }
  return Array.from({ length: configured?.deviceParallelism ?? 1 }, (_, index) => {
    const numbered = configured?.channelOptions.get(String(index + 1));
    return {
      name: `ORA_DISK_${index + 1}`,
      options: numbered ?? configured?.channelOptions.get(''),
      format: numbered === undefined ? configured?.channelFormat : formatOf(numbered),
    };
  });
}

export function channelSettingsInForce(
  allocated: ReadonlyMap<string, ChannelHandle> | undefined, configured: RmanConfigSnapshot | undefined,
): ChannelSettings {
  const [first] = channelsInForce(allocated, configured);
  return { options: first.options, format: first.format };
}
