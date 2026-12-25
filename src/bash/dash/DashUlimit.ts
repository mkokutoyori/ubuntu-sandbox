import type { Errno } from '@/network/core/Errno';
import { shownLimit, type ShellLimitsPort } from '@/network/devices/linux/limits/Ulimit';
import { RLIM_INFINITY, type RlimitResource } from '@/network/devices/linux/limits/ResourceLimits';

const LIMITS: ReadonlyArray<{ readonly label: string; readonly resource: RlimitResource; readonly factor: number; readonly letter: string }> = [
  { label: 'time(seconds)', resource: 'cpu', factor: 1, letter: 't' },
  { label: 'file(blocks)', resource: 'fsize', factor: 512, letter: 'f' },
  { label: 'data(kbytes)', resource: 'data', factor: 1024, letter: 'd' },
  { label: 'stack(kbytes)', resource: 'stack', factor: 1024, letter: 's' },
  { label: 'coredump(blocks)', resource: 'core', factor: 512, letter: 'c' },
  { label: 'memory(kbytes)', resource: 'rss', factor: 1024, letter: 'm' },
  { label: 'locked memory(kbytes)', resource: 'memlock', factor: 1024, letter: 'l' },
  { label: 'process', resource: 'nproc', factor: 1, letter: 'p' },
  { label: 'nofiles', resource: 'nofile', factor: 1, letter: 'n' },
  { label: 'vmemory(kbytes)', resource: 'as', factor: 1024, letter: 'v' },
  { label: 'locks', resource: 'locks', factor: 1, letter: 'w' },
  { label: 'rtprio', resource: 'rtprio', factor: 1, letter: 'r' },
];
const DEFAULT_LETTER = 'f';

export function runDashUlimit(letters: ReadonlySet<string>, operand: string | undefined, host: ShellLimitsPort): { readonly output: string; readonly errno: Errno | null } {
  const said = (output: string) => ({ output, errno: null });
  const mode = [...letters].reverse().find((letter) => letter === 'H' || letter === 'S');
  const value = (resource: RlimitResource, factor: number): string => {
    const { soft, hard } = host.read(resource);
    return `${shownLimit(mode === 'H' ? hard : soft, factor)}\n`;
  };
  if (letters.has('a')) return said(LIMITS.map(({ label, resource, factor }) => `${label.padEnd(20)} ${value(resource, factor)}`).join(''));
  const chosen = [...letters].reverse().find((letter) => !'HSa'.includes(letter)) ?? DEFAULT_LETTER;
  const { resource, factor } = LIMITS.find(({ letter }) => letter === chosen)!;
  if (operand === undefined) return said(value(resource, factor));
  const before = host.read(resource);
  const wanted = operand === 'unlimited' ? RLIM_INFINITY : Number(operand) * factor;
  return { output: '', errno: host.write(resource, { soft: mode === 'H' ? before.soft : wanted, hard: mode === 'S' ? before.hard : wanted }) };
}
