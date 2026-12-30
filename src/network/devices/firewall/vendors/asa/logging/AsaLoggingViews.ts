import { padToWidth } from '../../../../shells/cli/TextTable';
import { LOGGING_SEVERITIES } from '../../../../inspection/config/LoggingConfig';
import type { AsaLogging } from './AsaLogging';
import { SYSLOG_PORTS, type AsaLogHost, type LogDestination } from './AsaLoggingSettings';
import { defaultLevelOf, DOCUMENTED_MESSAGES, NETFLOW_REDUNDANT } from './AsaSyslogMessages';

const state = (on: boolean): string => (on ? 'enabled' : 'disabled');

export class AsaLoggingViews {
  constructor(private readonly logging: AsaLogging, private readonly blocking: () => boolean) {}

  private get settings() { return this.logging.settings; }

  everything(): string { return [...this.settingLines(), ...this.logging.bufferedLines()].join('\n'); }

  setting(): string { return this.settingLines().join('\n'); }

  private settingLines(): string[] {
    const { settings } = this;
    return [
      `Syslog logging: ${state(this.logging.enabled)}`,
      `    Facility: ${settings.facility}`,
      `    Timestamp logging: ${state(settings.timestamp !== undefined)}`,
      `    Hide Username logging: ${state(settings.hidesUsernames)}`,
      `    Standby logging: ${state(settings.standby)}`,
      `    Debug-trace logging: ${state(settings.debugTrace)}`,
      `    Console logging: ${this.destination('console')}`,
      `    Monitor logging: ${this.destination('monitor')}`,
      `    Buffer logging: ${this.destination('buffered')}`,
      `    Trap logging: ${this.destination('trap', settings.facility)}`,
      ...settings.hosts.map((host) => this.hostLine(host)),
      '    Global TCP syslog stats::',
      '        NOT_PUTABLE: 0, ALL_CHANNEL_DOWN: 0',
      '        CHANNEL_FLAP_CNT: 0, SYSLOG_PKT_LOSS: 0',
      '        PARTIAL_REWRITE_CNT: 0',
      `    Permit-hostdown logging: ${settings.permitHostdown ? 'enabled' : this.blocking() ? 'disabled-blocking' : 'disabled'}`,
      `    History logging: ${this.destination('history')}`,
      `    Device ID: ${this.deviceId()}`,
      `    Mail logging: ${this.destination('mail')}`,
      `    ASDM logging: ${this.destination('asdm')}`,
    ];
  }

  private destination(name: LogDestination, facility?: number): string {
    const filter = this.settings.destinations.get(name);
    if (filter === undefined) return 'disabled';
    const count = `${this.logging.messagesLogged(name)} messages logged`;
    if ('list' in filter) return `list ${filter.list}, ${facility === undefined ? '' : `facility, ${facility}, `}${count}`;
    return `level ${LOGGING_SEVERITIES[filter.level]}, ${facility === undefined ? '' : `facility ${facility}, `}${count}`;
  }

  private hostLine({ nameif, address, transport, port }: AsaLogHost): string {
    const { sent, errors, dropped } = this.logging.trafficOf(address);
    const socket = transport === 'udp' && port === SYSLOG_PORTS.udp ? '' : ` ${transport}/${port}`;
    const traffic = transport === 'udp' ? `, UDP TX:${sent}` : '';
    return `        Logging to ${nameif} ${address}${socket}${traffic} errors: ${errors}  dropped: ${dropped}`;
  }

  private deviceId(): string {
    const source = this.settings.deviceId;
    const name = this.logging.deviceName() ?? '';
    if (source === undefined) return 'disabled';
    if (source.kind === 'ipaddress') return `'${source.nameif}' interface IP address "${name}"`;
    return `${source.kind} "${name}"`;
  }

  asdm(): string { return this.logging.asdmBuffer().join('\n'); }

  queue(): string {
    const { queue } = this.settings;
    return [
      `    Logging Queue length limit: ${queue === 0 ? 'Unlimited' : `${queue} msg(s)`}`,
      '    0 msg(s) discarded due to queue overflow',
      '    0 msg(s) discarded due to memory allocation failure',
      '    Current 0 msgs on queue, 0 msgs most on queue',
    ].join('\n');
  }

  message(id: string): string {
    const override = this.settings.messages.get(id);
    const usual = defaultLevelOf(id);
    const levels = [
      ...(usual === undefined ? [] : [`default-level ${LOGGING_SEVERITIES[usual]}`]),
      ...(override?.level === undefined ? [] : [`current-level ${LOGGING_SEVERITIES[override.level]}`]),
    ].join(', ');
    return `syslog ${id}: ${levels === '' ? '' : `${levels} `}(${state(override?.enabled !== false)})${override?.onStandby === false ? ',standby logging (disabled)' : ''}`;
  }

  everyMessage(): string { return [...new Set([...DOCUMENTED_MESSAGES, ...this.settings.messages.keys()])].sort().map((id) => this.message(id)).join('\n'); }

  changedMessages(): string { return [...this.settings.messages.keys()].sort().map((id) => this.message(id)).join('\n'); }

  flowExport(): string {
    const row = (id: string, type: string, status: string): string => `${padToWidth(id, 18)}${padToWidth(type, 39)}${status}`;
    return [row('Syslog ID', 'Type', 'Status'),
      ...NETFLOW_REDUNDANT.map(([id, type]) => row(id, type, this.settings.messages.get(id)?.enabled === false ? 'Disabled' : 'Enabled'))].join('\n');
  }
}
