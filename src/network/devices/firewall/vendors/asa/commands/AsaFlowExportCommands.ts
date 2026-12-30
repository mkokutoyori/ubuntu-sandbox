import type { AsaFlowExportHost } from '@/cli/vendors/asa/asaFlowExportFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { DEFAULT_REFRESH_MINUTES, DEFAULT_TEMPLATE_MINUTES } from '../netflow/AsaNetflow';

const MOST_COLLECTORS = 5;
const MARGIN_SECONDS = 5;
const TOO_MANY = 'ERROR: A maximum of 5 flow-export destinations can be configured.';
const OUT_OF_ORDER = 'WARNING: The current delay flow-create value configuration may cause flow-update events to\nappear before flow-creation events.';

export class AsaFlowExportCommands implements AsaFlowExportHost {
  constructor(private readonly fw: AsaFirewall) {}

  private get netflow() { return this.fw.netflow(); }

  destination(nameif: string, host: string, port: string, present: boolean): string {
    const { collectors } = this.netflow;
    const held = collectors.find((each) => each.nameif === nameif && each.typed === host && each.port === Number(port));
    if (!present) {
      if (held === undefined) return ASA_INVALID_INPUT;
      this.netflow.remove(held);
      return '';
    }
    if (held !== undefined) return '';
    if (this.fw.portNamed(nameif) === undefined || collectors.some(({ typed }) => typed === host)) return ASA_INVALID_INPUT;
    if (collectors.length >= MOST_COLLECTORS) return TOO_MANY;
    this.netflow.add(nameif, host, Number(port));
    return '';
  }

  templateRate(minutes: string | undefined): string {
    this.netflow.templateMinutes = minutes === undefined ? DEFAULT_TEMPLATE_MINUTES : Number(minutes);
    return '';
  }

  refreshInterval(minutes: string | undefined): string {
    this.netflow.refreshMinutes = minutes === undefined ? DEFAULT_REFRESH_MINUTES : Number(minutes);
    this.netflow.settle();
    return this.order();
  }

  creationDelay(seconds: string | undefined): string {
    this.netflow.delaySeconds = seconds === undefined ? undefined : Number(seconds);
    return this.order();
  }

  private order(): string {
    const { delaySeconds, refreshMinutes } = this.netflow;
    return delaySeconds !== undefined && refreshMinutes * 60 < delaySeconds + MARGIN_SECONDS ? OUT_OF_ORDER : '';
  }

  lines(): string[] {
    const { collectors, templateMinutes, refreshMinutes, delaySeconds } = this.netflow;
    return [
      ...collectors.map(({ nameif, typed, port }) => `flow-export destination ${nameif} ${typed} ${port}`),
      ...(templateMinutes === DEFAULT_TEMPLATE_MINUTES ? [] : [`flow-export template timeout-rate ${templateMinutes}`]),
      ...(delaySeconds === undefined ? [] : [`flow-export delay flow-create ${delaySeconds}`]),
      ...(refreshMinutes === DEFAULT_REFRESH_MINUTES ? [] : [`flow-export active refresh-interval ${refreshMinutes}`]),
    ];
  }

  clear(): void {
    for (const collector of [...this.netflow.collectors]) this.netflow.remove(collector);
    this.templateRate(undefined);
    this.refreshInterval(undefined);
    this.creationDelay(undefined);
  }

  showCounters(): string {
    const row = (name: string, value: number): string => `    ${name.padEnd(43)}${value}`;
    return this.netflow.collectors.map(({ nameif, typed, port, sent, invalidInterface, unroutable }) => [
      `destination: ${nameif} ${typed} ${port}`, '  Statistics:', row('packets sent', sent), '  Errors:', row('block allocation failure', 0), row('invalid interface', invalidInterface),
      row('template send failure', 0), row('no route to collector', unroutable), row('source port allocation', 0),
    ].join('\n')).join('\n');
  }

  clearCounters(): string {
    for (const collector of this.netflow.collectors) Object.assign(collector, { sent: 0, invalidInterface: 0, unroutable: 0 });
    return '';
  }
}
