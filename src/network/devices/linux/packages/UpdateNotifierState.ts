import { countUpdates, humanReadableSummary } from '../commands/system/AptCheck';
import type { PackageHost } from './PackageInstaller';

const STATE_DIRECTORY = '/var/lib/update-notifier';
const UPDATES_AVAILABLE = `${STATE_DIRECTORY}/updates-available`;

let freshImageSummary: string | null = null;

export function provisionUpdateNotifierState(host: PackageHost): void {
  if (host.vfs.exists(UPDATES_AVAILABLE)) return;
  freshImageSummary ??= `\n${humanReadableSummary(countUpdates(host), true)}\n`;
  host.vfs.mkdirp(STATE_DIRECTORY, 0o755, 0, 0);
  host.vfs.writeFile(UPDATES_AVAILABLE, freshImageSummary, 0, 0, 0o022);
}
