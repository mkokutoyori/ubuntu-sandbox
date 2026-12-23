import { choice, count, enable, reference, text, word, type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec } from './types';

const isEnabled = (attribute: string) => (object: FortiObjectView): boolean => object.effective(attribute)[0] === 'enable';
const shown = (name: string, help: string, byDefault = ''): FortiAttributeSpec => ({ ...text(name, help, byDefault), quoted: true });
const integerKey = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false, readOnly: true, parts: [{ name, type: 'INT', description: help, range: [0, 4294967295] }],
});

const EXTENDER = { scope: 'global', accessGroup: 'sysgrp' } as const;
const WIFI = { scope: 'vdom', accessGroup: 'wifi' } as const;

const AUTO_SWITCH: FortiTableSpec = {
  path: ['auto-switch'], kind: 'object', ...EXTENDER, renderOrder: 490.0215,
  help: 'FortiExtender auto switch configuration.',
  attributes: [
    enable('disconnect', 'Auto switch by disconnect.'),
    { ...count('disconnect-threshold', 'Automatically switch based on disconnect threshold.', 1, 100, 3), availableWhen: isEnabled('disconnect') },
    { ...count('disconnect-period', 'Automatically switch based on disconnect period.', 600, 18000, 600), availableWhen: isEnabled('disconnect') },
    enable('signal', 'Automatically switch based on signal strength.'),
    enable('dataplan', 'Automatically switch based on data usage.'),
    {
      name: 'switch-back', help: 'Auto switch with switch back multi-options.', quoted: false, multiValue: true, unsetWhenEmpty: true, defaultValue: [''],
      parts: [{
        name: 'switch-back', type: 'ENUM', description: 'Auto switch with switch back multi-options.',
        values: [{ keyword: 'time', description: 'Switch back based on specific time in UTC (HH:MM).' }, { keyword: 'timer', description: 'Switch back based on an interval.' }],
      }],
    },
    shown('switch-back-time', 'Automatically switch over to preferred SIM/carrier at a specified time in UTC (HH:MM).', '00:01'),
    count('switch-back-timer', 'Automatically switch over to preferred SIM/carrier after the given time (3600 - 2147483647 sec).', 3600, 2147483647, 86400),
  ],
};

const MODEM: FortiTableSpec = {
  path: ['modem1'], kind: 'object', ...EXTENDER, renderOrder: 490.0214, showWhenEmpty: true,
  help: 'Configuration options for modem 1.',
  attributes: [
    enable('redundant-mode', 'FortiExtender mode.'),
    { ...reference('redundant-intf', 'Redundant interface.', ['system interface'], ''), datasourceReference: true, availableWhen: isEnabled('redundant-mode') },
    { ...count('conn-status', 'Connection status.', 0, 4294967295, 0), hidden: true },
    choice('default-sim', 'Default SIM selection.', [
      { keyword: 'sim1', description: 'Use SIM #1 by default.' }, { keyword: 'sim2', description: 'Use SIM #2 by default.' },
      { keyword: 'carrier', description: 'Assign default SIM based on carrier.' }, { keyword: 'cost', description: 'Assign default SIM based on cost.' },
    ], 'sim1'),
    enable('gps', 'FortiExtender GPS enable/disable.', true),
    enable('sim1-pin', 'SIM #1 PIN status.'),
    enable('sim2-pin', 'SIM #2 PIN status.'),
    { ...shown('sim1-pin-code', 'SIM #1 PIN password.'), secret: true, availableWhen: isEnabled('sim1-pin') },
    { ...shown('sim2-pin-code', 'SIM #2 PIN password.'), secret: true, availableWhen: isEnabled('sim2-pin') },
  ],
  children: [AUTO_SWITCH],
  onCommit(object) {
    return isEnabled('redundant-mode')(object) && (object.effective('redundant-intf')[0] ?? '') === ''
      ? "node_check_object fail! for redundant-intf\nAttribute 'redundant-intf' MUST be set.\n@end -1" : undefined;
  },
};

const SMS_ALERT: FortiTableSpec = {
  path: ['alert'], kind: 'object', ...EXTENDER, renderOrder: 490.0213, availableWhen: isEnabled('status'),
  help: 'SMS alert list.',
  attributes: [
    shown('system-reboot', 'Display string when system rebooted.', 'system will reboot'),
    shown('data-exhausted', 'Display string when data exhausted.', 'data plan is exhausted'),
    shown('session-disconnect', 'Display string when session disconnected.', 'LTE data session is disconnected'),
    shown('low-signal-strength', 'Display string when signal strength is low.', 'LTE signal strength is too low'),
    shown('os-image-fallback', 'Display string when falling back to a previous OS image.', 'system start to fallback OS image'),
    shown('mode-switch', 'Display string when mode is switched.', 'system networking mode switched'),
    shown('fgt-backup-mode-switch', 'Display string when FortiGate backup mode switched.', 'FortiGate backup work mode switched'),
  ],
};

