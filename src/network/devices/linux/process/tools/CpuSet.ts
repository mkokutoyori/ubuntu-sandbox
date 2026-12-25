import type { LinuxProcess } from '../LinuxProcess';

const DECIMAL_PREFIX = /^\d+/;

export const everyCpu = (count: number): number[] => Array.from({ length: count }, (_, cpu) => cpu);

export function affinityOf(process: Pick<LinuxProcess, 'cpuAffinity'>, cpuCount: number): readonly number[] {
  return process.cpuAffinity ?? everyCpu(cpuCount);
}

export function parseCpuMask(text: string): number[] | null {
  const digits = (text.length > 1 && text.startsWith('0x') ? text.slice(2) : text).replace(/,(?=.)/g, '');
  if (!/^[0-9a-fA-F]*$/.test(digits)) return null;
  const cpus: number[] = [];
  [...digits].reverse().forEach((digit, position) => {
    const value = parseInt(digit, 16);
    for (let bit = 0; bit < 4; bit++) if ((value & (1 << bit)) !== 0) cpus.push(position * 4 + bit);
  });
  return cpus;
}

export function parseCpuList(text: string, limit: number): number[] | null {
  const cpus = new Set<number>();
  let unread = '';
  const number = (from: string): number | null => {
    const digits = DECIMAL_PREFIX.exec(from)?.[0];
    if (digits === undefined) return null;
    unread = from.slice(digits.length);
    return Number(digits);
  };
  for (const token of text.split(',')) {
    const first = number(token);
    if (first === null) return null;
    let last = first;
    let stride = 1;
    const dash = unread.indexOf('-');
    if (dash >= 0) {
      const end = number(unread.slice(dash + 1));
      if (end === null) return null;
      last = end;
      const colon = unread.indexOf(':');
      if (colon >= 0) {
        const step = number(unread.slice(colon + 1));
        if (step === null || step === 0) return null;
        stride = step;
      }
    }
    if (first > last) return null;
    for (let cpu = first; cpu <= Math.min(last, limit - 1); cpu += stride) cpus.add(cpu);
  }
  return unread === '' ? [...cpus].sort((a, b) => a - b) : null;
}

function rangesText(cpus: readonly number[], pairSeparator: ',' | '-'): string {
  const parts: string[] = [];
  for (let i = 0; i < cpus.length;) {
    let end = i;
    while (cpus[end + 1] === cpus[end] + 1) end++;
    parts.push(end === i ? String(cpus[i]) : `${cpus[i]}${end === i + 1 ? pairSeparator : '-'}${cpus[end]}`);
    i = end + 1;
  }
  return parts.join(',');
}

export const cpuListText = (cpus: readonly number[]): string => rangesText(cpus, ',');

export const kernelListText = (cpus: readonly number[]): string => rangesText(cpus, '-');

export function cpuMaskText(cpus: readonly number[]): string {
  const mask = cpus.reduce((bits, cpu) => bits | (1n << BigInt(cpu)), 0n);
  return mask.toString(16);
}

export function kernelMaskText(cpus: readonly number[], cpuCount: number): string {
  const groups: string[] = [];
  const digits = cpuMaskText(cpus).padStart(Math.ceil(cpuCount / 4), '0');
  for (let end = digits.length; end > 0; end -= 8) groups.unshift(digits.slice(Math.max(0, end - 8), end));
  return groups.join(',');
}
