import type { LogDestination } from './trapd/TrapdConfig';

export interface LogSinks {
  logSyslog(priority: number, facility: string, text: string): void;
  terminal(stream: 'stdout' | 'stderr', text: string): void;
  appendFile(path: string, text: string): boolean;
}

const DEFAULT_DESTINATION: LogDestination = { kind: 'syslog', target: 'daemon', lowest: 7, highest: 0, keepExisting: true };

export function routeLog(destinations: readonly LogDestination[], sinks: LogSinks, priority: number, text: string): void {
  for (const destination of destinations.length > 0 ? destinations : [DEFAULT_DESTINATION]) {
    if (priority > destination.lowest || priority < destination.highest) continue;
    switch (destination.kind) {
      case 'syslog': sinks.logSyslog(priority, destination.target, text); break;
      case 'file': sinks.appendFile(destination.target, text); break;
      case 'stdout': sinks.terminal('stdout', text); break;
      case 'stderr': sinks.terminal('stderr', text); break;
      case 'none': break;
    }
  }
}
