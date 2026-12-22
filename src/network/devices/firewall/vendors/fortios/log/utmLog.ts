import type { UtmVerdict, UtmVerdictKind } from '../../../inspection/ContentInspector';
import type { PacketContext } from '../../../pipeline/PacketContext';
import type { FirewallLogDraft, FirewallLogLevel } from '../../../logging/FirewallLogStore';
import { portsOf } from '../../../diag/PacketCapture';
import type { IPv4Packet } from '../../../../../core/types';
import type { FlowKey } from '../../../session/FlowKey';
import { policyNumberOf } from '../../../model/SecurityRule';
import { serviceLabel } from './trafficLog';
import type { DosTraffic } from '../../../dos/DosGate';

interface UtmShape {
  readonly subtype: string;
  readonly eventtype: string;
  readonly level: FirewallLogLevel;
  readonly logid: string;
  readonly action: string;
  readonly direction?: 'incoming' | 'outgoing';
  readonly msg: string;
  readonly named?: Readonly<Record<string, string>>;
}

const URL_BLOCKED = 'URL was blocked because it is in the URL filter list';
const DOMAIN_BLOCKED = 'Domain blocked because it is in the domain-filter list';
const DOMAIN_ALLOWED = 'Domain allowed because it is in the domain-filter list';
const URL_ALLOWED = 'URL was allowed because it is in the URL filter list';

function shapeOf(kind: Exclude<UtmVerdictKind, 'clean'>, verdict: UtmVerdict): UtmShape {
  const { blocked, detail } = verdict;
  const seen = <T extends string>(whenBlocked: T, otherwise: T): T => (blocked ? whenBlocked : otherwise);
  switch (kind) {
    case 'virus':
      return {
        subtype: 'virus', eventtype: 'infected', level: 'warning', logid: seen('0211008192', '0211008193'),
        action: seen('blocked', 'monitored'), direction: 'incoming', msg: 'File is infected.',
        named: { virus: detail, viruscat: 'Virus', dtype: 'av-engine' },
      };
    case 'url-blocked':
      return {
        subtype: 'webfilter', eventtype: 'urlfilter', level: seen('warning', 'information'), logid: seen('0315012544', '0315012546'),
        action: seen('blocked', 'passthrough'), direction: 'outgoing', msg: seen(URL_BLOCKED, URL_ALLOWED),
      };
    case 'category-blocked':
      return {
        subtype: 'webfilter', eventtype: seen('ftgd_blk', 'ftgd_allow'), level: seen('warning', 'notice'), logid: seen('0316013056', '0317013312'),
        action: seen('blocked', 'passthrough'), direction: 'outgoing',
        msg: seen('URL belongs to a denied category in policy', 'URL belongs to an allowed category in policy'),
      };
    case 'dns-blocked':
      return verdict.category === undefined
        ? {
          subtype: 'dns', eventtype: 'dns-response', level: seen('warning', 'information'), logid: seen('1501054400', '1501054401'),
          action: seen('block', 'pass'), msg: seen(DOMAIN_BLOCKED, DOMAIN_ALLOWED),
        }
        : {
          subtype: 'dns', eventtype: 'dns-response', level: seen('warning', 'notice'), logid: seen('1501054803', '1501054802'),
          action: seen('block', 'pass'), msg: seen('Domain belongs to a denied category in policy', 'Domain is monitored'),
        };
    case 'file-type-blocked':
      return {
        subtype: 'file-filter', eventtype: 'file-filter', level: seen('warning', 'notice'), logid: seen('1900064000', '1900064001'),
        action: seen('blocked', 'log-only'), direction: 'incoming',
        msg: seen('File was blocked by file filter.', 'File was detected by file filter.'),
      };
    case 'application-blocked':
      return {
        subtype: 'app-ctrl', eventtype: 'signature', level: seen('warning', 'information'), logid: seen('1059028705', '1059028704'),
        action: seen('block', 'pass'), direction: 'outgoing', msg: detail,
      };
    case 'ips-blocked':
      return {
        subtype: 'ips', eventtype: 'signature', level: 'alert', logid: '0419016384',
        action: seen('dropped', 'detected'), direction: 'outgoing', msg: detail,
        named: { attack: detail, ...(verdict.severity === undefined ? {} : { severity: verdict.severity }) },
      };
  }
}

