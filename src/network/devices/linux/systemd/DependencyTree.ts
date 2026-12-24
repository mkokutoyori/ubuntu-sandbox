import type { ServiceState } from '../LinuxServiceManager';
import { type SystemdPalette } from './SystemdColors';
import { DependencyGraph, fullUnitName } from '@/network/devices/linux/systemd/DependencyGraph';

const CHILD_KINDS = ['requires', 'bindsTo', 'wants'] as const;

export interface DependencyTreeStyle {
  readonly stateOf: (unit: string) => ServiceState | null;
  readonly palette: SystemdPalette;
}

const STATE_GLYPHS: Readonly<Record<ServiceState, string>> = {
  active: '●', activating: '●', deactivating: '●', inactive: '○', failed: '×',
};

function stateColor(state: ServiceState | null, palette: SystemdPalette): string {
  if (state === 'active' || state === 'activating') return palette.highlightGreen;
  return state === 'inactive' || state === 'deactivating' ? palette.normal : palette.highlightRed;
}

export function renderDependencyTree(root: string, graph: DependencyGraph, { stateOf, palette }: DependencyTreeStyle): string {
  const lines = [fullUnitName(root)];
  const visited = new Set([root]);
  const walk = (unit: string, prefix: string): void => {
    const children = childrenOf(unit, graph);
    children.forEach((child, index) => {
      const last = index === children.length - 1;
      const state = stateOf(child);
      const glyph = state === null ? ' ' : STATE_GLYPHS[state];
      lines.push(`${stateColor(state, palette)}${glyph}${palette.normal} ${prefix}${last ? '└─' : '├─'}${fullUnitName(child)}`);
      if (!visited.has(child)) {
        visited.add(child);
        walk(child, `${prefix}${last ? '  ' : '│ '}`);
      }
    });
  };
  walk(root, '');
  return lines.join('\n');
}

function childrenOf(unit: string, graph: DependencyGraph): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const kind of CHILD_KINDS) {
    for (const dep of graph.edges(unit, kind)) {
      if (!seen.has(dep)) {
        seen.add(dep);
        out.push(dep);
      }
    }
  }
  return out;
}
