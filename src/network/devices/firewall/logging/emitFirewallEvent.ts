import type { LoggingConfig, Severity } from '../../inspection/config/LoggingConfig';
import type { SyslogAgent } from '../../../syslog/SyslogAgent';
import { syslogSeverityOf } from '../../../syslog/loggingProjection';
import type { PacketContext } from '../pipeline/PacketContext';
import type { FirewallSession } from '../session/SessionTable';
import type { SecurityRule } from '../model/SecurityRule';
import { FlowHitWindow } from './FlowHitWindow';
import {
  firewallLogText,
  type FirewallLogEvent, type FirewallLogFacts, type FirewallSyslogCatalog,
} from './SyslogCatalog';

export interface FirewallEventSink {
  readonly catalog: FirewallSyslogCatalog | undefined;
  readonly osName: string;
  readonly logging: LoggingConfig;
  readonly syslog: SyslogAgent;
  readonly relayToSyslog?: boolean;
}

export function emitFirewallEvent(
  sink: FirewallEventSink, event: FirewallLogEvent, facts: FirewallLogFacts,
): void {
  const message = sink.catalog?.[event];
  if (!message) return;

  emitNumberedMessage(sink, message.id, facts.severity ?? message.severity, firewallLogText(event, facts));
}

export function emitNumberedMessage(sink: FirewallEventSink, id: string, severity: Severity, text: string): void {
  sink.logging.append(severity, sink.osName, text, false, id);
  if (sink.relayToSyslog === false) return;
  sink.syslog.sendImmediate(
    syslogSeverityOf(severity), sink.osName,
    `%${sink.osName.toUpperCase()}-${id}: ${text}`);
}

const flowHits = new FlowHitWindow();

export interface PipelineTrafficLogger {
  onDenied(context: PacketContext): void;
  onSessionOpened(session: FirewallSession, rule?: SecurityRule): void;
}

export function logPipelineOutcome(
  emit: (event: FirewallLogEvent, facts: FirewallLogFacts) => void,
  context: PacketContext,
  facts: FirewallLogFacts,
  accepted: boolean,
  traffic?: PipelineTrafficLogger,
  now = 0,
): void {
  const wanted = context.matchedPolicy?.logPolicy;
  if (wanted?.mode === 'flow' && (context.isFirstPacket || !accepted) && context.matchedPolicy) {
    const hits = flowHits.record(context.matchedPolicy, facts, now, wanted.intervalSec);
    if (hits !== undefined) {
      emit('policy-log', {
        ...facts, ruleName: context.matchedPolicy.name, permitted: accepted,
        severity: wanted.severity, intervalSec: wanted.intervalSec, hits,
      });
    }
  }
  if (!accepted) {
    if (wanted === undefined) {
      emit('policy-deny', {
        ...facts, ruleId: context.matchedPolicy?.id, ruleName: context.matchedPolicy?.name, reason: context.verdict?.reason,
      });
    }
    traffic?.onDenied(context);
    return;
  }
  if (context.session === undefined || !context.isFirstPacket) return;

  traffic?.onSessionOpened(context.session, context.matchedPolicy);
  emit('session-built', { ...facts, sessionId: context.session.id });
  if (context.session.translation) {
    emit('translation-created', { ...facts, sessionId: context.session.id });
  }
}
