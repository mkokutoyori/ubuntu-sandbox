import { belongsTo } from '@/network/devices/deviceFamilies';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { planLinuxStream, type StreamPlan } from '@/terminal/streams/LinuxStreamPlans';
import type { SshInteractiveShellHooks } from './SshInteractiveShell';
import { SCREEN_REPAINT_MARK } from './SshScreenRepaint';

const REDIRECTS_OR_DETACHES = /[<>]|(?<!&)&(?!&)/;

export function planRemoteLinuxStream(device: unknown, line: string, hooks: SshInteractiveShellHooks): StreamPlan | null {
  const session = hooks.session as LinuxShellSession | undefined;
  if (!belongsTo('LinuxMachine', device) || session === undefined || REDIRECTS_OR_DETACHES.test(line)) return null;
  return planLinuxStream(device, session, line, {
    mark: () => {},
    beginFrame: () => hooks.onChunk(SCREEN_REPAINT_MARK),
  });
}
