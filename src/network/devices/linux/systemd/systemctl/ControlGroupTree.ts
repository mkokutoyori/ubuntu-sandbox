import { ellipsized } from '../../journal/JournalText';
import { systemdPalette, type SystemdPalette } from '../SystemdColors';
import type { InspectedProcess } from '../properties/UnitInspector';

interface GroupNode {
  readonly children: Map<string, GroupNode>;
  readonly processes: InspectedProcess[];
}

export interface ControlGroupListing {
  readonly palette?: SystemdPalette;
  readonly columns?: number;
  readonly kernelThreads?: boolean;
  readonly emptyGroups?: readonly string[];
}

const NARROWEST_COMMAND = 20;
const BRANCH_WIDTH = 2;

function descendant(top: GroupNode, root: string, group: string): GroupNode | null {
  if (group !== root && !group.startsWith(root === '/' ? root : `${root}/`)) return null;
  let node = top;
  for (const part of group.slice(root.length).split('/').filter(Boolean)) {
    const child: GroupNode = node.children.get(part) ?? { children: new Map(), processes: [] };
    node.children.set(part, child);
    node = child;
  }
  return node;
}

function treeOf(processes: Iterable<InspectedProcess>, root: string, { kernelThreads = false, emptyGroups = [] }: ControlGroupListing): GroupNode {
  const top: GroupNode = { children: new Map(), processes: [] };
  for (const process of processes) {
    if (kernelThreads || !process.kernelThread) descendant(top, root, process.group)?.processes.push(process);
  }
  for (const group of emptyGroups) descendant(top, root, group);
  return top;
}

function linesOf(node: GroupNode, prefix: string, columns: number, palette: SystemdPalette): string[] {
  const children = [...node.children].sort(([a], [b]) => (a < b ? -1 : 1));
  const processes = [...node.processes].sort((a, b) => a.pid - b.pid);
  const width = Math.max(0, ...processes.map(({ pid }) => String(pid).length));
  const { grey, normal } = palette;
  const available = columns > width + 3 ? columns - width - 3 : NARROWEST_COMMAND;
  const shown = (command: string): string => (command.length > available ? ellipsized(command, available) : command);
  const branch = (last: boolean): string => (last ? '└─' : '├─');
  return [
    ...processes.map(({ pid, command }, index) => `${prefix}${branch(index === processes.length - 1 && children.length === 0)}${grey}${String(pid).padStart(width)} ${shown(command)}${normal}`),
    ...children.flatMap(([name, child], index) => {
      const last = index === children.length - 1;
      return [`${prefix}${branch(last)}${name} `, ...linesOf(child, `${prefix}${last ? '  ' : '│ '}`, columns - BRANCH_WIDTH, palette)];
    }),
  ];
}

export function controlGroupLines(processes: Iterable<InspectedProcess>, root: string, prefix: string, listing: ControlGroupListing = {}): string[] {
  return linesOf(treeOf(processes, root, listing), prefix, listing.columns ?? Number.POSITIVE_INFINITY, listing.palette ?? systemdPalette(false));
}
