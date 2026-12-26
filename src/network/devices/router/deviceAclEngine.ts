import { Logger } from '../../core/Logger';
import { ACLEngine, formatAclLogMessage } from './ACLEngine';
import { isTimeRangeActive, type CiscoSecurityConfig } from './security/CiscoSecurityConfig';

export interface AclEngineHost {
  readonly id: string;
  readonly nowMs: () => number;
  readonly wallClockAt: (instant: Date) => Date;
  readonly timeRanges: () => CiscoSecurityConfig['timeRanges'] | undefined;
}

export function createDeviceAclEngine(host: AclEngineHost): ACLEngine {
  const engine = new ACLEngine();
  engine.setLogSink((event) => {
    const { mnemonic, text } = formatAclLogMessage(event);
    Logger.info(host.id, 'router:acl-log', text, { mnemonic });
  });
  engine.setClockSource(host.nowMs);
  engine.setTimeRangeResolver((name, now) => {
    const range = host.timeRanges()?.get(name);
    return range !== undefined && isTimeRangeActive(range, host.wallClockAt(now));
  });
  return engine;
}
