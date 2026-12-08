import { parsePortFilter } from '../../../inspection/PacketSniffers';
import { literalAddress } from '../../../model/AddressObject';
import {
  choice, enable, reference, text,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';

const NO_ENGINE = 'the sniffer inspects the IPv4 traffic it receives with the application, IPS, antivirus, web filter and file filter profiles; '
  + 'IPv6, non-IP frames, VLAN filters, DSRI, threat feeds, DoS anomalies, email filter and DLP are not decided by anything here.';

const named = (attribute: string) => (object: FortiObjectView): boolean => object.effective(attribute)[0] === 'enable';

function profileStatus(status: string, help: string, profile: string, target: string, profileHelp: string): FortiAttributeSpec[] {
  return [
    enable(status, help),
    { ...reference(profile, profileHelp, [target]), availableWhen: named(status) },
  ];
}

const hostRejection = (value: string) => {
  const bad = value.split(/[,\s]+/).filter(entry => entry !== '').find(entry => literalAddress(entry) === undefined);
  return bad === undefined ? null : { lines: [`invalid host ${bad}`], code: -651 };
};

const portRejection = (value: string) => {
  const bad = value.split(/[,\s]+/).filter(entry => entry !== '').find(entry => parsePortFilter(entry) === undefined);
  return bad === undefined ? null : { lines: [`invalid port ${bad}`], code: -651 };
};

export const FIREWALL_SNIFFER: FortiTableSpec = {
  path: ['firewall', 'sniffer'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 33.5,
  help: 'Configure sniffer.',
  attributes: [
    { name: 'id', help: 'Sniffer ID (0 - 9999).', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 9999] }] },
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }] },
    enable('status', 'Enable/disable the active status of the sniffer.', true),
    {
      ...choice('logtraffic', 'Either log all sessions, only sessions that have a security profile applied, or disable all logging for this policy.', [
        { keyword: 'all', description: 'Log all sessions accepted or denied by this policy.' },
        { keyword: 'utm', description: 'Log traffic that has a security profile applied to it.' },
        { keyword: 'disable', description: 'Disable all logging for this policy.' },
      ], 'utm'),
      unimplementedValues: { all: 'session logging of sniffed traffic needs a session table the sniffer does not keep; only security events are logged.' },
    },
    { ...enable('ipv6', 'Enable/disable sniffing IPv6 packets.'), unimplemented: NO_ENGINE },
    { ...enable('non-ip', 'Enable/disable sniffing non-IP packets.'), unimplemented: NO_ENGINE },
    { ...reference('interface', 'Interface name that traffic sniffing will take place on.', ['system interface']), datasourceReference: true, quoted: true },
    { ...text('host', 'Hosts to filter for in sniffer traffic (Format examples: 1.1.1.1, 2.2.2.0/24, 3.3.3.3/255.255.255.0, 4.4.4.0-4.4.4.240).'), quoted: true, rejects: hostRejection },
    { ...text('port', 'Ports to sniff (Format examples: 10, :20, 30:40, 50-, 100-200).'), quoted: true, rejects: portRejection },
    { ...text('protocol', 'Integer value for the protocol type as defined by IANA (0 - 255).'), quoted: true },
    { ...text('vlan', 'List of VLANs to sniff.'), quoted: true, unimplemented: NO_ENGINE },
    ...profileStatus('application-list-status', 'Enable/disable application control profile.', 'application-list', 'application list', 'Name of an existing application list.'),
    ...profileStatus('ips-sensor-status', 'Enable/disable IPS sensor.', 'ips-sensor', 'ips sensor', 'Name of an existing IPS sensor.'),
    { ...enable('dsri', 'Enable/disable DSRI.'), unimplemented: NO_ENGINE },
    ...profileStatus('av-profile-status', 'Enable/disable antivirus profile.', 'av-profile', 'antivirus profile', 'Name of an existing antivirus profile.'),
    ...profileStatus('webfilter-profile-status', 'Enable/disable web filter profile.', 'webfilter-profile', 'webfilter profile', 'Name of an existing web filter profile.'),
    { ...enable('emailfilter-profile-status', 'Enable/disable emailfilter.'), unimplemented: NO_ENGINE },
    { ...enable('dlp-profile-status', 'Enable/disable DLP profile.'), unimplemented: NO_ENGINE },
    { ...enable('ip-threatfeed-status', 'Enable/disable IP threat feed.'), unimplemented: NO_ENGINE },
    ...profileStatus('file-filter-profile-status', 'Enable/disable file filter.', 'file-filter-profile', 'file-filter profile', 'Name of an existing file filter profile.'),
    { ...enable('ips-dos-status', 'Enable/disable IPS DoS anomaly detection.'), unimplemented: NO_ENGINE },
  ],
  onCommit(object, context) {
    for (const [status, profile] of [
      ['application-list-status', 'application-list'], ['ips-sensor-status', 'ips-sensor'], ['av-profile-status', 'av-profile'],
      ['webfilter-profile-status', 'webfilter-profile'], ['file-filter-profile-status', 'file-filter-profile'],
    ] as const) {
      if (object.effective(status)[0] === 'enable' && (object.effective(profile)[0] ?? '') === '') return `Attribute '${profile}' MUST be set.`;
    }
    const protocol = object.effective('protocol')[0] ?? '';
    const split = (attribute: string): string[] => (object.effective(attribute)[0] ?? '').split(/[,\\s]+/).filter(entry => entry !== '');
    context.device.applySniffer({
      id: Number(object.key),
      enabled: object.effective('status')[0] !== 'disable',
      logTraffic: (object.effective('logtraffic')[0] ?? 'utm') as 'all' | 'utm' | 'disable',
      iface: object.effective('interface')[0] ?? '',
      hosts: split('host'),
      ports: split('port'),
      protocol: protocol === '' ? undefined : Number(protocol),
      applicationList: object.effective('application-list')[0] || undefined,
      ipsSensor: object.effective('ips-sensor')[0] || undefined,
      antivirusProfile: object.effective('av-profile')[0] || undefined,
      webFilterProfile: object.effective('webfilter-profile')[0] || undefined,
      fileFilterProfile: object.effective('file-filter-profile')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeSniffer(Number(key));
  },
};

