import type { InspectedProcess } from '../properties/UnitInspector';

interface GroupNode {
  readonly children: Map<string, GroupNode>;
  readonly processes: InspectedProcess[];
}

function treeOf(processes: Iterable<InspectedProcess>, root: string): GroupNode {
  const top: GroupNode = { children: new Map(), processes: [] };
  for (const process of processes) {
    if (process.kernelThread || (process.group !== root && !process.group.startsWith(root === '/' ? root : `${root}/`))) continue;
    let node = top;
    for (const part of process.group.slice(root.length).split('/').filter(Boolean)) {
      const child: GroupNode = node.children.get(part) ?? { children: new Map(), processes: [] };
      node.children.set(part, child);
      node = child;
    }
    node.processes.push(process);
  }
  return top;
}

function linesOf(node: GroupNode, prefix: string): string[] {
  const children = [...node.children].sort(([a], [b]) => (a < b ? -1 : 1));
  const processes = [...node.processes].sort((a, b) => a.pid - b.pid);
  const width = Math.max(0, ...processes.map(({ pid }) => String(pid).length));
  const branch = (last: boolean): string => (last ? '└─' : '├─');
  return [
    ...processes.map(({ pid, command }, index) => `${prefix}${branch(index === processes.length - 1 && children.length === 0)}${String(pid).padStart(width)} ${command}`),
    ...children.flatMap(([name, child], index) => {
      const last = index === children.length - 1;
      return [`${prefix}${branch(last)}${name} `, ...linesOf(child, `${prefix}${last ? '  ' : '│ '}`)];
    }),
  ];
}

export function controlGroupLines(processes: Iterable<InspectedProcess>, root: string, prefix: string): string[] {
  return linesOf(treeOf(processes, root), prefix);
}
