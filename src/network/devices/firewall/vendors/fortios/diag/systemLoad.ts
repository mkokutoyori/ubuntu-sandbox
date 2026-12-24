import { renderTable, FIXED_TABLE, padToWidth } from '../../../../shells/cli/TextTable';
import type { CpuStates, MemoryStates, SystemLoad } from '../../../health/SystemLoad';

export function cpuStatesLine(label: string, states: CpuStates): string {
  return `${label} states: ${states.user}% user ${states.system}% system `
    + `${states.nice}% nice ${states.idle}% idle ${states.iowait}% iowait `
    + `${states.irq}% irq ${states.softirq}% softirq`;
}

export function cpuStatesLines(load: SystemLoad): string[] {
  const states = load.cpuStates();
  const lines = [cpuStatesLine('CPU', states)];
  for (let index = 0; index < load.cpuCount(); index++) {
    lines.push(cpuStatesLine(`CPU${index}`, states));
  }
  return lines;
}

export function memoryLine(memory: MemoryStates): string {
  const share = (value: number) => ((value / memory.totalKib) * 100).toFixed(1);
  return `Memory: ${memory.totalKib}k total, `
    + `${memory.usedKib}k used (${share(memory.usedKib)}%), `
    + `${memory.freeKib}k free (${share(memory.freeKib)}%), `
    + `${memory.freeableKib}k freeable (${share(memory.freeableKib)}%)`;
}

export function sysTopCpuLine(load: SystemLoad): string {
  const states = load.cpuStates();
  const memory = load.memory();
  return `${states.user}U, ${states.nice}N, ${states.system}S, ${states.idle}I, `
    + `${states.iowait}WA, ${states.irq}HI, ${states.softirq}SI, 0ST; `
    + `${Math.round(memory.totalKib / 1024)}T, ${Math.round(memory.freeKib / 1024)}F`;
}

interface ConserveRow {
  readonly label: string;
  readonly value: string;
  readonly share: string;
}

export function conserveModeLines(load: SystemLoad): readonly string[] {
  const memory = load.memory();
  const thresholds = load.getThresholds();
  const conserving = load.inConserveMode();

  const megabytes = (kib: number) => `${Math.round(kib / 1024)} MB`;
  const share = (kib: number) =>
    `${Math.round((kib / memory.totalKib) * 100)}% of total RAM`;
  const at = (percent: number) => Math.round((memory.totalKib * percent) / 100);

  const rows: ConserveRow[] = [
    { label: 'memory conserve mode:', value: conserving ? 'on' : 'off', share: '' },
    { label: 'total RAM:', value: megabytes(memory.totalKib), share: '' },
    {
      label: 'memory used:', value: megabytes(memory.usedKib),
      share: share(memory.usedKib),
    },
    {
      label: 'memory freeable:', value: megabytes(memory.freeableKib),
      share: share(memory.freeableKib),
    },
    {
      label: 'memory used + freeable threshold extreme:',
      value: megabytes(at(thresholds.extremePercent)),
      share: `${thresholds.extremePercent}% of total RAM`,
    },
    {
      label: 'memory used threshold red:',
      value: megabytes(at(thresholds.redPercent)),
      share: `${thresholds.redPercent}% of total RAM`,
    },
    {
      label: 'memory used threshold green:',
      value: megabytes(at(thresholds.greenPercent)),
      share: `${thresholds.greenPercent}% of total RAM`,
    },
  ];

  return Object.freeze(renderTable(rows, [
    { header: '', width: 44, value: (row) => row.label },
    { header: '', width: 11, align: 'right', value: (row) => row.value },
    { header: '', width: 3, value: () => '' },
    { header: '', value: (row) => row.share },
  ], { ...FIXED_TABLE, header: false }));
}

export function procMeminfoLines(load: SystemLoad): readonly string[] {
  const memory = load.memory();
  const ligne = (cle: string, kib: number): string =>
    `${padToWidth(cle + ':', 16)}${padToWidth(String(kib), 8, 'right')} kB`;
  return [
    ligne('MemTotal', memory.totalKib),
    ligne('MemFree', memory.freeKib),
    ligne('MemShared', 0),
    ligne('Buffers', 0),
    ligne('Cached', memory.freeableKib),
    ligne('SwapCached', 0),
    ligne('HighTotal', 0),
    ligne('HighFree', 0),
    ligne('LowTotal', memory.totalKib),
    ligne('LowFree', memory.freeKib),
    ligne('SwapTotal', 0),
    ligne('SwapFree', 0),
  ];
}

const CPU_FLAGS = 'fpu de pse tsc msr pae mce cx8 apic sep mtrr pge mca cmov pat pse36 clflush mmx fxsr sse sse2 syscall nx lm rep_good nopl cpuid extd_apicid pni cx16 hypervisor lahf_lm svm 3dnowprefetch vmmcall';

export const VIRTUAL_CPU_NAME = 'QEMU Virtual CPU version 2.5+';

export function procCpuinfoLines(cpuCount: number): string[] {
  const lines: string[] = [];
  for (let id = 0; id < cpuCount; id++) {
    lines.push(
      `processor\t: ${id}`,
      'vendor_id\t: AuthenticAMD',
      'cpu family\t: 15',
      'model\t\t: 107',
      `model name\t: ${VIRTUAL_CPU_NAME}`,
      'stepping\t: 1',
      'microcode\t: 0x1000065',
      'cpu MHz\t\t: 2100.002',
      'cache size\t: 512 KB',
      `physical id\t: 0`,
      `siblings\t: ${cpuCount}`,
      `core id\t\t: ${id}`,
      `cpu cores\t: ${cpuCount}`,
      `apicid\t\t: ${id}`,
      `initial apicid\t: ${id}`,
      'fpu\t\t: yes',
      'fpu_exception\t: yes',
      'cpuid level\t: 13',
      'wp\t\t: yes',
      `flags\t\t: ${CPU_FLAGS}`,
      'bugs\t\t: fxsave_leak sysret_ss_attrs swapgs_fence amd_e400 spectre_v1 spectre_v2',
      'bogomips\t: 4200.00',
      'TLB size\t: 1024 4K pages',
      'clflush size\t: 64',
      'cache_alignment\t: 64',
      'address sizes\t: 40 bits physical, 48 bits virtual',
      'power management:',
      '',
    );
  }
  return lines;
}
