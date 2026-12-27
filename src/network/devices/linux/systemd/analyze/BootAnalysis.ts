import { formatTimespan, USEC_PER_MSEC } from '../SystemdTime';
import { fullUnitName } from '../DependencyGraph';
import { SYSTEMD_GIT_VERSION } from '../SystemdVersion';
import type { SystemdPalette } from '../SystemdColors';
import { renderTable } from '../SystemdTable';
import { unitNameIsValid } from '../UnitName';
import { isContainerTechnology } from '../VirtualizationKinds';
import type { UnitInspector } from '../properties/UnitInspector';
import type { AnalyzeOutcome } from './AnalyzeListings';

export interface AnalyzedHost {
  readonly prettyName: string;
  readonly hostname: string;
  readonly kernelName: string;
  readonly kernelRelease: string;
  readonly kernelVersion: string;
}

interface BootTimes {
  readonly kernelDone: number;
  readonly userspace: number;
  readonly finish: number;
  readonly reverseOffset: number;
}

interface UnitTimes {
  readonly name: string;
  readonly activating: number;
  readonly activated: number;
  readonly deactivating: number;
  readonly deactivated: number;
  readonly time: number;
}

const SCALE_X = 0.0001;
const SCALE_Y = 20;
const LEGEND_BAR = 300_000;
const LEGEND_TEXT = 400_000;
const TENTH_OF_A_SECOND = 100_000;

const span = (usec: number): string => formatTimespan(usec, USEC_PER_MSEC);
const milli = (value: number): string => value.toFixed(3);
const said = (output: string): AnalyzeOutcome => ({ output, stderr: '', exitCode: 0 });

const NOT_FINISHED = `Bootup is not yet finished (org.freedesktop.systemd1.Manager.FinishTimestampMonotonic=0).
Please try again later.
Hint: Use 'systemctl list-jobs' to see active jobs`;

export class BootAnalysis {
  private readonly boot: BootTimes | null;
  private readonly known = new Map<string, UnitTimes>();

  constructor(private readonly inspector: UnitInspector, private readonly units: readonly string[], private readonly defaultTarget: string) {
    const { bootUsec, boot, virtualization } = inspector.managerFacts();
    const monotonic = (usec: number | undefined): number => (usec === undefined ? 0 : Math.max(0, Math.round(usec - bootUsec)));
    const userspace = monotonic(boot === null ? undefined : boot.userspaceMs * USEC_PER_MSEC);
    const finish = monotonic(boot === null ? undefined : boot.finishMs * USEC_PER_MSEC);
    const inContainer = isContainerTechnology(virtualization);
    const reverseOffset = inContainer ? userspace : 0;
    this.boot = finish === 0 ? null : inContainer
      ? { kernelDone: 0, userspace: 0, finish: finish - userspace, reverseOffset } : { kernelDone: userspace, userspace, finish, reverseOffset };
    for (const name of units) {
      const stamps = inspector.facts(name, 'pretty').unit?.timestamps ?? {};
      const since = (usec: number | undefined): number => Math.max(0, monotonic(usec) - reverseOffset);
      const [activating, activated, deactivating, deactivated] = [stamps.inactiveExitUsec, stamps.activeEnterUsec, stamps.activeExitUsec, stamps.inactiveEnterUsec].map(since);
      const time = activated >= activating ? activated - activating : deactivated >= activating ? deactivated - activating : 0;
      if (activating > 0) this.known.set(name, { name, activating, activated, deactivating, deactivated, time });
    }
  }

  private whenFinished(analyse: (boot: BootTimes) => AnalyzeOutcome): AnalyzeOutcome {
    return this.boot === null ? { output: '', stderr: NOT_FINISHED, exitCode: 1 } : analyse(this.boot);
  }

  private prettyTime({ kernelDone, userspace, finish, reverseOffset }: BootTimes): string {
    const kernel = kernelDone > 0 ? `${span(kernelDone)} (kernel) + ` : '';
    const total = kernelDone > 0 ? `= ${span(finish)} ` : '';
    const reached = this.known.get(this.defaultTarget)?.activated ?? 0;
    const target = reached > 0 ? `${this.defaultTarget} reached after ${span(reached - (userspace > 0 ? userspace : reverseOffset))} in userspace` : `${this.defaultTarget} was never reached`;
    return `Startup finished in ${kernel}${span(finish - userspace)} (userspace) ${total}\n${target}`;
  }

  time(): AnalyzeOutcome {
    return this.whenFinished((boot) => said(this.prettyTime(boot)));
  }

  blame(palette: SystemdPalette): AnalyzeOutcome {
    return this.whenFinished(() => {
      const rows = [...this.known.values()].filter(({ time }) => time > 0).sort((a, b) => b.time - a.time)
        .map(({ name, time }) => [{ kind: 'text', value: span(time) } as const, { kind: 'text', value: name } as const]);
      return said(rows.length === 0 ? '' : renderTable([{ header: 'time', align: 'right' }, { header: 'unit', align: 'left' }], rows, false, palette).replace(/\n$/, ''));
    });
  }

