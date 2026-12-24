import * as rejections from './rejections';
import type { AutomationAction, TriggerFrequency } from '../../../automation/AutomationTypes';
import { isEventMessageId } from '../log/eventMessageIds';
import {
  choice, count, enable, reference, refList, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';

const logidRejection = (value: string) => {
  if (/^\d+$/.test(value) && isEventMessageId(Number(value) % 1_000_000)) return null;
  return { lines: [`unrecognized logid:${value}`, `node_check_object fail! for id ${value}`], code: -651 };
};


const first = (object: FortiObjectView, name: string): string => object.effective(name)[0] ?? '';
const numberOf = (object: FortiObjectView, name: string): number => Number.parseInt(first(object, name), 10) || 0;
const given = (values: readonly string[]): string[] => values.filter(value => value !== '');
const whenValue = (name: string, ...values: readonly string[]) =>
  (object: FortiObjectView): boolean => values.includes(first(object, name));

const eventBased = whenValue('trigger-type', 'event-based');
const scheduled = whenValue('trigger-type', 'scheduled');
const onEvent = (...events: readonly string[]) =>
  (object: FortiObjectView): boolean => eventBased(object) && events.includes(first(object, 'event-type'));
const every = (...frequencies: readonly string[]) =>
  (object: FortiObjectView): boolean => scheduled(object) && frequencies.includes(first(object, 'trigger-frequency'));

const VDOM_LOG_EVENTS = ['ips-logs', 'anomaly-logs', 'virus-logs', 'ssh-logs', 'webfilter-violation', 'traffic-violation'] as const;

function entryId(): FortiAttributeSpec {
  return { name: 'id', help: 'Entry ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'Entry ID.', range: [0, 4294967295] }] };
}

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
    choice('trigger-type', 'Trigger type.', [
      { keyword: 'event-based', description: 'Event based trigger.' },
      { keyword: 'scheduled', description: 'Scheduled trigger.' },
    ], 'event-based'),
    {
      ...choice('event-type', 'Event type.', [
        { keyword: 'ioc', description: 'Indicator of compromise detected.' },
        { keyword: 'event-log', description: 'Use log ID as trigger.' },
        { keyword: 'reboot', description: 'Device reboot.' },
        { keyword: 'low-memory', description: 'Conserve mode due to low memory.' },
        { keyword: 'high-cpu', description: 'High CPU usage.' },
        { keyword: 'license-near-expiry', description: 'License near expiration date.' },
        { keyword: 'local-cert-near-expiry', description: 'The local certificate near expiration date.' },
        { keyword: 'ha-failover', description: 'HA failover.' },
        { keyword: 'config-change', description: 'Configuration change.' },
        { keyword: 'security-rating-summary', description: 'Security rating summary.' },
        { keyword: 'virus-ips-db-updated', description: 'Virus and IPS database updated.' },
        { keyword: 'faz-event', description: 'FortiAnalyzer event.' },
        { keyword: 'incoming-webhook', description: 'Incoming webhook call.' },
        { keyword: 'fabric-event', description: 'Fabric connector event.' },
        { keyword: 'ips-logs', description: 'IPS logs.' },
        { keyword: 'anomaly-logs', description: 'Anomaly logs.' },
        { keyword: 'virus-logs', description: 'Virus logs.' },
        { keyword: 'ssh-logs', description: 'SSH logs.' },
        { keyword: 'webfilter-violation', description: 'Webfilter violation.' },
        { keyword: 'traffic-violation', description: 'Traffic violation.' },
        { keyword: 'stitch', description: 'Specified stitch has been triggered.' },
      ], 'ioc'),
      availableWhen: eventBased,
    },
    {
      name: 'logid', help: 'Log IDs to trigger event.', quoted: false, multiValue: true,
      parts: [{ name: 'logid', type: 'INT', description: 'Log ID.', range: [0, 4294967295] }],
      defaultValue: [], rejects: logidRejection, availableWhen: onEvent('event-log'),
    },
    { ...refList('vdom', 'Virtual domain(s) that this trigger is valid for.', ['system vdom-property']), availableWhen: onEvent(...VDOM_LOG_EVENTS) },
    { ...reference('stitch-name', 'Triggering stitch name.', ['system automation-stitch']), availableWhen: onEvent('stitch') },
    {
      ...choice('trigger-frequency', 'Scheduled trigger frequency (default = daily).', [
        { keyword: 'hourly', description: 'Run hourly.' },
        { keyword: 'daily', description: 'Run daily.' },
        { keyword: 'weekly', description: 'Run weekly.' },
        { keyword: 'monthly', description: 'Run monthly.' },
        { keyword: 'once', description: 'Run once at specified date time.' },
      ], 'daily'),
      availableWhen: scheduled,
    },
    {
      ...choice('trigger-weekday', 'Day of week for trigger.',
        ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map(day =>
          ({ keyword: day, description: `${day[0].toUpperCase()}${day.slice(1)}.` })), ''),
      availableWhen: every('weekly'),
    },
    { ...count('trigger-day', 'Day within a month to trigger.', 1, 31, 1), availableWhen: every('monthly') },
    { ...count('trigger-hour', 'Hour of the day on which to trigger (0 - 23, default = 1).', 0, 23, 0), availableWhen: every('daily', 'weekly', 'monthly') },
    { ...count('trigger-minute', 'Minute of the hour on which to trigger (0 - 59, default = 0).', 0, 59, 0), availableWhen: every('hourly', 'daily', 'weekly', 'monthly') },
    {
      name: 'trigger-datetime', help: 'Trigger date and time (YYYY-MM-DD HH:MM:SS).', quoted: false,
      parts: [{ name: 'date', type: 'WORD', description: 'YYYY-MM-DD.' }, { name: 'time', type: 'WORD', description: 'HH:MM:SS.' }],
      defaultValue: ['0000-00-00', '00:00:00'], availableWhen: every('once'),
    },
  ],
  children: [{
    path: ['fields'],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'sysgrp',
    renderOrder: 590.1,
    help: 'Customized trigger field settings.',
    availableWhen: onEvent('event-log'),
    attributes: [entryId(), { ...word('name', 'Name.'), quoted: true }, text('value', 'Value.')],
  }],
  onCommit(object, context) {
    if (onEvent('event-log')(object) && object.effective('logid').length === 0) {
      return 'logid should be set for event-log trigger.\nobject set operator error, -651 discard the setting';
    }
    context.device.automation().setTrigger({
      name: object.key,
      eventType: eventBased(object) ? first(object, 'event-type') : '',
      logIds: object.effective('logid').map(id => Number(id) % 1_000_000),
      fields: object.childEntries('fields').map(entry => ({ name: first(entry, 'name'), value: first(entry, 'value') })),
      vdoms: given(object.effective('vdom')),
      stitchName: first(object, 'stitch-name') || undefined,
      schedule: scheduled(object) ? {
        frequency: first(object, 'trigger-frequency') as TriggerFrequency,
        hour: numberOf(object, 'trigger-hour'),
        minute: numberOf(object, 'trigger-minute'),
        weekday: first(object, 'trigger-weekday') || 'sunday',
        day: numberOf(object, 'trigger-day') || 1,
        dateTime: object.effective('trigger-datetime').join(' '),
      } : undefined,
    });
  },
  onDelete(key, context) { context.device.automation().removeTrigger(key); },
};

