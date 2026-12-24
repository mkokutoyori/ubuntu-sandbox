import type { IScheduler } from '../../../../events/Scheduler';
import type { TcpStack } from '../../../tcp/TcpStack';
import type { X509Certificate } from '../../../pki/X509Certificate';
import type { TlsClientConfig } from '../../../tls/TlsClientSession';
import { CertificateVerifier } from '../../../pki/CertificateVerifier';
import type { FirewallLogDraft, FirewallLogRecord } from '../logging/FirewallLogStore';
import { EmailService, type EmailServerSettings } from '../mgmt/EmailService';
import { BannedSources } from '../policy/BannedSources';
import { AutomationActions } from './AutomationActions';
import { AutomationEngine } from './AutomationEngine';
import type { AutomationStitch } from './AutomationTypes';

export interface AutomationHost {
  readonly now: () => number;
  readonly localNow: () => number;
  readonly scheduler: () => IScheduler;
  readonly tcp: () => TcpStack;
  readonly hostname: () => string;
  readonly emailSettings: () => EmailServerSettings;
  readonly trustAnchors: () => readonly X509Certificate[];
  readonly addressOf: (host: string) => Promise<string | null>;
  readonly localAddressToward: (address: string) => string | undefined;
  readonly appendLog: (draft: FirewallLogDraft) => void;
  readonly logText: (record: FirewallLogRecord) => string;
  readonly runScript: (accessProfile: string, lines: readonly string[]) => string | null;
  readonly system: Readonly<Record<string, () => void>>;
}

export interface FirewallAutomation {
  readonly engine: AutomationEngine;
  readonly bans: BannedSources;
  readonly email: EmailService;
}

const STITCH_TRIGGERED_LOGID = '0100046600';

export function stitchTriggeredLog(at: number, stitch: AutomationStitch): FirewallLogDraft {
  return {
    at, type: 'event', subtype: 'system', level: 'notice', id: STITCH_TRIGGERED_LOGID,
    fields: {
      logdesc: 'Automation stitch triggered',
      stitch: stitch.name,
      trigger: stitch.trigger,
      stitchaction: stitch.steps.map(step => step.action).join(','),
      from: 'log',
      msg: `stitch:${stitch.name} is triggered.`,
    },
  };
}

export function buildAutomation(host: AutomationHost): FirewallAutomation {
  const tls = (serverName: string, validate: boolean): TlsClientConfig => (validate
    ? { verifier: new CertificateVerifier({ trustAnchors: host.trustAnchors() }), serverName, verifyHostname: true }
    : { verifier: new CertificateVerifier({ trustAnchors: [] }), allowUntrustedPeer: true, serverName, verifyHostname: false });
  const email = new EmailService({
    tcp: host.tcp, hostname: host.hostname, settings: host.emailSettings,
    addressOf: host.addressOf, localAddressToward: host.localAddressToward, tls,
  });
  const bans = new BannedSources(host.now);
  const actions = new AutomationActions({
    tcp: host.tcp, email, bans, logText: host.logText, runScript: host.runScript, addressOf: host.addressOf, tls, system: host.system,
  });
  const engine = new AutomationEngine({
    clock: {
      now: host.now, localNow: host.localNow,
      after: (ms, run) => host.scheduler().setTimeout(run, ms),
      cancel: (timer) => { host.scheduler().clear(timer as Parameters<IScheduler['clear']>[0]); },
    },
    perform: (action, input) => actions.perform(action, input),
    announce: (stitch) => { host.appendLog(stitchTriggeredLog(host.now(), stitch)); },
  });
  return Object.freeze({ engine, bans, email });
}