  criticalChain(names: readonly string[], fuzz: number, palette: SystemdPalette): AnalyzeOutcome {
    return this.whenFinished((boot) => {
      const lines = ['The time when unit became active or started is printed after the "@" character.', 'The time the unit took to start is printed after the "+" character.', ''];
      const errors: string[] = [];
      for (const name of names.length === 0 ? [this.defaultTarget] : names) {
        if (!unitNameIsValid(name)) errors.push(`Failed to get ID: Unit name ${name} is not valid.`);
        else lines.push(...this.chainOf(this.inspector.facts(name, 'pretty').id, boot, fuzz, palette));
      }
      return { output: lines.join('\n'), stderr: errors.join('\n'), exitCode: 0 };
    });
  }

  private chainOf(id: string, boot: BootTimes, fuzz: number, palette: SystemdPalette): string[] {
    const times = this.known.get(id);
    const own = times === undefined ? [] : times.time > 0 ? [`${palette.highlightRed}${id} +${span(times.time)}${palette.normal}`]
      : times.activated > boot.userspace ? [`${id} @${span(times.activated - boot.userspace)}`] : [id];
    return [...own, ...this.branchesOf(id, { boot, fuzz, palette, seen: [] }, '')];
  }

  private branchesOf(id: string, walk: { readonly boot: BootTimes; readonly fuzz: number; readonly palette: SystemdPalette; readonly seen: string[] }, prefix: string): string[] {
    const { boot, fuzz, palette, seen } = walk;
    seen.push(id);
    const predecessors = this.inspector.facts(id, 'pretty').relations('After').map(fullUnitName).flatMap((name) => this.known.get(name) ?? [])
      .filter(({ activated }) => activated > 0 && activated <= boot.finish).sort((a, b) => b.activated - a.activated);
    const latest = predecessors[0]?.activated ?? 0;
    const shown = predecessors.filter(({ activated }) => latest - activated <= fuzz);
    return shown.flatMap((times, index) => {
      const last = index === shown.length - 1;
      const at = times.time > 0 ? `${palette.highlightRed}${times.name} @${span(times.activating - boot.userspace)} +${span(times.time)}${palette.normal}`
        : times.activated > boot.userspace ? `${times.name} @${span(times.activated - boot.userspace)}` : times.name;
      const below = `${prefix}${last ? '  ' : '│ '}`;
      return [`${prefix}${last ? '└─' : '├─'}${at}`, ...(seen.includes(times.name) ? [`${below}└─...`] : this.branchesOf(times.name, walk, below))];
    });
  }

  plot(host: AnalyzedHost): AnalyzeOutcome {
    return this.whenFinished((boot) => said(this.drawing(boot, host)));
  }

  private drawing(boot: BootTimes, host: AnalyzedHost): string {
    const { virtualization, architecture } = this.inspector.managerFacts();
    const drawn = [...this.known.values()].sort((a, b) => a.activating - b.activating).filter(({ activating }) => activating <= boot.finish).map((times) => boundedBy(times, boot.finish));
    const rows = drawn.length + 1 + (boot.kernelDone > 0 ? 1 : 0);
    const width = drawn.reduce((widest, { name, activating }) => {
      const textWidth = 8 * name.length;
      const start = activating * SCALE_X;
      return textWidth > start && textWidth + start > widest ? textWidth + start : widest;
    }, Math.max(800, SCALE_X * boot.finish));
    let y = 0;
    const bars: string[] = [];
    const row = (...parts: string[]): void => { bars.push(...parts); y++; };
    if (boot.kernelDone > 0) row(bar('kernel', 0, boot.kernelDone, y), label(true, 0, y, 'kernel'));
    const unitRow = (times: UnitTimes): void => row(
      bar('activating', times.activating, times.activated, y), bar('active', times.activated, times.deactivating, y), bar('deactivating', times.deactivating, times.deactivated, y),
      label(times.activating * SCALE_X < width / 2, times.activating, y, times.time > 0 ? `${times.name} (${span(times.time)})` : times.name));
    const firstOfUserspace = drawn.findIndex(({ activating }) => activating >= boot.userspace);
    const early = firstOfUserspace < 0 ? drawn : drawn.slice(0, firstOfUserspace);
    early.forEach(unitRow);
    row(bar('active', boot.userspace, boot.finish, y), ...(boot.kernelDone > 0 ? [bar('security', boot.userspace, boot.userspace, y)] : []),
      bar('generators', boot.userspace, boot.userspace, y), bar('unitsload', boot.userspace, boot.userspace, y), label(true, boot.userspace, y, 'systemd'));
    drawn.slice(early.length).forEach(unitRow);
    const legend: string[] = [];
    const entries = [['activating', 'Activating'], ['active', 'Active'], ['deactivating', 'Deactivating'], ...(boot.kernelDone > 0 ? [['security', 'Setting up security module']] : []),
      ['generators', 'Generators'], ['unitsload', 'Loading unit files']];
    for (const [name, text] of entries) legend.push(bar(name, 0, LEGEND_BAR, ++y), label(true, LEGEND_TEXT, y, text));
    return [
      SVG_PROLOGUE, `<svg width="${(80 + width).toFixed(0)}px" height="${(150 + rows * SCALE_Y + 5 * SCALE_Y).toFixed(0)}px" version="1.1" xmlns="http://www.w3.org/2000/svg">`, '',
      SVG_COMMENT, `<!-- This plot was generated by systemd-analyze version ${SYSTEMD_GIT_VERSION.slice(0, 16).padEnd(16)} -->`, '', SVG_STYLE, '',
      '<rect class="background" width="100%" height="100%" />',
      `<text x="20" y="50">${this.prettyTime(boot)}</text><text x="20" y="30">${host.prettyName || 'Linux'} ${host.hostname} (${host.kernelName} ${host.kernelRelease} ${host.kernelVersion}) ${architecture} ${virtualization}</text><g transform="translate(${milli(20)},100)">`,
      ...grid(rows, boot.finish), ...bars, '</g>', '<g transform="translate(20,100)">', ...legend, '</g>', '', '</svg>',
    ].join('\n');
  }
}