export const UTM_CATEGORY_BY_SUBTYPE: Readonly<Record<string, number>> = Object.freeze({
  virus: 2, webfilter: 3, ips: 4, emailfilter: 5, anomaly: 7,
  voip: 8, dlp: 9, 'app-ctrl': 10, waf: 11, dns: 12,
  ssh: 13, ssl: 14, 'file-filter': 15, icap: 16,
});

export function anomalyLog(
  finding: {
    anomaly: string; action: string; observed: number; threshold: number;
  },
  iface: string, traffic: DosTraffic, now: number,
): FirewallLogDraft {
  return {
    at: now,
    type: 'utm',
    subtype: 'anomaly',
    level: finding.action === 'block' ? 'alert' : 'warning',
    id: '0720018432',
    fields: {
      srcip: traffic.sourceIP,
      srcport: traffic.sourcePort ?? 0,
      srcintf: iface,
      dstip: traffic.destIP,
      dstport: traffic.destPort ?? 0,
      proto: traffic.protocol,
      attack: finding.anomaly,
      action: finding.action === 'block' ? 'clear_session' : 'detected',
      count: finding.observed,
      crscore: finding.threshold,
    },
  };
}

interface InspectedConversation {
  readonly flow: Pick<FlowKey, 'sourceIP' | 'sourcePort' | 'destIP' | 'destPort' | 'protocol'>;
  readonly ingress: string;
  readonly egress: string;
  readonly sessionId?: number;
}

function conversationOf(context: PacketContext): InspectedConversation {
  const session = context.session;
  if (session !== undefined) {
    return { flow: session.c2s, ingress: session.ingressInterface, egress: session.egressInterface, sessionId: session.id };
  }
  const packet = context.originalPacket as IPv4Packet;
  const ports = portsOf(packet);
  return {
    flow: {
      sourceIP: packet.sourceIP.toString(), sourcePort: ports.source ?? 0,
      destIP: packet.destinationIP.toString(), destPort: ports.destination ?? 0, protocol: packet.protocol,
    },
    ingress: context.ingressPort, egress: context.egressPort ?? '',
  };
}

function absoluteUrl(verdict: UtmVerdict, service: string): string {
  if (verdict.url === undefined || verdict.url === '') return '';
  return `${service === 'HTTPS' ? 'https' : 'http'}://${verdict.url}${verdict.url === verdict.host ? '/' : ''}`;
}

export function utmLog(
  context: PacketContext, verdict: UtmVerdict, now: number,
): FirewallLogDraft | undefined {
  if (verdict.kind === 'clean' || verdict.logged === false) return undefined;

  const shape = shapeOf(verdict.kind, verdict);
  const { flow, ingress, egress, sessionId } = conversationOf(context);
  const service = serviceLabel(flow.protocol, flow.destPort);
  const known = (fields: Readonly<Record<string, string | undefined>>): Record<string, string> => Object.fromEntries(
    Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== ''));

  return {
    at: now,
    type: 'utm',
    subtype: shape.subtype,
    level: shape.level,
    id: shape.logid,
    fields: {
      eventtype: shape.eventtype,
      policyid: policyNumberOf(context.matchedPolicy?.id),
      ...(sessionId === undefined ? {} : { sessionid: sessionId }),
      srcip: flow.sourceIP,
      srcport: flow.sourcePort,
      srcintf: ingress,
      dstip: flow.destIP,
      dstport: flow.destPort,
      dstintf: egress,
      proto: flow.protocol,
      service,
      ...known({
        hostname: verdict.kind === 'dns-blocked' ? undefined : verdict.host,
        qname: verdict.kind === 'dns-blocked' ? verdict.host : undefined,
      }),
      [verdict.kind === 'application-blocked' ? 'applist' : 'profile']: verdict.profile ?? '',
      action: shape.action,
      ...known({
        url: absoluteUrl(verdict, service), direction: shape.direction,
        filetype: verdict.fileType, app: verdict.application,
        ...shape.named,
        ...(verdict.category === undefined ? {} : { cat: String(verdict.category), catdesc: verdict.categoryLabel }),
      }),
      msg: shape.msg,
    },
  };
}
