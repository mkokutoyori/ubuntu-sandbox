import { BOOT_DIRECTORY, imageVersionIn } from '../boot/KernelImageFiles';

export const KERNEL_UNKNOWN = 0;
export const KERNEL_CURRENT = 1;
export const KERNEL_ABI_UPGRADE = 2;
export const KERNEL_VERSION_UPGRADE = 3;

const SMALLEST_IMAGE_BYTES = 1_000_000;
const DEVELOPMENT_TAG = /[._-](pre|rc|test|git|old|trunk)/g;

function orderOf(character: string): number {
  if (character === '~') return -1;
  if (/\d/.test(character)) return Number(character) + 1;
  return /[A-Za-z]/.test(character) ? character.charCodeAt(0) : character.charCodeAt(0) + 256;
}

function compareText(a: string, b: string): number {
  for (let at = 0; at < Math.max(a.length, b.length); at++) {
    const difference = (at < a.length ? orderOf(a[at]) : 0) - (at < b.length ? orderOf(b[at]) : 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function compareKernelVersions(a: string, b: string): number {
  const partsOf = (version: string): string[] => version.replace(DEVELOPMENT_TAG, '~$1').match(/\d+|\D+/g) ?? [];
  const [left, right] = [partsOf(a), partsOf(b)];
  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const [one, other] = [left[at] ?? '0', right[at] ?? '0'];
    const difference = /^\d+$/.test(one) && /^\d+$/.test(other) ? Number(one) - Number(other) : compareText(one, other);
    if (difference !== 0) return difference;
  }
  return 0;
}

export interface KernelDisk {
  glob(pattern: string): readonly string[];
  image(path: string): { readonly size: number; readonly content: string } | null;
}

export interface KernelVerdict {
  readonly result: number;
  readonly expected: string | null;
}

export function imagesToScan(disk: KernelDisk, filter: RegExp): string[] {
  const found = [`${BOOT_DIRECTORY}/vmlinu*`, `${BOOT_DIRECTORY}/*.img`, `${BOOT_DIRECTORY}/kernel*`].flatMap((pattern) => disk.glob(pattern));
  return [...new Set(found)].filter((path) => !path.startsWith(`${BOOT_DIRECTORY}/init`) && filter.test(path))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

export function checkKernel(
  disk: KernelDisk, images: readonly string[], running: { readonly release: string; readonly version: string }, debug: (text: string) => void,
): KernelVerdict {
  const known = new Map<string, boolean>();
  for (const path of images) {
    const image = disk.image(path);
    if (image === null) debug(`could not stat(2) on ${path}`);
    else if (image.size < SMALLEST_IMAGE_BYTES) debug(`${path} seems to be too small`);
    else {
      const text = imageVersionIn(image.content) ?? /^[^-]*-(\d+\.\d+.*?)(?:\.img)?$/.exec(path)?.[1];
      if (text === undefined) {
        debug(`Could not get version string from ${path}.`);
        continue;
      }
      const version = text.replace(/^Linux version /, '').replace(/\s[\s\S]*$/, '');
      const same = text.includes(running.release) && text.includes(running.version);
      known.set(version, same);
      debug(`${path} => ${text} [${version}]${same ? '*' : ''}`);
    }
  }
  const expected = [...known.keys()].sort(compareKernelVersions).at(-1);
  if (expected === undefined) {
    debug('Did not find any linux images.');
    return { result: KERNEL_UNKNOWN, expected: null };
  }
  debug(`Expected linux version: ${expected}`);
  if (expected !== running.release) return { result: KERNEL_VERSION_UPGRADE, expected };
  return { result: known.get(running.release) === true ? KERNEL_CURRENT : KERNEL_ABI_UPGRADE, expected };
}
