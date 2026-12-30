import type { Severity } from '../../inspection/config/LoggingConfig';

export type RuleAction =
  | 'allow'
  | 'deny'
  | 'drop'
  | 'reset-client'
  | 'reset-server'
  | 'reset-both'
  | 'tunnel'
  | 'ipsec';

export type PolicyLogSetting =
  | { readonly mode: 'none' }
  | { readonly mode: 'flow'; readonly severity: Severity; readonly intervalSec: number };

export type TcpSessionWithoutSyn = 'all' | 'data-only' | 'disable';

export interface SecurityRule {
  readonly id: string;
  seq: number;
  name?: string;
  enabled: boolean;

  from: string[];
  to: string[];
  source: string[];
  destination: string[];
  source6: string[];
  destination6: string[];
  sourceNegated: boolean;
  destinationNegated: boolean;
  source6Negated?: boolean;
  destination6Negated?: boolean;
  tos?: { value: number; mask: number; negated: boolean };
  expiresAt?: number;
  sendDenyPacket?: boolean;
  scheduleTimeout?: boolean;
  trafficShaper?: string;
  trafficShaperReverse?: string;
  perIpShaper?: string;
  timeoutSendRst?: boolean;
  matchVipOnly?: boolean;
  internetServiceCustom?: readonly string[];
  diffserv?: { forward?: number; reverse?: number; copy: boolean };
  tcpMssSender?: number;
  tcpMssReceiver?: number;

  service: string[];
  serviceNegated: boolean;
  application: string[];
  urlCategory: string[];
  user: string[];

  schedule?: string;

  action: RuleAction;
  natEnabled?: boolean;
  nat64Enabled?: boolean;
  nat46Enabled?: boolean;
  natPool?: string;
  natPools?: readonly string[];
  natPool6?: readonly string[];
  fixedPort?: boolean;
  matchTranslatedDestination?: boolean;

  logPolicy?: PolicyLogSetting;
  logStart: boolean;
  logEnd: boolean;

  securityProfileGroup?: string;
  sessionTimeoutOverrideSec?: number;
  capturePackets?: boolean;
  haMgmtInterfaceOnly?: boolean;
  tcpSessionWithoutSyn?: TcpSessionWithoutSyn;

  utmEnabled?: boolean;
  inspectionMode?: string;
  authGroups?: readonly string[];
  authUsers?: readonly string[];
  disclaimer?: boolean;
  antivirusProfile?: string;
  webFilterProfile?: string;
  applicationList?: string;
  ipsSensor?: string;
  dnsFilterProfile?: string;
  fileFilterProfile?: string;
  sslSshProfile?: string;
  protocolOptions?: string;

  comment?: string;
  tags: string[];
  readonly implicit: boolean;

  hitCount: number;
  byteCount: number;
  lastHitAt?: number;
  readonly createdAt: number;
  modifiedAt: number;
}

export interface SecurityRuleInit {
  id: string;
  seq: number;
  name?: string;
  enabled?: boolean;
  from?: string[];
  to?: string[];
  source?: string[];
  destination?: string[];
  source6?: string[];
  destination6?: string[];
  sourceNegated?: boolean;
  destinationNegated?: boolean;
  source6Negated?: boolean;
  destination6Negated?: boolean;
  tos?: { value: number; mask: number; negated: boolean };
  expiresAt?: number;
  sendDenyPacket?: boolean;
  scheduleTimeout?: boolean;
  trafficShaper?: string;
  trafficShaperReverse?: string;
  perIpShaper?: string;
  timeoutSendRst?: boolean;
  matchVipOnly?: boolean;
  internetServiceCustom?: readonly string[];
  diffserv?: { forward?: number; reverse?: number; copy: boolean };
  tcpMssSender?: number;
  tcpMssReceiver?: number;
  service?: string[];
  serviceNegated?: boolean;
  application?: string[];
  urlCategory?: string[];
  user?: string[];
  schedule?: string;
  action?: RuleAction;
  natEnabled?: boolean;
  nat64Enabled?: boolean;
  nat46Enabled?: boolean;
  natPool?: string;
  natPools?: readonly string[];
  natPool6?: readonly string[];
  fixedPort?: boolean;
  matchTranslatedDestination?: boolean;
  logPolicy?: PolicyLogSetting;
  logStart?: boolean;
  logEnd?: boolean;
  securityProfileGroup?: string;
  sessionTimeoutOverrideSec?: number;
  capturePackets?: boolean;
  haMgmtInterfaceOnly?: boolean;
  tcpSessionWithoutSyn?: TcpSessionWithoutSyn;
  utmEnabled?: boolean;
  inspectionMode?: string;
  authGroups?: readonly string[];
  authUsers?: readonly string[];
  disclaimer?: boolean;
  antivirusProfile?: string;
  webFilterProfile?: string;
  applicationList?: string;
  ipsSensor?: string;
  dnsFilterProfile?: string;
  fileFilterProfile?: string;
  sslSshProfile?: string;
  protocolOptions?: string;
  comment?: string;
  tags?: string[];
  implicit?: boolean;
  createdAt?: number;
}