const SMS_RECEIVER: FortiTableSpec = {
  path: ['receiver'], kind: 'table', keyType: 'name', ordered: false, ...EXTENDER, renderOrder: 490.0213, availableWhen: isEnabled('status'),
  help: 'SMS notification receiver list.',
  attributes: [
    { ...word('name', 'FortiExtender SMS notification receiver name.'), readOnly: true },
    enable('status', 'SMS notification receiver status.'),
    { ...shown('phone-number', 'Receiver phone number. Format: [+][country code][area code][local phone number]. For example, +16501234567.'), availableWhen: isEnabled('status') },
  ],
};

const EXTENDER_CELLULAR: FortiTableSpec = {
  path: ['cellular'], kind: 'object', ...EXTENDER, renderOrder: 490.0211, showWhenEmpty: true,
  help: 'FortiExtender cellular configuration.',
  attributes: [
    { ...text('dataplan', 'Dataplan names.'), quoted: true, multiValue: true, defaultValue: [] },
  ],
  children: [
    {
      path: ['controller-report'], kind: 'object', ...EXTENDER, renderOrder: 490.0212,
      help: 'FortiExtender controller report configuration.',
      attributes: [
        enable('status', 'FortiExtender controller report status.'),
        { ...count('interval', 'Controller report interval.', 0, 4294967295, 300), availableWhen: isEnabled('status') },
        { ...count('signal-threshold', 'Controller report signal threshold.', 10, 50, 10), availableWhen: isEnabled('status') },
      ],
    },
    {
      path: ['sms-notification'], kind: 'object', ...EXTENDER, renderOrder: 490.0213, showWhenEmpty: true,
      help: 'FortiExtender cellular SMS notification configuration.',
      attributes: [enable('status', 'FortiExtender SMS notification status.')],
      children: [SMS_ALERT, SMS_RECEIVER],
    },
    MODEM,
  ],
};

const statusRow = (entry: FortiObjectView): string => `name:     ${entry.key}       status: ${entry.effective('status')[0]}`;
const TLV_STATUS = enable('status', 'Enable or disable this TLV.');
const emptyEntries = (names: readonly string[]): Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> => Object.fromEntries(names.map(name => [name, {}]));
const MED_POLICIES = ['voice', 'voice-signaling', 'guest-voice', 'guest-voice-signaling', 'softphone-voice', 'video-conferencing', 'streaming-video', 'video-signaling'];
const MED_LOCATIONS = ['coordinates', 'address-civic', 'elin-number'];

const LLDP_PROFILE_TABLES: readonly FortiTableSpec[] = [
  {
    path: ['med-network-policy'], kind: 'table', keyType: 'name', ordered: false, ...WIFI, renderOrder: 490.0531, getRowLine: statusRow,
    help: 'Configuration method to edit Media Endpoint Discovery (MED) network policy type-length-value (TLV) categories.',
    fixedKeys: MED_POLICIES, createdEntries: emptyEntries(MED_POLICIES),
    attributes: [
      { ...word('name', 'Policy type name.'), readOnly: true },
      TLV_STATUS,
      { ...reference('vlan-intf', 'VLAN interface to advertise; if configured on port.', ['system interface'], ''), datasourceReference: true, availableWhen: isEnabled('status') },
      { ...enable('assign-vlan', 'Enable/disable VLAN assignment when this profile is applied on managed FortiSwitch port.'), availableWhen: isEnabled('status') },
      { ...count('priority', 'Advertised Layer 2 priority (0 - 7; from lowest to highest priority).', 0, 7, 0), availableWhen: isEnabled('status') },
      { ...count('dscp', 'Advertised Differentiated Services Code Point (DSCP) value, a packet header value indicating the level of service requested for traffic, such as high priority or best effort delivery.', 0, 63, 0), availableWhen: isEnabled('status') },
    ],
  },
  {
    path: ['med-location-service'], kind: 'table', keyType: 'name', ordered: false, ...WIFI, renderOrder: 490.0532, getRowLine: statusRow,
    help: 'Configuration method to edit Media Endpoint Discovery (MED) location service type-length-value (TLV) categories.',
    fixedKeys: MED_LOCATIONS, createdEntries: emptyEntries(MED_LOCATIONS),
    attributes: [
      { ...word('name', 'Location service type name.'), readOnly: true },
      TLV_STATUS,
      { ...shown('sys-location-id', 'Location service ID.'), availableWhen: isEnabled('status') },
    ],
  },
  {
    path: ['custom-tlvs'], kind: 'table', keyType: 'name', ordered: false, ...WIFI, renderOrder: 490.0533,
    help: 'Configuration method to edit custom TLV entries.',
    attributes: [
      { ...word('name', 'TLV name (not sent).'), readOnly: true },
      { ...text('oui', 'Organizationally unique identifier (OUI), a 3-byte hexadecimal number, for this TLV.', '000000'), quoted: false },
      count('subtype', 'Organizationally defined subtype (0 - 255).', 0, 255, 0),
      { ...text('information-string', 'Organizationally defined information string (0 - 507 hexadecimal bytes).'), quoted: false },
    ],
  },
];

