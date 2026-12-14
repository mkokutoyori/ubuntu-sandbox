import type { ChannelHandle } from '../channel/types';

const OPTIONS = new WeakMap<ChannelHandle, string>();

export function rememberChannelOptions(handle: ChannelHandle, options: string): void {
  if (options.trim() !== '') OPTIONS.set(handle, options);
}

export function allocatedChannelOptions(handles: Iterable<ChannelHandle>): string | undefined {
  for (const handle of handles) return OPTIONS.get(handle);
  return undefined;
}

export function allocatedChannelFormat(options: string | undefined): string | undefined {
  return /\bFORMAT\s+'([^']*)'/i.exec(options ?? '')?.[1];
}
