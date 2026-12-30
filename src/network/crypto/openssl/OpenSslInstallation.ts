import { OPENSSL_DIRECTORY } from './OpenSslConfigFile';

export const OPENSSL_BUILD_DATE = 'Wed Mar 16 08:35:51 2022 UTC';
export const OPENSSL_PLATFORM = 'debian-amd64';
export const OPENSSL_BIGNUM_OPTIONS = 'bn(64,64)';
export const OPENSSL_COMPILER = 'gcc -fPIC -pthread -m64 -Wa,--noexecstack -Wall -Wa,--noexecstack -g -O2 '
  + '-ffile-prefix-map=/build/openssl-oDFw7Q/openssl-3.0.2=. -flto=auto -ffat-lto-objects -flto=auto -ffat-lto-objects -fstack-protector-strong '
  + '-Wformat -Werror=format-security -DOPENSSL_TLS_SECURITY_LEVEL=2 -DOPENSSL_USE_NODELETE -DL_ENDIAN -DOPENSSL_PIC -DOPENSSL_BUILDING_OPENSSL '
  + '-DNDEBUG -Wdate-time -D_FORTIFY_SOURCE=2';
export const OPENSSL_SEED_SOURCE = 'os-specific';
export const OPENSSL_CONFIGURATION_DIRECTORY = OPENSSL_DIRECTORY;
export const OPENSSL_ENGINES_DIRECTORY = '/usr/lib/x86_64-linux-gnu/engines-3';
export const OPENSSL_MODULES_DIRECTORY = '/usr/lib/x86_64-linux-gnu/ossl-modules';
export const MODULE_EXTENSION = '.so';
export const DIRECTORY_FILENAME_SEPARATOR = '/';
export const LIST_SEPARATOR = ':';

export const LOADABLE_ENGINES: ReadonlySet<string> = new Set(['afalg', 'dynamic', 'loader_attic', 'padlock']);
export const LOADABLE_PROVIDERS: ReadonlySet<string> = new Set(['base', 'default', 'legacy', 'null']);

const FEATURE_WORD_ONE_LOW: readonly (string | null)[] = [
  'fpu', 'vme', 'de', 'pse', 'tsc', 'msr', 'pae', 'mce', 'cx8', 'apic', null, 'sep', 'mtrr', 'pge', 'mca', 'cmov',
  'pat', 'pse36', 'pn', 'clflush', null, 'dts', 'acpi', 'mmx', 'fxsr', 'sse', 'sse2', 'ss', null, 'tm', 'ia64', 'pbe',
];
const FEATURE_WORD_ONE_HIGH: readonly (string | null)[] = [
  'pni', 'pclmulqdq', 'dtes64', 'monitor', 'ds_cpl', 'vmx', 'smx', 'est', 'tm2', 'ssse3', 'cid', null, 'fma', 'cx16', 'xtpr', 'pdcm',
  null, 'pcid', 'dca', 'sse4_1', 'sse4_2', 'x2apic', 'movbe', 'popcnt', 'tsc_deadline_timer', 'aes', 'xsave', 'xsave', 'avx', 'f16c', 'rdrand', 'hypervisor',
];
const FEATURE_WORD_SEVEN_LOW: readonly (string | null)[] = [
  'fsgsbase', 'tsc_adjust', null, 'bmi1', 'hle', 'avx2', null, 'smep', 'bmi2', 'erms', 'invpcid', 'rtm', 'cqm', null, 'mpx', 'rdt_a',
  'avx512f', 'avx512dq', 'rdseed', 'adx', 'smap', 'avx512ifma', null, 'clflushopt', 'clwb', 'intel_pt', 'avx512pf', 'avx512er', 'avx512cd', 'sha_ni', 'avx512bw', 'avx512vl',
];
const FEATURE_WORD_SEVEN_HIGH: readonly (string | null)[] = [
  null, 'avx512vbmi', 'umip', 'pku', 'ospke', 'waitpkg', 'avx512_vbmi2', null, 'gfni', 'vaes', 'vpclmulqdq', 'avx512_vnni', 'avx512_bitalg', 'tme', 'avx512_vpopcntdq',
];
const INTEL_MARK = 1n << 30n;

function featureWord(names: readonly (string | null)[], flags: ReadonlySet<string>): bigint {
  return names.reduce((word, name, bit) => (name !== null && flags.has(name) ? word | (1n << BigInt(bit)) : word), 0n);
}

export function cpuSettings(processor: { readonly vendor: string; readonly flags: readonly string[] }, override: string | null): string {
  const flags = new Set(processor.flags);
  const low = featureWord(FEATURE_WORD_ONE_LOW, flags) | (processor.vendor === 'GenuineIntel' ? INTEL_MARK : 0n);
  const first = (featureWord(FEATURE_WORD_ONE_HIGH, flags) << 32n) | low;
  const second = (featureWord(FEATURE_WORD_SEVEN_HIGH, flags) << 32n) | featureWord(FEATURE_WORD_SEVEN_LOW, flags);
  return `OPENSSL_ia32cap=0x${first.toString(16)}:0x${second.toString(16)}${override === null ? '' : ` env:${override}`}`;
}