const CUSTOM_COMMAND: FortiTableSpec = {
  path: ['custom-command'], getAfter: 'update-user-device', kind: 'table', keyType: 'name', ordered: false, ...WIFI, renderOrder: 480.091,
  help: 'List of custom commands to be pushed to all FortiSwitches in the VDOM.',
  attributes: [
    { ...word('command-entry', 'List of FortiSwitch commands.'), readOnly: true },
    { ...reference('command-name', 'Name of custom command to push to all FortiSwitches in VDOM.', ['switch-controller custom-command'], ''), datasourceReference: true },
  ],
};

const SNIFFER_TARGET_PORT: FortiTableSpec = {
  path: ['target-port'], kind: 'table', keyType: 'name', ordered: false, ...WIFI, renderOrder: 480.283,
  help: 'Sniffer ports to filter.',
  attributes: [
    { ...reference('switch-id', 'Managed-switch ID.', ['switch-controller managed-switch']), datasourceReference: true, readOnly: true },
    shown('description', 'Description for the sniffer port entry.'),
    { ...text('in-ports', 'Configure source ingress port interfaces.'), quoted: true, multiValue: true, defaultValue: [] },
    { ...text('out-ports', 'Configure source egress port interfaces.'), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

const OFFENDING_SSID: FortiTableSpec = {
  path: ['offending-ssid'], getAfter: 'fake-ssid-action', kind: 'table', keyType: 'integer', ordered: false, ...WIFI, renderOrder: 480.431,
  help: 'Configure offending SSID.',
  attributes: [
    integerKey('id', 'ID.'),
    shown('ssid-pattern', 'Define offending SSID pattern (case insensitive). For example, word, word*, *word, wo*rd.'),
    choice('action', 'Actions taken for detected offending SSID.', [
      { keyword: 'log', description: 'Generate logs for detected offending SSID.' },
      { keyword: 'suppress', description: 'Suppress detected offending SSID.' },
    ], 'log'),
  ],
  onCommit(object) {
    return (object.effective('ssid-pattern')[0] ?? '') === '' ? "Attribute 'ssid-pattern' MUST be set." : undefined;
  },
};

const REPORT = { scope: 'vdom', accessGroup: 'loggrp' } as const;

const REPORT_BODY_ITEM: FortiTableSpec = {
  path: ['body-item'], kind: 'table', keyType: 'integer', ordered: true, ...REPORT, renderOrder: 471.016,
  help: 'Configure report body item.',
  attributes: [
    integerKey('id', 'Report item ID.'),
    shown('description', 'Description.'),
    choice('type', 'Report item type.', [
      { keyword: 'text', description: 'Text.' }, { keyword: 'image', description: 'Image.' },
      { keyword: 'chart', description: 'Chart.' }, { keyword: 'misc', description: 'Miscellaneous.' },
    ], 'text'),
    shown('style', 'Report item style.'),
    count('top-n', 'Value of top.', 0, 4294967295, 0),
    choice('text-component', 'Report item text component.', [
      { keyword: 'text', description: 'Normal text.' }, { keyword: 'heading1', description: 'Heading 1.' },
      { keyword: 'heading2', description: 'Heading 2.' }, { keyword: 'heading3', description: 'Heading 3.' },
    ], 'text'),
    shown('content', 'Report item text content.'),
    shown('img-src', 'Report item image file name.'),
    shown('chart', 'Report item chart name.'),
    choice('misc-component', 'Report item miscellaneous component.', [
      { keyword: 'hline', description: 'Horizontal line.' }, { keyword: 'page-break', description: 'Page break.' },
      { keyword: 'column-break', description: 'Column break.' }, { keyword: 'section-start', description: 'Section start.' },
    ], 'hline'),
    shown('title', 'Report section title.'),
  ],
};

export const CAPTURED_CHILDREN: Readonly<Record<string, readonly FortiTableSpec[]>> = {
  'extension-controller extender-profile': [EXTENDER_CELLULAR],
  'switch-controller lldp-profile': LLDP_PROFILE_TABLES,
  'switch-controller global': [CUSTOM_COMMAND],
  'switch-controller traffic-sniffer': [SNIFFER_TARGET_PORT],
  'wireless-controller setting': [OFFENDING_SSID],
  'report layout': [REPORT_BODY_ITEM],
};