const ACTION_TYPES: ReadonlyArray<{ readonly keyword: string; readonly description: string }> = [
  { keyword: 'email', description: 'Send notification email.' },
  { keyword: 'fortiexplorer-notification', description: 'Send push notification to FortiExplorer.' },
  { keyword: 'alert', description: 'Generate FortiOS dashboard alert.' },
  { keyword: 'disable-ssid', description: 'Disable interface.' },
  { keyword: 'system-actions', description: 'Perform immediate system operations on this FortiGate unit.' },
  { keyword: 'quarantine', description: 'Quarantine host.' },
  { keyword: 'quarantine-forticlient', description: 'Quarantine FortiClient by EMS.' },
  { keyword: 'quarantine-nsx', description: 'Quarantine NSX instance.' },
  { keyword: 'quarantine-fortinac', description: 'Quarantine host by FortiNAC.' },
  { keyword: 'ban-ip', description: 'Ban IP address.' },
  { keyword: 'aws-lambda', description: 'Send log data to integrated AWS service.' },
  { keyword: 'azure-function', description: 'Send log data to an Azure function.' },
  { keyword: 'google-cloud-function', description: 'Send log data to a Google Cloud function.' },
  { keyword: 'alicloud-function', description: 'Send log data to an AliCloud function.' },
  { keyword: 'webhook', description: 'Send an HTTP request.' },
  { keyword: 'cli-script', description: 'Run CLI script.' },
  { keyword: 'diagnose-script', description: 'Run diagnose script.' },
  { keyword: 'regular-expression', description: 'Match pattern on input text.' },
  { keyword: 'slack-notification', description: 'Send a notification message to a Slack incoming webhook.' },
  { keyword: 'microsoft-teams-notification', description: 'Send a notification message to a Microsoft Teams incoming webhook.' },
];

const mails = whenValue('action-type', 'email');
const scripts = whenValue('action-type', 'cli-script');
const calls = whenValue('action-type', 'webhook');
const MEGABYTE = 1024 * 1024;

function actionOf(object: FortiObjectView): AutomationAction {
  const base = { name: object.key, type: first(object, 'action-type'), minimumIntervalSec: numberOf(object, 'minimum-interval') };
  if (mails(object)) {
    return { ...base, email: {
      to: given(object.effective('email-to')), from: first(object, 'email-from'), subject: first(object, 'email-subject'), message: first(object, 'message'),
    } };
  }
  if (scripts(object)) {
    return { ...base, script: {
      text: first(object, 'script'), accessProfile: first(object, 'accprofile'), outputLimitBytes: numberOf(object, 'output-size') * MEGABYTE,
    } };
  }
  if (calls(object)) {
    const secure = first(object, 'protocol') === 'https';
    return { ...base, webhook: {
      protocol: secure ? 'https' : 'http', method: first(object, 'method'), uri: first(object, 'uri'),
      port: numberOf(object, 'port') || (secure ? 443 : 80), body: first(object, 'http-body'),
      headers: object.childEntries('http-headers').map(header => ({ key: first(header, 'key'), value: first(header, 'value') })),
      verifyHost: first(object, 'verify-host-cert') !== 'disable',
    } };
  }
  return { ...base, systemAction: first(object, 'system-action') || undefined };
}

