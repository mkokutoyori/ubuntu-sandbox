/**
 * SystemInfo — `uname`, `date`, `uptime`, `tty`, `runlevel`,
 * `hostnamectl` and the shared uptime/load formatter.
 *
 * The debug transcript showed `uptime` printing an AM/PM clock with
 * "0 min" while `w` claimed "up 1 day" (inconsistent), and `tty` /
 * `runlevel` / `hostnamectl` missing. These helpers centralise the
 * formatting so `uptime` and `w` cannot drift apart again.
 */

import { gnuStrftime } from '../time/GnuStrftime';
import { simulationDate, simulationNowMs } from '@/network/core/SystemClock';

import type { HostLifecycle } from '../../host/lifecycle';
import type { KernelInfo } from '../../host/identity';
import { parseGnuDate } from '../../../core/time/GnuDateInput';
import { TimeZone } from '../../../core/time/TimeZone';
import { abbreviationInTzdata, abreviationA, offsetSecondsIn } from '../time/TimezoneDatabase';
import { IDLE_LOAD_AVERAGE } from './LoadAverage';



const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function two(n: number): string {
  return String(n).padStart(2, '0');
}

function hhmmss(d: Date): string {
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
}

/** `Tue May 19 16:32:55 UTC 2026` — the real coreutils `date` shape. */
function fullDate(d: Date, abbr = 'UTC'): string {
  return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')} ` +
    `${hhmmss(d)} ${abbr} ${d.getUTCFullYear()}`;
}

/** Pretty uptime: `up 17 minutes` / `up 2 hours, 5 minutes`. */
function prettyUptime(totalMin: number): string {
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} day${days > 1 ? 's' : ''}`);
  if (hours) parts.push(`${hours} hour${hours > 1 ? 's' : ''}`);
  if (mins || parts.length === 0) parts.push(`${mins} minute${mins !== 1 ? 's' : ''}`);
  return `up ${parts.join(', ')}`;
}

/**
 * Format the `up …` clause of the uptime header: `5 min`, `2:05`,
 * `1 day,  3:42` — the procps shape, derived from a live uptime.
 */
function uptimeClause(uptimeSeconds: number): string {
  const days = Math.floor(uptimeSeconds / 86_400);
  const hours = Math.floor((uptimeSeconds % 86_400) / 3600);
  const mins = Math.floor((uptimeSeconds % 3600) / 60);
  const hm = hours > 0 ? `${hours}:${two(mins)}` : `${mins} min`;
  if (days > 0) return `${days} day${days > 1 ? 's' : ''}, ${hm}`;
  return hm;
}

/**
 * The shared `uptime`/`w` header line, e.g.
 * ` 16:32:55 up 5 min,  1 user,  load average: 0.00, 0.00, 0.00`.
 * `uptimeSeconds` comes from the host's {@link HostLifecycle}, and the
 * load from {@link IDLE_LOAD_AVERAGE} — la seule ecriture de ce fait.
 */
export interface UptimeClockView {
  readonly nowMs: number;
  readonly zone?: string;
}

export function uptimeHeader(users = 1, uptimeSeconds = 0, view?: UptimeClockView): string {
  const stamp = formatLocalTime('%H:%M:%S', view?.nowMs ?? simulationNowMs(), view?.zone);
  return ` ${stamp} up ${uptimeClause(uptimeSeconds)},  ${users} user${users !== 1 ? 's' : ''}, ` +
    ` load average: ${IDLE_LOAD_AVERAGE}`;
}

/**
 * `uptime` — rendered live from the host's {@link HostLifecycle} so it tracks
 * real boot time and resets on power-cycle / reboot.
 */
export function cmdUptime(args: string[], lifecycle: HostLifecycle, view?: UptimeClockView): string {
  const seconds = lifecycle.uptimeSeconds();
  if (args.includes('-p') || args.includes('--pretty')) {
    return prettyUptime(Math.floor(seconds / 60));
  }
  if (args.includes('-s') || args.includes('--since')) {
    const boot = lifecycle.bootedAt() ?? simulationDate();
    return formatLocalTime('%Y-%m-%d %H:%M:%S', boot.getTime(), view?.zone);
  }
  return uptimeHeader(1, seconds, view);
}

/**
 * `uname` — rendered from the host's {@link KernelInfo} so the kernel name,
 * release, build version and architecture stay coherent with `/proc/version`
 * and `/proc/sys/kernel/*`.
 */
