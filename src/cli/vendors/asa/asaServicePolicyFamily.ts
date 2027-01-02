import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaDnsSwitches { readonly guard?: boolean; readonly enforcesProtocol?: boolean; readonly rewritesNat?: boolean }

export interface AsaServicePolicyHost {
  openClassMap(name: string): string;
  removeClassMap(name: string): string;
  match(text: string, present: boolean): string;
  describe(text: string | undefined): string;
  openPolicyMap(name: string): string;
  removePolicyMap(name: string): string;
  openDnsMap(name: string): string;
  removeDnsMap(name: string): string;
  openParameters(): string;
  messageLength(text: string, present: boolean): string;
  tuneDns(changes: AsaDnsSwitches): string;
  openClass(name: string): string;
  removeClass(name: string): string;
  inspect(text: string, present: boolean): string;
  police(text: string | undefined, present: boolean): string;
  flowExport(text: string, present: boolean): string;
  connection(text: string, present: boolean): string;
  servicePolicy(name: string, text: string | undefined, present: boolean): string;
  showServicePolicy(text: string | undefined): string;
  clearServicePolicy(text: string | undefined): string;
  timeout(text: string, present: boolean): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const keywords = (rows: readonly (readonly [string, string])[]): readonly EnumValue[] => rows.map(([keyword, description]) => ({ keyword, description }));

const rest = (name: string, description: string, alternatives: readonly EnumValue[] = [], optional = false): ArgumentSpec => ({
  name, type: 'REST', description, ...(alternatives.length > 0 ? { alternatives, leadingOnly: true } : {}), ...(optional ? { optional: true } : {}),
});

const word = (name: string, description: string): ArgumentSpec => ({ name, type: 'WORD', description });

const MATCHES = keywords([
  ['access-list', 'Match an Access List'], ['any', 'Match any packet'], ['default-inspection-traffic', 'Match default inspection traffic'],
  ['dscp', 'Match IP DSCP (DiffServ CodePoints)'], ['port', 'Match TCP/UDP port(s)'], ['precedence', 'Match IP precedence'], ['rtp', 'Match RTP port numbers'],
]);

const INSPECTIONS = keywords([
  ['dns', 'Inspect DNS traffic'], ['esmtp', 'Inspect ESMTP traffic'], ['ftp', 'Inspect FTP traffic'], ['h323', 'Inspect H.323 traffic'], ['http', 'Inspect HTTP traffic'],
  ['icmp', 'Inspect ICMP traffic'], ['ip-options', 'Inspect IP options'], ['netbios', 'Inspect NetBIOS traffic'], ['rsh', 'Inspect RSH traffic'], ['rtsp', 'Inspect RTSP traffic'],
  ['sip', 'Inspect SIP traffic'], ['skinny', 'Inspect Skinny traffic'], ['sqlnet', 'Inspect SQL*Net traffic'], ['sunrpc', 'Inspect Sun RPC traffic'], ['tftp', 'Inspect TFTP traffic'],
  ['xdmcp', 'Inspect XDMCP traffic'],
]);

const CONNECTION = keywords([
  ['advanced-options', 'Configure advanced connection parameters'], ['conn-max', 'Maximum number of simultaneous connections'],
  ['decrement-ttl', 'Decrement the time to live'],
  ['embryonic-conn-max', 'Maximum number of simultaneous embryonic connections'], ['per-client-embryonic-max', 'Maximum number of embryonic connections per client'],
  ['per-client-max', 'Maximum number of connections per client'], ['random-sequence-number', 'TCP sequence number randomization'],
  ['syn-cookie-mss', 'Maximum segment size of the SYN cookies'], ['timeout', 'Configure connection timeout parameters'],
]);

const WHERE = keywords([['global', 'Apply to all interfaces'], ['interface', 'Apply to a specific interface']]);

const VIEWS = [...WHERE, ...keywords([
  ['flow', 'Show the policies that match a flow'], ['inspect', 'Show the policies that include an inspection'], ['police', 'Show the policies that include a rate limit'], ['set', 'Show the policies that include connection settings'],
])];

const TIMEOUTS = keywords([
  ['conn', 'Idle time after which a connection closes'], ['conn-holddown', 'Time a connection is kept when its route is gone'], ['floating-conn', 'Time after which a connection moves to a better route'],
  ['h225', 'Idle time after which an H.225 signaling connection closes'], ['h323', 'Idle time after which H.245 and H.323 media connections close'], ['half-closed', 'Idle time after which a TCP half-closed connection is freed'],
  ['icmp', 'Idle time for ICMP'], ['icmp-error', 'Idle time before an ICMP connection is removed after an echo reply'], ['igp', 'Interior gateway protocol timers'],
  ['mgcp', 'Idle time after which an MGCP media connection is removed'], ['mgcp-pat', 'Interval after which an MGCP PAT translation is removed'], ['pat-xlate', 'Idle time until a PAT translation slot is freed'],
  ['sctp', 'Idle time until an SCTP connection closes'], ['sip', 'Idle time after which a SIP control connection closes'], ['sip-callinit-timeout', 'Idle time after which a SIP session in Call_Init is deleted'],
  ['sip-disconnect', 'Idle time after which an unanswered SIP disconnection is deleted'], ['sip-invite', 'Idle time after which SIP pinholes close'], ['sip-provisional-media', 'Timeout of SIP provisional media connections'],
  ['sip_media', 'Idle time after which a SIP media connection closes'], ['sunrpc', 'Idle time after which a SUNRPC slot closes'], ['tcp-proxy-reassembly', 'Idle time after which buffered segments are dropped'],
  ['uauth', 'Duration of the authentication cache'], ['udp', 'Idle time until a UDP slot is freed'], ['xlate', 'Idle time until a translation slot is freed'],
]);

export function asaServicePolicyFamily(host: () => AsaServicePolicyHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, modes: readonly string[], run: (args: Args) => string, undo?: (args: Args) => string,
  ): CommandSpec => ({
    id, path, description, modes, minPrivilege: 15,
    run: (_session: unknown, args: Args) => run(args),
    ...(undo ? { undo: (_session: unknown, args: Args) => undo(args) } : {}),
  } as unknown as CommandSpec);
  const text = (args: Args): string => args.text ?? '';
  const named = (args: Args): string => args.name ?? '';
  const dnsSwitch = (keyword: string, field: keyof AsaDnsSwitches, description: string): CommandSpec => spec(
    keyword, [keyword], description, ['config-pmap-p'], () => host().tuneDns({ [field]: true }), () => host().tuneDns({ [field]: false }));

