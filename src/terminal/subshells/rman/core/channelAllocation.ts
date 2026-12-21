import type { ChannelHandle } from '../channel/types';
import type { RmanConfigSnapshot } from '../session/RmanConfig';

const OPTIONS = new WeakMap<ChannelHandle, string>();

export function rememberChannelOptions(handle: ChannelHandle, options: string): void {
  if (options.trim() !== '') OPTIONS.set(handle, options);
}

function allocatedChannelOptions(handles: Iterable<ChannelHandle>): string | undefined {
  for (const handle of handles) return OPTIONS.get(handle);
  return undefined;
}

function allocatedChannelFormat(options: string | undefined): string | undefined {
  return /\bFORMAT\s+'([^']*)'/i.exec(options ?? '')?.[1];
}

export interface ChannelSettings {
  readonly options: string | undefined;
  readonly format: string | undefined;
}

export function channelSettingsInForce(
  allocated: ReadonlyMap<string, ChannelHandle> | undefined, configured: RmanConfigSnapshot | undefined,
): ChannelSettings {
  if (allocated !== undefined && allocated.size > 0) {
    const options = allocatedChannelOptions(allocated.values());
    return { options, format: allocatedChannelFormat(options) };
  }
  return { options: configured?.channelOptions.get('') ?? configured?.channelOptions.get('1'), format: configured?.channelFormat };
}
