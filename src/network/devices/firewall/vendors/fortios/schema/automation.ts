import * as rejections from './rejections';
import {
  choice, count, reference, text, word,
  type FortiObjectView, type FortiTableSpec,
} from './types';

const EVENT_LOG_IDS: readonly string[] = Object.freeze([
  '0100022011', '0100022012', '0100032001', '0100032002', '0100032003', '0100032023',
  '0100032042', '0100032043', '0100032701', '0100044547', '0102043008',
]);

const logidRejection = (value: string) => {
  const padded = value.padStart(10, '0');
  if (/^\d+$/.test(value) && EVENT_LOG_IDS.includes(padded)) return null;
  return { lines: [`unrecognized logid:${value}`, `node_check_object fail! for id ${value}`], code: -651 };
};

export const SYSTEM_AUTOMATION_TRIGGER: FortiTableSpec = {
  path: ['system', 'automation-trigger'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 590,
  help: 'Trigger for automation stitches.',
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    text('description', 'Description.'),
    choice('event-type', 'Event type.', [
      { keyword: 'ioc', description: 'Indicator of compromise detected.' },
      { keyword: 'event-log', description: 'Specific log event.' },
      { keyword: 'reboot', description: 'Reboot of the FortiGate.' },
      { keyword: 'low-memory', description: 'Conserve mode.' },
      { keyword: 'high-cpu', description: 'High CPU.' },
      { keyword: 'license-near-expiry', description: 'License near expiry.' },
      { keyword: 'ha-failover', description: 'HA failover.' },
      { keyword: 'anomaly-logs', description: 'Anomaly logs.' },
      { keyword: 'virus-ips-db-updated', description: 'AV/IPS database updated.' },
      { keyword: 'stitch', description: 'Trigger by another stitch.' },
      { keyword: 'default', description: 'Default.' },
    ], 'default'),
    {
      name: 'logid',
      help: 'Log IDs to trigger event.',
      quoted: false,
      multiValue: true,
      parts: [{ name: 'logid', type: 'INT', description: 'Log ID.', range: [0, 4294967295] }],
      defaultValue: [],
      rejects: logidRejection,
      availableWhen: (object: FortiObjectView) => object.effective('event-type')[0] === 'event-log',
    },
  ],
  onCommit(object) {
    if (object.effective('event-type')[0] === 'event-log' && object.effective('logid').length === 0) {
      return 'logid should be set for event-log trigger.\nobject set operator error, -651 discard the setting';
    }
  },
};

export const SYSTEM_AUTOMATION_ACTION: FortiTableSpec = {
  path: ['system', 'automation-action'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 591,
  help: 'Action for automation stitches.',
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    text('description', 'Description.'),
    choice('action-type', 'Action type.', [
      { keyword: 'email', description: 'Send notification email.' },
      { keyword: 'cli-script', description: 'Run CLI script.' },
      { keyword: 'webhook', description: 'Send an HTTP request.' },
      { keyword: 'alert', description: 'Send an alert.' },
      { keyword: 'quarantine', description: 'Quarantine a device.' },
      { keyword: 'disable-ssid', description: 'Disable a SSID.' },
      { keyword: 'ban-ip', description: 'Ban an IP address.' },
    ], 'alert'),
    {
      ...text('email-to', 'Email addresses.'),
      rejects: rejections.invalidEmail('name'),
      availableWhen: (object: FortiObjectView) => object.effective('action-type')[0] === 'email',
    },
    {
      ...text('email-subject', 'Email subject.'),
      availableWhen: (object: FortiObjectView) => object.effective('action-type')[0] === 'email',
    },
    count('minimum-interval', 'Limit execution to no more than once in this interval (seconds).', 0, 2592000, 0),
  ],
  onCommit() {},
};

export const SYSTEM_AUTOMATION_STITCH: FortiTableSpec = {
  path: ['system', 'automation-stitch'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 592,
  help: 'Automation stitches.',
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    text('description', 'Description.'),
    {
      ...reference('trigger', 'Trigger name.', ['system automation-trigger']),
      datasourceReference: true,
    },
    choice('status', 'Enable/disable this stitch.', [
      { keyword: 'enable', description: 'Enable this stitch.' },
      { keyword: 'disable', description: 'Disable this stitch.' },
    ], 'enable'),
  ],
  onCommit(object) {
    if ((object.effective('trigger')[0] ?? '') === '') return "Attribute 'trigger' MUST be set.";
  },
};

export const AUTOMATION_SPECS: readonly FortiTableSpec[] = Object.freeze([
  SYSTEM_AUTOMATION_TRIGGER, SYSTEM_AUTOMATION_ACTION, SYSTEM_AUTOMATION_STITCH,
]);