export const SYSTEM_AUTOMATION_ACTION: FortiTableSpec = {
  path: ['system', 'automation-action'],
  getListColumns: ['action-type'],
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
    choice('action-type', 'Action type.', ACTION_TYPES, 'alert'),
    {
      ...choice('system-action', 'System action type.', [
        { keyword: 'reboot', description: 'Reboot this FortiGate unit.' },
        { keyword: 'shutdown', description: 'Shutdown this FortiGate unit.' },
        { keyword: 'backup-config', description: 'Backup current configuration to the disk revisions.' },
      ], ''),
      availableWhen: whenValue('action-type', 'system-actions'),
    },
    { ...text('email-to', 'Email addresses.'), multiValue: true, rejects: rejections.invalidEmail('name'), availableWhen: mails },
    { ...text('email-from', 'Email sender name.'), availableWhen: mails },
    { ...text('email-subject', 'Email subject.'), availableWhen: mails },
    count('minimum-interval', 'Limit execution to no more than once in this interval (in seconds).', 0, 2592000, 0),
    { ...text('message', 'Message content.'), defaultValue: ['%%log%%'], availableWhen: mails },
    { ...choice('protocol', 'Request protocol.', [{ keyword: 'http', description: 'HTTP.' }, { keyword: 'https', description: 'HTTPS.' }], 'http'), availableWhen: calls },
    {
      ...choice('method', 'Request method (POST, PUT, GET, PATCH or DELETE).',
        ['post', 'put', 'get', 'patch', 'delete'].map(keyword => ({ keyword, description: `${keyword.toUpperCase()}.` })), 'post'),
      availableWhen: calls,
    },
    { ...text('uri', 'Request API URI.'), availableWhen: calls },
    { ...text('http-body', 'Request body (if necessary). Should be serialized json string.'), availableWhen: calls },
    { ...count('port', 'Protocol port.', 1, 65535, 0), availableWhen: calls },
    { ...enable('verify-host-cert', 'Enable/disable verification of the remote host certificate.', true), availableWhen: calls },
    { ...text('script', 'CLI script.'), availableWhen: scripts },
    { ...count('output-size', 'Number of megabytes to limit script output to (1 - 1024, default = 10).', 1, 1024, 10), availableWhen: scripts },
    { ...count('timeout', 'Maximum running time for this script in seconds (0 = no timeout).', 0, 300, 0), availableWhen: scripts },
    { ...reference('accprofile', 'Access profile for CLI script action to access FortiGate features.', ['system accprofile']), availableWhen: scripts },
  ],
  children: [{
    path: ['http-headers'],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'sysgrp',
    renderOrder: 591.1,
    help: 'Request headers.',
    availableWhen: calls,
    attributes: [entryId(), text('key', 'Request header key.'), text('value', 'Request header value.')],
  }],
  onCommit(object, context) { context.device.automation().setAction(actionOf(object)); },
  onDelete(key, context) { context.device.automation().removeAction(key); },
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
    choice('status', 'Enable/disable this stitch.', [
      { keyword: 'enable', description: 'Enable this stitch.' },
      { keyword: 'disable', description: 'Disable this stitch.' },
    ], 'enable'),
    { ...reference('trigger', 'Trigger name.', ['system automation-trigger']), datasourceReference: true },
  ],
  children: [{
    path: ['actions'],
    kind: 'table',
    keyType: 'integer',
    ordered: true,
    scope: 'vdom',
    accessGroup: 'sysgrp',
    renderOrder: 592.1,
    help: 'Configure stitch actions.',
    attributes: [
      entryId(),
      { ...reference('action', 'Action name.', ['system automation-action']), datasourceReference: true },
      count('delay', 'Delay before execution (in seconds).', 0, 3600, 0),
      enable('required', 'Required in action chain.'),
    ],
  }],
  onCommit(object, context) {
    if (first(object, 'trigger') === '') return "Attribute 'trigger' MUST be set.";
    context.device.automation().setStitch({
      name: object.key,
      trigger: first(object, 'trigger'),
      enabled: first(object, 'status') !== 'disable',
      steps: object.childEntries('actions').map(entry => ({
        action: first(entry, 'action'), delaySec: numberOf(entry, 'delay'), required: first(entry, 'required') === 'enable',
      })),
    });
  },
  onDelete(key, context) { context.device.automation().removeStitch(key); },
};

export const AUTOMATION_SPECS: readonly FortiTableSpec[] = Object.freeze([
  SYSTEM_AUTOMATION_TRIGGER, SYSTEM_AUTOMATION_ACTION, SYSTEM_AUTOMATION_STITCH,
]);
