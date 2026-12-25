import { isLldpRouter, lldpCapabilityLegend, lldpCapabilityMask, type LldpCapability } from '@/network/lldp/types';
import type { LldpNeighbor } from '@/network/lldp/LldpAgent';
import { ellipsized } from '../../../journal/JournalText';
import { emit } from '../../../kerberos/Krb5ToolOutput';
import { readLinkState } from '../../../net/NetworkdStateFiles';
import { renderTable, type TableColumn } from '../../../systemd/SystemdTable';
import { acquireLinks, NOT_AVAILABLE, plainCell, tableWidth, type LinkInfo, type NetworkctlRun } from './NetworkctlHost';

const IDENTIFIER_WIDTH = 17;
const NAME_WIDTH = 16;
const CAPABILITIES_WIDTH = 11;
const LEGEND_SEPARATOR = '; ';
const DEFAULT_COLUMNS = 80;
const COLUMNS: readonly TableColumn[] = [
  { header: 'link', align: 'left', minimumWidth: NAME_WIDTH }, { header: 'chassis id', align: 'left', minimumWidth: IDENTIFIER_WIDTH },
  { header: 'system name', align: 'left', minimumWidth: NAME_WIDTH }, { header: 'caps', align: 'left', minimumWidth: CAPABILITIES_WIDTH },
  { header: 'port id', align: 'left', minimumWidth: IDENTIFIER_WIDTH }, { header: 'port description', align: 'left', minimumWidth: NAME_WIDTH },
];

export function lldpNeighborsOf({ ctx }: NetworkctlRun, { index, name, type, netdev }: LinkInfo): LldpNeighbor[] {
  const mode = ctx.netConfig.networkFor(ctx.net, name)?.lldp ?? 'no';
  if (readLinkState(ctx.executor.vfs, index) === null || mode === 'no' || type === 'loopback' || netdev?.kind === 'bond') return [];
  return ctx.net.getLldpNeighbors(name).filter(({ remoteCapabilities }) => mode === 'yes' || remoteCapabilities === undefined || isLldpRouter(remoteCapabilities));
}

function legendText(capabilities: readonly LldpCapability[], everything: boolean, columns: number): string {
  const lines = [''];
  for (const item of lldpCapabilityLegend(capabilities, everything)) {
    const current = lines[lines.length - 1];
    if (current === '') lines[lines.length - 1] = item;
    else if (current.length + item.length + LEGEND_SEPARATOR.length > columns) lines.push(item);
    else lines[lines.length - 1] = `${current}${LEGEND_SEPARATOR}${item}`;
  }
  return `\nCapability Flags:\n${lines.join('\n')}\n`;
}

export function listLldpNeighbors(run: NetworkctlRun, patterns: readonly string[]): boolean {
  const { ctx, settings, palette, out, onTerminal } = run;
  const links = acquireLinks(run, patterns);
  if (links === null) return false;
  const found = links.flatMap((link) => lldpNeighborsOf(run, link).map((neighbor) => ({ link, neighbor })));
  const shortened = (value: string | undefined, width: number) => plainCell(value ? ellipsized(value, width) : NOT_AVAILABLE);
  const rows = found.map(({ link, neighbor }) => [
    plainCell(link.name), shortened(neighbor.chassisId, IDENTIFIER_WIDTH), shortened(neighbor.systemName, NAME_WIDTH),
    plainCell(neighbor.remoteCapabilities === undefined ? NOT_AVAILABLE : lldpCapabilityMask(neighbor.remoteCapabilities)),
    shortened(neighbor.portId, IDENTIFIER_WIDTH), shortened(neighbor.portDescription, NAME_WIDTH),
  ]);
  emit(out, 'stdout', renderTable(COLUMNS, rows, settings.legend, palette, tableWidth(run)));
  if (!settings.legend) return true;
  const capabilities = found.flatMap(({ neighbor }) => neighbor.remoteCapabilities ?? []);
  if (capabilities.length > 0) emit(out, 'stdout', legendText(capabilities, settings.all, onTerminal ? ctx.executor.terminalColumns() : DEFAULT_COLUMNS));
  emit(out, 'stdout', `\n${found.length} neighbors listed.\n`);
  return true;
}
