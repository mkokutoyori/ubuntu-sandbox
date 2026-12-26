import { KernelInfo } from '../../host/identity/KernelInfo';
import { KERNEL_CONFIG_TEXT } from './KernelConfigText';

export const BOOT_DIRECTORY = '/boot';

const SHARED_PREFIX_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

const COMMENT_ONLY = '#!';

let config: string | null = null;

export function kernelConfig(): string {
  if (config !== null) return config;
  let previous = '';
  config = KERNEL_CONFIG_TEXT.split('\n').map((line) => {
    if (line === COMMENT_ONLY) return '';
    if (line.startsWith('#')) return line;
    const [, shared, rest, value] = /^(.)(\w*)(.*)$/.exec(line) as RegExpExecArray;
    const name = previous.slice(0, SHARED_PREFIX_DIGITS.indexOf(shared)) + rest;
    previous = name;
    if (value === '-') return `# CONFIG_${name} is not set`;
    return `CONFIG_${name}=${value === '+' ? 'y' : value === '*' ? 'm' : value.slice(1)}`;
  }).join('\n');
  return config;
}

const SYSTEM_MAP_START = [
  '0000000000000000 D __per_cpu_start', '0000000000000000 D fixed_percpu_data', '00000000000001de A kexec_control_code_size',
  '0000000000001000 D cpu_debug_store', '0000000000002000 D irq_stack_backing_store', '0000000000006000 D cpu_tss_rw',
  '000000000000b000 D gdt_page', '000000000000c000 d exception_stacks', '0000000000018000 d entry_stack_storage', '',
].join('\n');

export interface BootFile {
  readonly path: string;
  readonly mode: number;
  readonly content: () => string;
  readonly bytes: number;
}

const INITRD_BYTES = 107_438_592;

const RUNNING = KernelInfo.ubuntu();

export const KERNEL_IMAGE_PATH = `${BOOT_DIRECTORY}/vmlinuz-${RUNNING.release}`;
export const KERNEL_MODULES_FILES: readonly BootFile[] = [
  { path: `${BOOT_DIRECTORY}/System.map-${RUNNING.release}`, mode: 0o600, content: () => SYSTEM_MAP_START, bytes: 6_294_491 },
  { path: `${BOOT_DIRECTORY}/config-${RUNNING.release}`, mode: 0o644, content: kernelConfig, bytes: 262_228 },
];
export const BOOT_FILES: readonly BootFile[] = [
  { path: KERNEL_IMAGE_PATH, mode: 0o600, content: () => `MZ\0${RUNNING.imageVersion()}\0`, bytes: 11_714_408 },
  ...KERNEL_MODULES_FILES,
  { path: `${BOOT_DIRECTORY}/initrd.img-${RUNNING.release}`, mode: 0o644, content: () => '\x28\xb5\x2f\xfd', bytes: INITRD_BYTES },
];
export const BOOT_LINKS: readonly (readonly [link: string, target: string])[] = ['vmlinuz', 'initrd.img'].flatMap((stem) => (
  ['', '.old'].map((suffix) => [`${BOOT_DIRECTORY}/${stem}${suffix}`, `${stem}-${RUNNING.release}`] as const)));

export function imageVersionIn(content: string): string | null {
  const version = /^MZ\0([^\0]*)\0/.exec(content)?.[1];
  return version !== undefined && /^\d+\.\d+/.test(version) ? version : null;
}
