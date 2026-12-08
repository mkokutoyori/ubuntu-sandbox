import {
  choice, count, refList, text, word,
  type FortiObjectView, type FortiTableSpec,
} from './types';

const ADDRESS_TARGETS = ['firewall address', 'firewall addrgrp'];
const PORT_PROTOCOLS = ['6', '17', '132'];

const withPorts = (object: FortiObjectView): boolean => PORT_PROTOCOLS.includes(object.effective('protocol')[0] ?? '0');

const PORT_RANGE: FortiTableSpec = {
  availableWhen: withPorts,
  path: ['port-range'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 33.3,
  help: 'Port ranges in the custom entry.',
  attributes: [
    { name: 'id', help: 'Port range ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    count('start-port', 'Starting TCP/UDP/SCTP destination port (0 to 65535).', 0, 65535, 1),
    count('end-port', 'Ending TCP/UDP/SCTP destination port (0 to 65535).', 0, 65535, 65535),
  ],
  onCommit(object) {
    if (Number(object.effective('start-port')[0] ?? '1') > Number(object.effective('end-port')[0] ?? '65535')) {
      return 'The start port must not be greater than the end port.';
    }
  },
};

const ENTRY: FortiTableSpec = {
  path: ['entry'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 33.2,
  help: 'Entries added to the Internet Service database and custom database.',
  attributes: [
    { name: 'id', help: 'Entry ID (1 - 255).', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    choice('addr-mode', 'Address mode (IPv4 or IPv6).', [
      { keyword: 'ipv4', description: 'IPv4 mode.' }, { keyword: 'ipv6', description: 'IPv6 mode.' },
    ], 'ipv4'),
    count('protocol', 'Integer value for the protocol type as defined by IANA (0 - 255).', 0, 255, 0),
    { ...refList('dst', 'Destination address or address group name.', ADDRESS_TARGETS), datasourceReference: true },
  ],
  children: [PORT_RANGE],
  onCommit(object) {
    if (object.effective('dst').length === 0) return 'Please input destination address.\nobject check operator error, -56, discard the setting';
  },
};

export const FIREWALL_INTERNET_SERVICE_CUSTOM: FortiTableSpec = {
  path: ['firewall', 'internet-service-custom'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 33.1,
  help: 'Configure custom Internet Services.',
  attributes: [
    { ...word('name', 'Internet Service name.'), readOnly: true },
    {
      ...count('reputation', 'Reputation level of the custom Internet Service.', 1, 5, 3),
      rejects: (value: string) => Number(value) >= 1 && Number(value) <= 5 ? null : { lines: ['entry not found in datasource'], code: -3 },
    },
    { ...text('comment', 'Comment.'), quoted: true },
  ],
  children: [ENTRY],
  onCommit(object, context) {
    const entries = object.childEntries('entry');
    if (entries.length === 0) return 'Custom internet service must have at least one entry.\nobject set operator error, -56 discard the setting';
    context.device.applyInternetServiceCustom({
      name: object.key,
      entries: entries.map(entry => ({
        id: Number(entry.key),
        protocol: Number(entry.effective('protocol')[0] ?? '0'),
        portRanges: withPorts(entry)
          ? entry.childEntries('port-range').map(range => ({
            from: Number(range.effective('start-port')[0] ?? '1'), to: Number(range.effective('end-port')[0] ?? '65535'),
          }))
          : [],
        destinations: [...entry.effective('dst')],
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeInternetServiceCustom(key);
  },
};
