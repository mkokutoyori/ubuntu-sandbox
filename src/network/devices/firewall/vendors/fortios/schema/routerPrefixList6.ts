import { choice, count, text, word, type FortiTableSpec } from './types';
import { parseIpv6Prefix } from '../../../../../core/Ipv6Arithmetic';

const ANY = 'any';

const PREFIX_LIST6_RULE: FortiTableSpec = {
  path: ['router', 'prefix-list6', 'rule'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'IPv6 prefix list rule.',
  attributes: [
    { ...word('id', 'Rule ID.'), readOnly: true },
    choice('action', 'Permit or deny packets that match this rule.', [
      { keyword: 'permit', description: 'Allow or permit packets that match this rule.' },
      { keyword: 'deny', description: 'Deny packets that match this rule.' },
    ], 'permit'),
    {
      name: 'prefix6', help: 'IPv6 prefix to define regular filter criteria, such as "any" or subnets.', quoted: false,
      parts: [{ name: 'prefix', type: 'WORD', description: 'IPv6 address and prefix length, <address>/<0-128>, or any.' }],
      defaultValue: [ANY],
      showDefault: true,
      acceptsValue: (value) => value === ANY || parseIpv6Prefix(value) !== null,
      expectedValue: 'either `any` or an IPv6 prefix such as `2001:db8::/64`.',
    },
    { ...count('ge', 'Minimum prefix length to be matched (0 - 128).', 0, 128, 0), defaultValue: [''], unsetWhenEmpty: true, showDefault: true },
    { ...count('le', 'Maximum prefix length to be matched (0 - 128).', 0, 128, 0), defaultValue: [''], unsetWhenEmpty: true, showDefault: true },
  ],
};

export const ROUTER_PREFIX_LIST6: FortiTableSpec = {
  path: ['router', 'prefix-list6'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 228.1,
  help: 'Configure IPv6 prefix lists.',
  attributes: [
    { ...word('name', 'Prefix list name.'), readOnly: true },
    text('comments', 'Comment.'),
  ],
  children: [PREFIX_LIST6_RULE],
  onCommit(object, context) {
    context.device.applyPrefixList6({
      name: object.key,
      comments: object.effective('comments')[0] || undefined,
      rules: object.childEntries('rule').map((entry) => {
        const prefix = parseIpv6Prefix(entry.effective('prefix6')[0] ?? ANY);
        const bound = (name: string) => (entry.isExplicit(name) ? Number.parseInt(entry.effective(name)[0] ?? '0', 10) : undefined);
        const lessEqual = bound('le') ?? (prefix === null ? 128 : undefined);
        return {
          index: Number.parseInt(entry.key, 10),
          action: entry.effective('action')[0] === 'deny' ? 'deny' as const : 'permit' as const,
          network: prefix?.address ?? '::',
          prefixLength: prefix?.prefixLength ?? 0,
          greaterEqual: bound('ge'),
          lessEqual,
        };
      }),
    });
  },
  onDelete(key, context) {
    context.device.removePrefixList6(key);
  },
};
