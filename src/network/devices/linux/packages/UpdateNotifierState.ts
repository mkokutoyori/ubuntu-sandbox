import { countUpdates, humanReadableSummary } from '../commands/system/AptCheck';
import type { PackageHost } from './PackageInstaller';
import { imagePackageRecords } from './PackageState';

const STATE_DIRECTORY = '/var/lib/update-notifier';
const UPDATES_AVAILABLE = `${STATE_DIRECTORY}/updates-available`;

const summaryByImage = new Map<string, string>();

function freshImageSummary(host: PackageHost): string {
  const records = imagePackageRecords(host);
  const image = records.map((record) => record.entry.name).join(' ');
  const known = summaryByImage.get(image);
  if (known !== undefined) return known;
  const summary = `\n${humanReadableSummary(countUpdates(host, records), true)}\n`;
  summaryByImage.set(image, summary);
  return summary;
}

export function provisionUpdateNotifierState(host: PackageHost): void {
  if (host.vfs.exists(UPDATES_AVAILABLE)) return;
  host.vfs.mkdirp(STATE_DIRECTORY, 0o755, 0, 0);
  host.vfs.writeFile(UPDATES_AVAILABLE, freshImageSummary(host), 0, 0, 0o022);
}