function boundedBy(times: UnitTimes, finish: number): UnitTimes {
  let { activated, deactivating, deactivated } = times;
  if (deactivated > times.activating && deactivated <= finish && activated === 0 && deactivating === 0) activated = deactivating = deactivated;
  if (activated < times.activating || activated > finish) activated = finish;
  if (deactivating < activated || deactivating > finish) deactivating = finish;
  if (deactivated < deactivating || deactivated > finish) deactivated = finish;
  return { ...times, activated, deactivating, deactivated };
}

const bar = (kind: string, from: number, to: number, y: number): string => (
  `  <rect class="${kind}" x="${milli(SCALE_X * from)}" y="${milli(SCALE_Y * y)}" width="${milli(SCALE_X * (to - from))}" height="${milli(SCALE_Y - 1)}" />`);

const label = (left: boolean, x: number, y: number, text: string): string => (
  `  <text class="${left ? 'left' : 'right'}" x="${milli(SCALE_X * x + (left ? 5 : -5))}" y="${milli(SCALE_Y * y + 14)}">${text}</text>`);

function grid(rows: number, end: number): string[] {
  const height = milli(SCALE_Y * rows);
  const lines = [`<rect class="box" x="0" y="0" width="${milli(SCALE_X * end)}" height="${height}" />`];
  for (let at = 0; at <= end; at += TENTH_OF_A_SECOND) {
    const x = milli(SCALE_X * at);
    const kind = at % 5_000_000 === 0 ? 'sec5' : at % 1_000_000 === 0 ? 'sec1' : 'sec01';
    lines.push(`  <line class="${kind}" x1="${x}" y1="0" x2="${x}" y2="${height}" />`);
    if (kind !== 'sec01') lines.push(`  <text class="sec" x="${x}" y="${milli(-5)}" >${(0.000001 * at).toFixed(1)}s</text>`);
  }
  return lines;
}

const SVG_PROLOGUE = `<?xml version="1.0" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">`;

const SVG_COMMENT = `<!-- This file is a systemd-analyze SVG file. It is best rendered in a   -->
<!-- browser such as Chrome, Chromium or Firefox. Other applications     -->
<!-- that render these files properly but much slower are ImageMagick,   -->
<!-- gimp, inkscape, etc. To display the files on your system, just      -->
<!-- point your browser to this file.                                    -->
`;

const SVG_STYLE = `<defs>
  <style type="text/css">
    <![CDATA[
      rect       { stroke-width: 1; stroke-opacity: 0; }
      rect.background   { fill: rgb(255,255,255); }
      rect.activating   { fill: rgb(255,0,0); fill-opacity: 0.7; }
      rect.active       { fill: rgb(200,150,150); fill-opacity: 0.7; }
      rect.deactivating { fill: rgb(150,100,100); fill-opacity: 0.7; }
      rect.kernel       { fill: rgb(150,150,150); fill-opacity: 0.7; }
      rect.initrd       { fill: rgb(150,150,150); fill-opacity: 0.7; }
      rect.firmware     { fill: rgb(150,150,150); fill-opacity: 0.7; }
      rect.loader       { fill: rgb(150,150,150); fill-opacity: 0.7; }
      rect.userspace    { fill: rgb(150,150,150); fill-opacity: 0.7; }
      rect.security     { fill: rgb(144,238,144); fill-opacity: 0.7; }
      rect.generators   { fill: rgb(102,204,255); fill-opacity: 0.7; }
      rect.unitsload    { fill: rgb( 82,184,255); fill-opacity: 0.7; }
      rect.box   { fill: rgb(240,240,240); stroke: rgb(192,192,192); }
      line       { stroke: rgb(64,64,64); stroke-width: 1; }
//    line.sec1  { }
      line.sec5  { stroke-width: 2; }
      line.sec01 { stroke: rgb(224,224,224); stroke-width: 1; }
      text       { font-family: Verdana, Helvetica; font-size: 14px; }
      text.left  { font-family: Verdana, Helvetica; font-size: 14px; text-anchor: start; }
      text.right { font-family: Verdana, Helvetica; font-size: 14px; text-anchor: end; }
      text.sec   { font-size: 10px; }
    ]]>
   </style>
</defs>
`;
