import { compactVlanList, parseVlanList } from '../cli/vlanList';

const HEADER = /^(Building configuration|Current configuration)/;
const BANNER_OPENING = /^banner\s+\S+\s+\^C(?!.*\^C)/;
const BANNER_CLOSING = '^C';
const PER_VLAN_TREE = /^((?:no )?spanning-tree vlan) ([\d,-]+)((?: [a-z-]+ \d+)?)$/;

interface PerVlanTree {
  readonly command: string;
  readonly setting: string;
  readonly vlans: Set<number>;
}

function perVlanTree(line: string): PerVlanTree | null {
  const parts = PER_VLAN_TREE.exec(line);
  const vlans = parts === null ? null : parseVlanList(parts[2]);
  return vlans === null ? null : { command: parts![1], setting: parts![3], vlans };
}

export function ciscoConfigReplayLines(text: string): string[] {
  const out: string[] = ['configure terminal'];
  const trees: Array<PerVlanTree & { readonly at: number }> = [];
  let atBase = true;
  let interfaceOpen = false;
  let interfaceShut = false;
  let wasIndented = false;
  let insideBanner = false;

  const closeInterface = (): void => {
    if (interfaceOpen && !interfaceShut) out.push('no shutdown');
    interfaceOpen = false;
    interfaceShut = false;
  };
  const toBase = (): void => {
    if (!atBase) out.push('end', 'configure terminal');
    atBase = true;
  };

  for (const raw of text.split('\n')) {
    if (insideBanner) {
      out.push(raw);
      insideBanner = !raw.includes(BANNER_CLOSING);
      continue;
    }
    const line = raw.trim();
    if (!line || HEADER.test(line)) continue;
    if (line === '!') {
      closeInterface();
      toBase();
      wasIndented = false;
      continue;
    }
    const indented = /^\s/.test(raw);
    if (!indented) {
      closeInterface();
      if (wasIndented) toBase();
    }
    const tree = indented ? null : perVlanTree(line);
    if (tree !== null) {
      const last = trees[trees.length - 1];
      if (last?.at === out.length - 1 && last.command === tree.command && last.setting === tree.setting) {
        for (const vlan of tree.vlans) last.vlans.add(vlan);
        continue;
      }
      trees.push({ ...tree, at: out.length });
    }
    out.push(line);
    insideBanner = BANNER_OPENING.test(line);
    if (!indented) {
      atBase = false;
      interfaceOpen = /^interface\s/.test(line);
    } else if (line === 'shutdown') {
      interfaceShut = true;
    }
    wasIndented = indented;
  }
  closeInterface();
  out.push('end');
  for (const tree of trees) out[tree.at] = `${tree.command} ${compactVlanList(tree.vlans)}${tree.setting}`;
  return out;
}
