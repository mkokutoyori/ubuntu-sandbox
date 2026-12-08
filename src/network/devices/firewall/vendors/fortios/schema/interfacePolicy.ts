import {
  choice, enable, reference, refList, text,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';

const ADDRESS_TARGETS = ['firewall address', 'firewall addrgrp'];
const SERVICE_TARGETS = ['firewall service custom', 'firewall service group'];
const NO_ENGINE = 'the interface policy inspects the IPv4 traffic received on its interface with the application, IPS, antivirus and web filter profiles; '
  + 'DSRI, CASB, email filter and DLP are not decided by anything here.';

const named = (attribute: string) => (object: FortiObjectView): boolean => object.effective(attribute)[0] === 'enable';

function profileStatus(status: string, help: string, profile: string, target: string, profileHelp: string): FortiAttributeSpec[] {
  return [
    enable(status, help),
    { ...reference(profile, profileHelp, [target]), availableWhen: named(status) },
  ];
}

export const FIREWALL_INTERFACE_POLICY: FortiTableSpec = {
  path: ['firewall', 'interface-policy'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 33.2,
  help: 'Configure IPv4 interface policies.',
  attributes: [
    { name: 'policyid', help: 'Policy ID (0 - 4294967295).', quoted: false, readOnly: true, parts: [{ name: 'policyid', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }] },
    enable('status', 'Enable/disable this policy.', true),
    { ...text('comments', 'Comments.'), quoted: true },
    {
      ...choice('logtraffic', 'Logging type to be used in this policy (Options: all | utm | disable, Default: utm).', [
        { keyword: 'all', description: 'Log all sessions accepted or denied by this policy.' },
        { keyword: 'utm', description: 'Log traffic that has a security profile applied to it.' },
        { keyword: 'disable', description: 'Disable all logging for this policy.' },
      ], 'utm'),
      unimplementedValues: { all: 'session logging of monitored traffic needs a session table the interface policy does not keep; only security events are logged.' },
    },
    { ...reference('interface', 'Monitored interface name from available interfaces.', ['system interface']), datasourceReference: true },
    refList('srcaddr', 'Address object to limit traffic monitoring to network traffic sent from the specified address or range.', ADDRESS_TARGETS),
    refList('dstaddr', 'Address object to limit traffic monitoring to network traffic sent to the specified address or range.', ADDRESS_TARGETS),
    refList('service', 'Service object from available options.', SERVICE_TARGETS),
    ...profileStatus('application-list-status', 'Enable/disable application control.', 'application-list', 'application list', 'Application list name.'),
    ...profileStatus('ips-sensor-status', 'Enable/disable IPS.', 'ips-sensor', 'ips sensor', 'IPS sensor name.'),
    { ...enable('dsri', 'Enable/disable DSRI.'), unimplemented: NO_ENGINE },
    ...profileStatus('av-profile-status', 'Enable/disable antivirus.', 'av-profile', 'antivirus profile', 'Antivirus profile.'),
    ...profileStatus('webfilter-profile-status', 'Enable/disable web filtering.', 'webfilter-profile', 'webfilter profile', 'Web filter profile.'),
    { ...enable('casb-profile-status', 'Enable/disable CASB.'), unimplemented: NO_ENGINE },
    { ...enable('emailfilter-profile-status', 'Enable/disable email filter.'), unimplemented: NO_ENGINE },
    { ...enable('dlp-profile-status', 'Enable/disable DLP.'), unimplemented: NO_ENGINE },
  ],
  onCommit(object, context) {
    for (const required of ['interface', 'srcaddr', 'dstaddr', 'service']) {
      if ((object.effective(required)[0] ?? '') === '') return `Attribute '${required}' MUST be set.`;
    }
    for (const [status, profile] of [
      ['application-list-status', 'application-list'], ['ips-sensor-status', 'ips-sensor'],
      ['av-profile-status', 'av-profile'], ['webfilter-profile-status', 'webfilter-profile'],
    ] as const) {
      if (object.effective(status)[0] === 'enable' && (object.effective(profile)[0] ?? '') === '') return `Attribute '${profile}' MUST be set.`;
    }
    const names = (attribute: string): string[] => [...object.effective(attribute)].filter(entry => entry !== '');
    context.device.applyInterfacePolicy({
      id: Number(object.key),
      enabled: object.effective('status')[0] !== 'disable',
      logTraffic: (object.effective('logtraffic')[0] ?? 'utm') as 'all' | 'utm' | 'disable',
      iface: object.effective('interface')[0] ?? '',
      srcAddr: names('srcaddr'),
      dstAddr: names('dstaddr'),
      service: names('service'),
      applicationList: object.effective('application-list')[0] || undefined,
      ipsSensor: object.effective('ips-sensor')[0] || undefined,
      antivirusProfile: object.effective('av-profile')[0] || undefined,
      webFilterProfile: object.effective('webfilter-profile')[0] || undefined,
    });
    return undefined;
  },
  onDelete(key, context) {
    context.device.removeInterfacePolicy(Number(key));
  },
};
