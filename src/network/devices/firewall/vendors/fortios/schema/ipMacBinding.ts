import * as rejections from './rejections';
import {
  address, choice, enable, text,
  type FortiObjectView, type FortiTableSpec,
} from './types';

const NAMED_PAIR = 'noname';

export const FIREWALL_IPMACBINDING_SETTING: FortiTableSpec = {
  path: ['firewall', 'ipmacbinding', 'setting'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 22.1,
  help: 'Configure IP to MAC binding settings.',
  attributes: [
    enable('bindthroughfw', 'Enable/disable use of IP/MAC binding to filter packets that would normally go through the firewall.'),
    enable('bindtofw', 'Enable/disable use of IP/MAC binding to filter packets that would normally go to the firewall.'),
    {
      ...choice('undefinedhost', 'Select action to take on packets with IP/MAC addresses not in the binding list (default = block).', [
        { keyword: 'allow', description: 'Allow packets with IP and MAC addresses that are not in the binding list.' },
        { keyword: 'block', description: 'Block packets with IP and MAC addresses that are not in the binding list.' },
      ], 'block'),
      availableWhen: (object: FortiObjectView) => object.effective('bindthroughfw')[0] === 'enable'
        || object.effective('bindtofw')[0] === 'enable',
    },
  ],
  onCommit(object, context) {
    context.device.applyIpMacBindingSetting({
      bindThroughFirewall: object.effective('bindthroughfw')[0] === 'enable',
      bindToFirewall: object.effective('bindtofw')[0] === 'enable',
      undefinedHost: object.effective('undefinedhost')[0] === 'allow' ? 'allow' : 'block',
    });
  },
};

export const FIREWALL_IPMACBINDING_TABLE: FortiTableSpec = {
  path: ['firewall', 'ipmacbinding', 'table'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 22.2,
  help: 'Configure IP to MAC address pairs in the IP/MAC binding table.',
  attributes: [
    {
      name: 'seq-num', help: 'Entry number.', quoted: false, readOnly: true,
      parts: [{ name: 'seq-num', type: 'INT', description: 'Entry number.', range: [0, 4294967295] }],
    },
    address('ip', 'IPv4 address portion of the pair (format: xxx.xxx.xxx.xxx).', '0.0.0.0'),
    {
      name: 'mac', help: 'MAC address portion of the pair (format = xx:xx:xx:xx:xx:xx in hexadecimal).', quoted: false,
      parts: [{ name: 'mac', type: 'MAC_ADDR', description: 'MAC address.' }],
      defaultValue: ['00:00:00:00:00:00'],
      rejects: rejections.invalidBindingMac,
    },
    { ...text('name', 'Name of the pair (optional, default = no name).'), quoted: true, defaultValue: [NAMED_PAIR] },
    enable('status', 'Enable/disable this IP-mac binding pair.'),
  ],
  onCommit(object, context) {
    if ((object.effective('ip')[0] ?? '0.0.0.0') === '0.0.0.0') return "Attribute 'ip' MUST be set.";
    context.device.applyIpMacBinding({
      id: Number(object.key),
      ip: object.effective('ip')[0] ?? '0.0.0.0',
      mac: object.effective('mac')[0] ?? '00:00:00:00:00:00',
      name: object.effective('name')[0] ?? NAMED_PAIR,
      enabled: object.effective('status')[0] === 'enable',
    });
  },
  onDelete(key, context) {
    context.device.removeIpMacBinding(Number(key));
  },
};

export const IPMACBINDING_SPECS: readonly FortiTableSpec[] = Object.freeze([
  FIREWALL_IPMACBINDING_SETTING, FIREWALL_IPMACBINDING_TABLE,
]);
