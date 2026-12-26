import { isAnywhere, type RuleSide, type UfwRule } from './UfwRule';

export type StatusView = 'plain' | 'verbose' | 'numbered';

const row = (to: string, action: string, from: string): string => `${to.padEnd(26)} ${action.padEnd(12)}${from}\n`;

function locationOf(rule: UfwRule, side: RuleSide, view: StatusView, showsProtocol: boolean): string {
  const [address, port, app] = side === 'dst' ? [rule.dst, rule.dport, rule.dapp] : [rule.src, rule.sport, rule.sapp];
  const isAnyAddress = isAnywhere(address);
  const v6Mark = rule.v6 && address === '::/0' ? ' (v6)' : '';
  const shownPort = view !== 'verbose' && app !== '' ? `${app}${v6Mark}` : port;
  const protocol = showsProtocol && rule.protocol !== 'any' ? `/${rule.protocol}` : '';
  let location = isAnyAddress ? '' : address;
  if (shownPort !== 'any') {
    location = `${location === '' ? '' : `${location} `}${shownPort}${protocol}`;
    if (view === 'verbose' && app !== '') location += ` (${app}${v6Mark})`;
    if (rule.v6 && rule.src === '::/0' && rule.dst === '::/0' && !location.includes(' (v6)')) location += ' (v6)';
  } else if (isAnyAddress) {
    location = `Anywhere${rule.dst === rule.src && rule.dport === rule.sport ? protocol : ''}${address === '::/0' ? ' (v6)' : ''}`;
  } else if (rule.dport === rule.sport) location += protocol;
  const facing = (side === 'dst') === rule.forward ? rule.interfaceOut : rule.interfaceIn;
  return facing === '' ? location : `${location} on ${facing}`;
}

export function statusReport(rules: readonly UfwRule[], view: StatusView): string {
  const seen = new Set<string>();
  const incoming: string[] = [];
  const outgoing: string[] = [];
  const routed: string[] = [];
  let number = 1;
  for (const rule of rules) {
    const isGrouped = view !== 'verbose' && rule.isApplicationRule;
    if (isGrouped) {
      const tuple = rule.applicationTuple();
      if (seen.has(tuple)) continue;
      seen.add(tuple);
    }
    const [to, from] = [locationOf(rule, 'dst', view, !isGrouped), locationOf(rule, 'src', view, !isGrouped)];
    const attributes = [...(rule.logtype === '' ? [] : [rule.logtype]), ...(view === 'numbered' && rule.direction === 'out' ? ['out'] : [])];
    const direction = rule.forward ? 'FWD' : rule.direction === 'in' && view === 'plain' ? '' : rule.direction.toUpperCase();
    const line = `${view === 'numbered' ? `[${String(number).padStart(2)}] ` : ''}${to.padEnd(26)} ${`${rule.action.toUpperCase()} ${direction}`.padEnd(12)}${from.padEnd(26)}`
      + `${attributes.length === 0 ? '' : ` (${attributes.join(', ')})`}${rule.comment === '' ? '' : ` # ${rule.decodedComment()}`}\n`;
    const list = view === 'numbered' || (!rule.forward && rule.direction !== 'out') ? incoming : rule.forward ? routed : outgoing;
    list.push(line);
    number += 1;
  }
  const [first, ...others] = [incoming, outgoing, routed].map((lines) => lines.join(''));
  if (first === '' && others.every((block) => block === '')) return '';
  const margin = view === 'numbered' ? '     ' : '';
  const blocks = others.map((block) => (block === '' ? '' : `${first === '' ? '' : '\n'}${block}`));
  return `\n\n${margin}${row('To', 'Action', 'From')}${margin}${row('--', '------', '----')}${first}${blocks.join('')}`;
}
