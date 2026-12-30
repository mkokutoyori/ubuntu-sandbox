import { LINUX_ADDRESS_LABELS } from '@/network/layers/internet/DestinationSelection';
import { emit } from '../../../kerberos/Krb5ToolOutput';
import { readLinkState } from '../../../net/NetworkdStateFiles';
import { renderTable, type TableColumn } from '../../../systemd/SystemdTable';
import { acquireLinks, operationalColor, plainCell, setupColor, tableWidth, valueOrAbsent, type NetworkctlRun } from './NetworkctlHost';

const LIST_COLUMNS: readonly TableColumn[] = [
  { header: 'idx', align: 'right', minimumWidth: 3, weight: 0 }, { header: 'link', align: 'left' }, { header: 'type', align: 'left' },
  { header: 'operational', align: 'left' }, { header: 'setup', align: 'left' },
];
const LABEL_COLUMNS: readonly TableColumn[] = [{ header: 'label', align: 'right' }, { header: 'prefix/prefixlen', align: 'right' }];

export function listLinks(run: NetworkctlRun, patterns: readonly string[]): boolean {
  const { ctx, settings, palette, out } = run;
  const links = acquireLinks(run, patterns);
  if (links === null) return false;
  const rows = links.map(({ index, name, type }) => {
    const state = readLinkState(ctx.executor.vfs, index);
    const setup = state?.ADMIN_STATE ?? 'unmanaged';
    return [
      plainCell(String(index)), plainCell(name), plainCell(type),
      valueOrAbsent(run, state?.OPER_STATE, operationalColor(run, name, state?.OPER_STATE)), plainCell(setup, setupColor(run, setup)),
    ];
  });
  emit(out, 'stdout', renderTable(LIST_COLUMNS, rows, settings.legend, palette, tableWidth(run)));
  if (settings.legend) emit(out, 'stdout', `\n${links.length} links listed.\n`);
  return true;
}

export function listAddressLabels(run: NetworkctlRun): boolean {
  const rows = [...LINUX_ADDRESS_LABELS].sort((a, b) => a.value - b.value)
    .map(({ prefix, length, value }) => [plainCell(String(value)), plainCell(`${prefix.ipv4Mapped() === null ? prefix : `::ffff:${prefix.ipv4Mapped()}`}/${length}`)]);
  emit(run.out, 'stdout', renderTable(LABEL_COLUMNS, rows, true, run.palette, tableWidth(run)));
  return true;
}
