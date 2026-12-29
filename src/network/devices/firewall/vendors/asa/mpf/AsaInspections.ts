import type { PortRange } from '../../../model/ServiceObject';
import type { TreatedFlow } from '../../../session/FlowTreatment';

const ICMP = 1;
const TCP = 6;
const UDP = 17;

interface DefaultPlace { readonly protocol: number; readonly destination?: PortRange; readonly source?: PortRange }

export interface AsaInspection {
  readonly name: string;
  readonly places: readonly DefaultPlace[];
  readonly enabledByDefault: boolean;
  readonly defaultMap?: string;
}

const to = (protocol: number, from: number, last = from): DefaultPlace => ({ protocol, destination: { from, to: last } });
const standard = (name: string, places: readonly DefaultPlace[], defaultMap?: string): AsaInspection => ({ name, places, enabledByDefault: true, defaultMap });
const optional = (name: string, ...places: readonly DefaultPlace[]): AsaInspection => ({ name, places, enabledByDefault: false });

export const ASA_INSPECTIONS: readonly AsaInspection[] = Object.freeze([
  standard('dns', [to(UDP, 53)]),
  standard('ftp', [to(TCP, 21)]),
  standard('h323 h225', [to(TCP, 1720)], '_default_h323_map'),
  standard('h323 ras', [to(UDP, 1718, 1719)], '_default_h323_map'),
  standard('ip-options', [], '_default_ip_options_map'),
  standard('netbios', [{ protocol: UDP, source: { from: 137, to: 138 } }]),
  standard('rsh', [to(TCP, 514)]),
  standard('rtsp', [to(TCP, 554)]),
  standard('skinny', [to(TCP, 2000)]),
  standard('esmtp', [to(TCP, 25)], '_default_esmtp_map'),
  standard('sqlnet', [to(TCP, 1521)]),
  standard('sunrpc', [to(UDP, 111)]),
  standard('tftp', [to(UDP, 69)]),
  standard('sip', [to(TCP, 5060), to(UDP, 5060)]),
  standard('xdmcp', [to(UDP, 177)]),
  optional('http', to(TCP, 80)),
  optional('icmp error', { protocol: ICMP }),
  optional('icmp', { protocol: ICMP }),
]);

export function inspectionNamed(text: string): AsaInspection | undefined { return ASA_INSPECTIONS.find((each) => each.name === text); }

const within = (range: PortRange | undefined, port: number): boolean => range === undefined || (port >= range.from && port <= range.to);

export function defaultTrafficOf(inspection: AsaInspection, flow: TreatedFlow): boolean {
  return inspection.places.some((place) => place.protocol === flow.protocol && within(place.destination, flow.destPort) && within(place.source, flow.sourcePort));
}

export function inspectedProtocol(inspection: AsaInspection, protocol: number): boolean {
  return inspection.places.some((place) => place.protocol === protocol);
}
