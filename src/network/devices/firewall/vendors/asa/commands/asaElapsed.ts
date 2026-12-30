import { formatIosElapsed } from '../../../../shells/cisco/iosElapsed';

export function asaElapsed(elapsedMs: number): string {
  return formatIosElapsed(elapsedMs).replace(/^0(?=\d:)/, '');
}
