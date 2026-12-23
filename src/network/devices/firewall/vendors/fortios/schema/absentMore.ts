import { choice, count, enable, refList, text, word, type FortiTableSpec } from './types';

const LOCATION_CIVIC: FortiTableSpec = {
  path: ['address-civic'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.01,
  help: 'Configure location civic address.',
  attributes: [
        { ...text("additional", "Location additional details."), quoted: true },
        { ...text("additional-code", "Location additional code details."), quoted: true },
        { ...text("block", "Location block details."), quoted: true },
        { ...text("branch-road", "Location branch road details."), quoted: true },
        { ...text("building", "Location building details."), quoted: true },
        { ...text("city", "Location city details."), quoted: true },
        { ...text("city-division", "Location city division details."), quoted: true },
        { ...text("country", "The two-letter ISO 3166 country code in capital ASCII letters eg. US, CA, DK, DE."), quoted: true },
        { ...text("country-subdivision", "National subdivisions (state, canton, region, province, or prefecture)."), quoted: true },
        { ...text("county", "County, parish, gun (JP), or district (IN)."), quoted: true },
        { ...text("direction", "Leading street direction."), quoted: true },
        { ...text("floor", "Floor."), quoted: true },
        { ...text("landmark", "Landmark or vanity address."), quoted: true },
        { ...text("language", "Language."), quoted: true },
        { ...text("name", "Name (residence and office occupant)."), quoted: true },
        { ...text("number", "House number."), quoted: true },
        { ...text("number-suffix", "House number suffix."), quoted: true },
        { ...text("place-type", "Place type."), quoted: true },
        { ...text("post-office-box", "Post office box."), quoted: true },
        { ...text("postal-community", "Postal community name."), quoted: true },
        { ...text("primary-road", "Primary road name."), quoted: true },
        { ...text("road-section", "Road section."), quoted: true },
        { ...text("room", "Room number."), quoted: true },
        { ...text("script", "Script used to present the address information."), quoted: true },
        { ...text("seat", "Seat number."), quoted: true },
        { ...text("street", "Street."), quoted: true },
        { ...text("street-name-post-mod", "Street name post modifier."), quoted: true },
        { ...text("street-name-pre-mod", "Street name pre modifier."), quoted: true },
        { ...text("street-suffix", "Street suffix."), quoted: true },
        { ...text("sub-branch-road", "Sub branch road name."), quoted: true },
        { ...text("trailing-str-suffix", "Trailing street suffix."), quoted: true },
        { ...text("unit", "Unit (apartment, suite)."), quoted: true },
        { ...text("zip", "Postal/zip code."), quoted: true },
  ],
  onCommit(object) {
    return (object.effective('country')[0] ?? '') === '' ? "Attribute 'country' MUST be set." : undefined;
  },
};

const LOCATION_COORDINATES: FortiTableSpec = {
  path: ['coordinates'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.02,
  help: 'Configure location GPS coordinates.',
  attributes: [
    { ...text('altitude', 'Plus or minus floating point number. For example, 117.47.'), quoted: true },
    choice('altitude-unit', 'Configure the unit for which the altitude is to (m = meters, f = floors of a building).', [{ keyword: 'm', description: 'Meters.' }, { keyword: 'f', description: 'Floors of a building.' }], 'm'),
    choice('datum', 'WGS84, NAD83, NAD83/MLLW.', [{ keyword: 'WGS84', description: 'WGS84.' }, { keyword: 'NAD83', description: 'NAD83.' }, { keyword: 'NAD83/MLLW', description: 'NAD83/MLLW.' }], 'WGS84'),
    { ...text('latitude', 'Floating point starting with +/- or ending with (N or S). For example, +/-16.67 or 16.67N.'), quoted: true },
    { ...text('longitude', 'Floating point starting with +/- or ending with (N or S). For example, +/-26.789 or 26.789E.'), quoted: true },
  ],
};

const LOCATION_ELIN: FortiTableSpec = {
  path: ['elin-number'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.03,
  help: 'Configure location ELIN number.',
  attributes: [{ ...text('elin-num', 'Configure ELIN callback number.'), quoted: true }],
};

export const SWITCH_CONTROLLER_LOCATION: FortiTableSpec = {
  path: ['switch-controller', 'location'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.1,
  help: 'Configure FortiSwitch location services.',
  attributes: [{ ...word('name', 'Unique location item name.'), readOnly: true }],
  children: [LOCATION_CIVIC, LOCATION_COORDINATES, LOCATION_ELIN],
};

export const SWITCH_CONTROLLER_SWITCH_INTERFACE_TAG: FortiTableSpec = {
  path: ['switch-controller', 'switch-interface-tag'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.2,
  help: 'Configure switch object tags.',
  attributes: [{ ...word('name', 'Tag name.'), readOnly: true }],
};

export const SWITCH_CONTROLLER_VLAN_POLICY: FortiTableSpec = {
  path: ['switch-controller', 'vlan-policy'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.3,
  help: 'Configure VLAN policy to be applied on the managed FortiSwitch ports through dynamic-port-policy.',
  creationDefaults: { fortilink: ['fortilink'] },
  attributes: [
    { ...word('name', 'VLAN policy name.'), readOnly: true },
    { ...text('description', 'Description for the VLAN policy.'), quoted: true },
    { ...text('fortilink', 'FortiLink interface for which this VLAN policy belongs to.'), quoted: true, defaultValue: ['fortilink'] },
    { ...text('vlan', 'Native VLAN to be applied when using this VLAN policy.'), quoted: true },
    { ...refList('allowed-vlans', 'Allowed VLANs to be applied when using this VLAN policy.', ['system interface']), datasourceReference: true, availableWhen: (object) => object.effective('allowed-vlans-all')[0] !== 'enable' },
    { ...refList('untagged-vlans', 'Untagged VLANs to be applied when using this VLAN policy.', ['system interface']), datasourceReference: true },
    enable('allowed-vlans-all', 'Enable/disable all defined VLANs when using this VLAN policy.'),
    choice('discard-mode', 'Discard mode to be applied when using this VLAN policy.', [{ keyword: 'none', description: 'Discard disabled.' }, { keyword: 'all-untagged', description: 'Discard all untagged frames.' }, { keyword: 'all-tagged', description: 'Discard all tagged frames.' }], 'none'),
  ],
  onCommit(object) {
    return (object.effective('fortilink')[0] ?? '') === '' ? "Attribute 'fortilink' MUST be set." : undefined;
  },
};

export const WIRELESS_CONTROLLER_WTP_GROUP: FortiTableSpec = {
  path: ['wireless-controller', 'wtp-group'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.4,
  help: 'Configure WTP groups.',
  maxEntries: () => 1,
  maxEntriesAsReturnCode: true,
  attributes: [
    { ...word('name', 'WTP group name.'), readOnly: true },
    { ...text('platform-type', 'FortiAP models to define the WTP group platform type.'), quoted: true },
    count('ble-major-id', 'Override BLE Major ID.', 0, 65535, 0),
    { ...text('wtps', 'WTP list.'), quoted: true, multiValue: true, defaultValue: [] },
  ],
};

export const WIRELESS_CONTROLLER_WTP: FortiTableSpec = {
  path: ['wireless-controller', 'wtp'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.35,
  help: 'Configure Wireless Termination Points (WTPs), that is, FortiAPs or APs to be managed by FortiGate.',
  keyRefusedAfterAdd: (key: string) => /^[A-Z0-9]{16}$/.test(key) ? null : { lines: [`Invalid wtp-id: ${key}`], code: -651 },
  attributes: [{ ...word('wtp-id', 'WTP ID.'), readOnly: true }],
};

export const SWITCH_CONTROLLER_REMOTE_LOG: FortiTableSpec = {
  path: ['switch-controller', 'remote-log'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'wifi',
  renderOrder: 495.5,
  help: 'Configure logging by FortiSwitch device to a remote syslog server.',
  attributes: [
    { ...word('name', 'Name of remote log.'), readOnly: true },
    enable('status', 'Enable/disable logging by FortiSwitch device to a remote syslog server.'),
  ],
  maxEntries: () => 2,
  maxEntriesAsReturnCode: true,
  predefined: ['syslogd', 'syslogd2'],
  getListExtras: object => [`status: ${object.effective('status')[0]}`],
};

function signatureRule(name: string, keyHelp: string, help: string, order: number): FortiTableSpec {
  return {
    path: ['rule', name],
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: order,
    keyOnConfigLine: true,
    help,
    attributes: [{ ...word('name', keyHelp), readOnly: true }],
  };
}

export const RULE_FMWP = signatureRule('fmwp', 'Rule name.', 'Show FMWP signatures.', 495.71);
export const RULE_OTDT = signatureRule('otdt', 'Application name.', 'Show OT detection signatures.', 495.72);
export const RULE_OTVP = signatureRule('otvp', 'Rule name.', 'Show OT patch signatures.', 495.73);

export const ABSENT_MORE_SPECS: readonly FortiTableSpec[] = [
  SWITCH_CONTROLLER_LOCATION, SWITCH_CONTROLLER_SWITCH_INTERFACE_TAG, SWITCH_CONTROLLER_VLAN_POLICY, WIRELESS_CONTROLLER_WTP_GROUP, SWITCH_CONTROLLER_REMOTE_LOG, WIRELESS_CONTROLLER_WTP,
  RULE_FMWP, RULE_OTDT, RULE_OTVP,
];
