import { choice, count, reference, word, type FortiTableSpec } from './types';

export function ospfRedistribute(process: 'ospf' | 'ospf6'): FortiTableSpec {
  return {
    path: ['router', process, 'redistribute'],
    keyOnConfigLine: true,
    predefined: ['connected', 'static', 'rip', 'bgp', 'isis'],
    getRowLine: entry => `name:     ${entry.key}       status: ${entry.effective('status')[0]}            metric: ${entry.effective('metric')[0]}           routemap: ${entry.effective('routemap')[0] ?? ''}`.trimEnd(),
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'netgrp',
    renderOrder: 3,
    help: 'Redistribute configuration.',
    attributes: [
      { ...word('name', 'Redistribute name.'), readOnly: true },
      choice('status', 'Status.', [
        { keyword: 'enable', description: 'Enable setting.' },
        { keyword: 'disable', description: 'Disable setting.' },
      ], 'disable'),
      count('metric', 'Redistribute metric setting.', 0, 16777214, 0),
      { ...reference('routemap', 'Route map name.', ['router route-map']), datasourceReference: true },
      choice('metric-type', 'Metric type.', [
        { keyword: '1', description: 'Type 1.' },
        { keyword: '2', description: 'Type 2.' },
      ], '2'),
      ...(process === 'ospf' ? [count('tag', 'Tag value.', 0, 4294967295, 0)] : []),
    ],
  };
}
