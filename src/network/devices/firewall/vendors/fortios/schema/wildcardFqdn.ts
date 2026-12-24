import { wildcardFqdnAddress } from '../../../model/AddressObject';
import { count, refList, text, word, type FortiTableSpec } from './types';

const fqdnRejection = (value: string) => value.includes('*') && /^[A-Za-z0-9*._-]+$/.test(value)
  ? null
  : { lines: [`Warning: invalid wildcard-fqdn '${value}'`, `node_check_object fail! for wildcard-fqdn ${value}`], code: -651 };

export const FIREWALL_WILDCARD_FQDN_CUSTOM: FortiTableSpec = {
  path: ['firewall', 'wildcard-fqdn', 'custom'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 100.1,
  help: 'Config global/VDOM Wildcard FQDN address.',
  attributes: [
    { ...word('name', 'Address name.'), readOnly: true },
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }] },
    { ...text('wildcard-fqdn', 'Wildcard FQDN.'), quoted: true, rejects: fqdnRejection },
    count('color', 'GUI icon color.', 0, 32, 0),
    { ...text('comment', 'Comment.'), quoted: true },
  ],
  onCommit(object, context) {
    const pattern = object.effective('wildcard-fqdn')[0] ?? '';
    if (pattern === '') return 'Warning: no wildcard in wildcard-fqdn: \nobject check operator error, -651, discard the setting';
    context.objects.removeAddress(object.key);
    context.objects.addAddress(wildcardFqdnAddress(object.key, pattern, { comment: object.effective('comment')[0] || undefined }));
    return undefined;
  },
  onDelete(key, context) {
    context.objects.removeAddress(key);
  },
};

export const FIREWALL_WILDCARD_FQDN_GROUP: FortiTableSpec = {
  path: ['firewall', 'wildcard-fqdn', 'group'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 100.2,
  help: 'Config global Wildcard FQDN address groups.',
  attributes: [
    { ...word('name', 'Address group name.'), readOnly: true },
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }] },
    refList('member', 'Address group members.', ['firewall wildcard-fqdn custom']),
    count('color', 'GUI icon color.', 0, 32, 0),
    { ...text('comment', 'Comment.'), quoted: true },
  ],
  onCommit(object, context) {
    const members = object.effective('member');
    if (members.length === 0) return "Attribute 'member' MUST be set.";
    context.objects.removeAddressGroup(object.key);
    context.objects.addAddressGroup(object.key, members, object.effective('comment')[0] || undefined, []);
    return undefined;
  },
  onDelete(key, context) {
    context.objects.removeAddressGroup(key);
  },
};