export function cmdUname(args: string[], hostname: string, kernel: KernelInfo): string {
  const validShort = new Set(['a', 's', 'n', 'r', 'v', 'm', 'p', 'i', 'o']);
  for (const a of args) {
    if (a === '-' || !a.startsWith('-')) continue;
    if (a.startsWith('--')) {
      const long = a.slice(2);
      if (!['all', 'kernel-name', 'nodename', 'kernel-release', 'kernel-version', 'machine', 'processor', 'hardware-platform', 'operating-system', 'help', 'version'].includes(long)) {
        return `uname: unrecognized option '${a}'`;
      }
      continue;
    }
    for (const ch of a.slice(1)) {
      if (!validShort.has(ch)) return `uname: invalid option -- '${ch}'`;
    }
  }
  const flags = args.filter(a => a.startsWith('-')).join('').replace(/-/g, '');
  const all = flags.includes('a');
  const want = (f: string): boolean => all || flags.includes(f);

  const positional = args.filter(a => !a.startsWith('-'));
  if (positional.length > 0) return `uname: extra operand '${positional[0]}'`;
  if (args.length === 0 || flags === '') {
    return kernel.sysname;
  }

  // -a has a fixed canonical ordering: s n r v m p i o
  if (all) {
    return `${kernel.sysname} ${hostname} ${kernel.release} ${kernel.version} ` +
      `${kernel.machine} ${kernel.machine} ${kernel.machine} ${kernel.operatingSystem}`;
  }

  const parts: string[] = [];
  if (want('s')) parts.push(kernel.sysname);
  if (want('n')) parts.push(hostname);
  if (want('r')) parts.push(kernel.release);
  if (want('v')) parts.push(kernel.version);
  if (want('m') || want('p') || want('i')) parts.push(kernel.machine);
  if (want('o')) parts.push(kernel.operatingSystem);
  return parts.length > 0 ? parts.join(' ') : kernel.sysname;
}

export function parseDateSpec(spec: string, nowMs: number, timezone?: string): Date | null {
  const zone = timezone === undefined ? null : TimeZone.parse(timezone);
  const parsed = parseGnuDate(spec, { nowMs, zone, abbreviationAt: abbreviationInTzdata });
  return parsed === null ? null : new Date(parsed);
}

export interface DateRendering {
  readonly abbr: string;
  readonly offsetSeconds: number;
  readonly epochMs: number;
}

const UTC_RENDERING: DateRendering = Object.freeze({
  abbr: 'UTC', offsetSeconds: 0, epochMs: 0,
});

function renderingIn(timezone: string | undefined, epochMs: number): DateRendering {
  if (timezone === undefined) return { ...UTC_RENDERING, epochMs };
  return {
    abbr: abreviationA(timezone, epochMs),
    offsetSeconds: offsetSecondsIn(timezone, epochMs),
    epochMs,
  };
}

export interface DateHost {
  readonly nowMs: number;
  readonly mayStepClock: boolean;
  setClock(epochMs: number): void;
}

const POSITIONAL_SET = /^(\d{2})(\d{2})(\d{2})(\d{2})(?:(\d{2})?(\d{2}))?(?:\.(\d{2}))?$/;

export function positionalSetSpec(token: string, nowMs: number): string | null {
  const m = POSITIONAL_SET.exec(token);
  if (!m) return null;
  const year = m[6] === undefined
    ? new Date(nowMs).getUTCFullYear()
    : Number(`${m[5] ?? (Number(m[6]) < 69 ? '20' : '19')}${m[6]}`);
  const pad = (n: string | undefined) => (n ?? '00').padStart(2, '0');
  return `${year}-${m[1]}-${m[2]} ${m[3]}:${m[4]}:${pad(m[7])}`;
}

export function formatLocalTime(fmt: string, atMs: number, timezone?: string, zoneName?: string): string {
  const rendu = renderingIn(timezone, atMs);
  const shown = zoneName === undefined ? rendu : { ...rendu, abbr: zoneName };
  return gnuStrftime(fmt, {
    epochMs: atMs, offsetSeconds: shown.offsetSeconds, abbreviation: shown.abbr,
    nanoseconds: Math.floor(((atMs % 1000) + 1000) % 1000) * 1_000_000,
  });
}

export function cmdTty(currentTty: string): string {
  return currentTty.startsWith('/dev/') ? currentTty : `/dev/${currentTty}`;
}

/** Default systemd target is graphical (5) for a PC, multi-user (3) for a server. */
export function cmdRunlevel(isServer: boolean): string {
  return isServer ? 'N 3' : 'N 5';
}

/** Canonical /etc/os-release content for the simulated Ubuntu. */
export const DEBIAN_VERSION = 'bookworm/sid\n';

export const OS_RELEASE = [
  'PRETTY_NAME="Ubuntu 22.04.4 LTS"',
  'NAME="Ubuntu"',
  'VERSION_ID="22.04"',
  'VERSION="22.04.4 LTS (Jammy Jellyfish)"',
  'VERSION_CODENAME=jammy',
  'ID=ubuntu',
  'ID_LIKE=debian',
  'HOME_URL="https://www.ubuntu.com/"',
  'SUPPORT_URL="https://help.ubuntu.com/"',
  'BUG_REPORT_URL="https://bugs.launchpad.net/ubuntu/"',
  'UBUNTU_CODENAME=jammy',
  '',
].join('\n');