export const IMPLICIT_RULE_ID = '__implicit__';

export function policyNumberOf(ruleId: string | undefined): string {
  return ruleId === undefined || ruleId === IMPLICIT_RULE_ID ? '0' : ruleId;
}

export const DENY_ACTIONS: readonly RuleAction[] = Object.freeze([
  'deny', 'drop', 'reset-client', 'reset-server', 'reset-both',
]);

export function isDenyAction(action: RuleAction): boolean {
  return DENY_ACTIONS.includes(action);
}

export function makeRule(init: SecurityRuleInit): SecurityRule {
  const createdAt = init.createdAt ?? 0;
  return {
    id: init.id,
    seq: init.seq,
    name: init.name,
    enabled: init.enabled ?? true,
    from: [...(init.from ?? ['any'])],
    to: [...(init.to ?? ['any'])],
    source: [...(init.source ?? ['any'])],
    destination: [...(init.destination ?? ['any'])],
    source6: [...(init.source6 ?? [])],
    destination6: [...(init.destination6 ?? [])],
    sourceNegated: init.sourceNegated ?? false,
    destinationNegated: init.destinationNegated ?? false,
    source6Negated: init.source6Negated,
    destination6Negated: init.destination6Negated,
    tos: init.tos,
    expiresAt: init.expiresAt,
    sendDenyPacket: init.sendDenyPacket,
    scheduleTimeout: init.scheduleTimeout,
    trafficShaper: init.trafficShaper,
    trafficShaperReverse: init.trafficShaperReverse,
    perIpShaper: init.perIpShaper,
    timeoutSendRst: init.timeoutSendRst,
    matchVipOnly: init.matchVipOnly,
    internetServiceCustom: init.internetServiceCustom,
    diffserv: init.diffserv,
    tcpMssSender: init.tcpMssSender,
    tcpMssReceiver: init.tcpMssReceiver,
    service: [...(init.service ?? ['any'])],
    serviceNegated: init.serviceNegated ?? false,
    application: [...(init.application ?? [])],
    urlCategory: [...(init.urlCategory ?? [])],
    user: [...(init.user ?? [])],
    schedule: init.schedule,
    action: init.action ?? 'deny',
    natEnabled: init.natEnabled,
    nat64Enabled: init.nat64Enabled,
    nat46Enabled: init.nat46Enabled,
    natPool: init.natPool,
    natPools: init.natPools,
    natPool6: init.natPool6,
    fixedPort: init.fixedPort,
    matchTranslatedDestination: init.matchTranslatedDestination,
    logPolicy: init.logPolicy,
    logStart: init.logStart ?? false,
    logEnd: init.logEnd ?? false,
    securityProfileGroup: init.securityProfileGroup,
    sessionTimeoutOverrideSec: init.sessionTimeoutOverrideSec,
    capturePackets: init.capturePackets,
    haMgmtInterfaceOnly: init.haMgmtInterfaceOnly,
    tcpSessionWithoutSyn: init.tcpSessionWithoutSyn,
    utmEnabled: init.utmEnabled,
    inspectionMode: init.inspectionMode,
    authGroups: init.authGroups === undefined ? undefined : Object.freeze([...init.authGroups]),
    authUsers: init.authUsers === undefined ? undefined : Object.freeze([...init.authUsers]),
    disclaimer: init.disclaimer,
    antivirusProfile: init.antivirusProfile,
    webFilterProfile: init.webFilterProfile,
    applicationList: init.applicationList,
    ipsSensor: init.ipsSensor,
    dnsFilterProfile: init.dnsFilterProfile,
    fileFilterProfile: init.fileFilterProfile,
    sslSshProfile: init.sslSshProfile,
    protocolOptions: init.protocolOptions,
    comment: init.comment,
    tags: [...(init.tags ?? [])],
    implicit: init.implicit ?? false,
    hitCount: 0,
    byteCount: 0,
    createdAt,
    modifiedAt: createdAt,
  };
}