  return [
    spec('class-map', ['class-map', word('name', 'Name of the class map')], 'Configure MPF Class Map', ['config'], (args) => host().openClassMap(named(args)), (args) => host().removeClassMap(named(args))),
    spec('class-map-match', ['match', rest('text', 'Traffic to match', MATCHES)], 'Configure classification criteria', ['config-cmap'], (args) => host().match(text(args), true), (args) => host().match(text(args), false)),
    { ...spec('mpf-description', ['description', rest('text', 'Description of this map')], 'Specify a description', ['config-cmap', 'config-pmap'], (args) => host().describe(text(args)), () => host().describe(undefined)), undoOmitsArguments: true } as CommandSpec,
    spec('policy-map-inspect-dns', ['policy-map', 'type', 'inspect', 'dns', word('name', 'Name of the inspection policy map')], 'Configure a DNS inspection policy map', ['config'],
      (args) => host().openDnsMap(named(args)), (args) => host().removeDnsMap(named(args))),
    spec('policy-map', ['policy-map', word('name', 'Name of the policy map')], 'Configure MPF Parameter Map', ['config'], (args) => host().openPolicyMap(named(args)), (args) => host().removePolicyMap(named(args))),
    spec('policy-map-parameters', ['parameters'], 'Configure the parameters of the inspection', ['config-pmap'], () => host().openParameters()),
    spec('message-length', ['message-length', rest('text', 'Maximum length of a DNS message', keywords([['maximum', 'Set the maximum DNS message length']]))], 'Configure the DNS message length', ['config-pmap-p'],
      (args) => host().messageLength(text(args), true), (args) => host().messageLength(text(args), false)),
    dnsSwitch('dns-guard', 'guard', 'Enforce one DNS response per query'),
    dnsSwitch('protocol-enforcement', 'enforcesProtocol', 'Check the format of DNS messages'),
    dnsSwitch('nat-rewrite', 'rewritesNat', 'Translate the addresses carried by DNS records'),
    spec('policy-map-class', ['class', word('name', 'Name of the class map')], 'Specify the class of traffic', ['config-pmap', 'config-pmap-c'], (args) => host().openClass(named(args)), (args) => host().removeClass(named(args))),
    spec('class-inspect', ['inspect', rest('text', 'Protocol to inspect', INSPECTIONS)], 'Protocol inspection services', ['config-pmap-c'], (args) => host().inspect(text(args), true), (args) => host().inspect(text(args), false)),
    spec('class-police', ['police', rest('text', 'Direction, rate, burst and actions', keywords([['input', 'Police traffic entering the interface'], ['output', 'Police traffic leaving the interface']]), true)], 'Rate limit the traffic of the class', ['config-pmap-c'], (args) => host().police(args.text, true), (args) => host().police(args.text, false)),
    spec('class-flow-export', ['flow-export', rest('text', 'event-type, the event and destination')], 'Configure filters for NetFlow events', ['config-pmap-c'], (args) => host().flowExport(text(args), true), (args) => host().flowExport(text(args), false)),
    spec('class-set-connection', ['set', 'connection', rest('text', 'Connection parameters', CONNECTION)], 'Configure connection parameters', ['config-pmap-c'],
      (args) => host().connection(text(args), true), (args) => host().connection(text(args), false)),
    spec('service-policy', ['service-policy', word('name', 'Name of the policy map'), rest('text', 'Where the policy applies', WHERE)], 'Configure MPF service policy', ['config'],
      (args) => host().servicePolicy(named(args), args.text, true), (args) => host().servicePolicy(named(args), args.text, false)),
    spec('timeout', ['timeout', rest('text', 'Feature and its idle time', TIMEOUTS)], 'Configure maximum idle times', ['config'], (args) => host().timeout(text(args), true), (args) => host().timeout(text(args), false)),
    spec('show-service-policy', ['show', 'service-policy', rest('text', 'Policies to show', VIEWS, true)], 'Display MPF service policy', ASA_ENABLED_MODES, (args) => host().showServicePolicy(args.text)),
    spec('clear-service-policy', ['clear', 'service-policy', rest('text', 'Policies to clear', WHERE, true)], 'Clear the statistics of the service policies', ASA_ENABLED_MODES, (args) => host().clearServicePolicy(args.text)),
  ];
}
