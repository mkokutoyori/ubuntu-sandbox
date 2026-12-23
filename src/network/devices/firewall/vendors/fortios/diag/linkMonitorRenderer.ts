import { linkMonitorQuality, type LinkMonitorServerState, type LinkMonitorStatus } from '../../../health/LinkMonitor';

export interface LinkMonitorView {
  interfaceIndex(name: string): number;
  gatewayTowards(address: string, iface: string): string;
}

const UNSPECIFIED = '0.0.0.0';

export function renderLinkMonitorStatus(
  monitors: readonly LinkMonitorStatus[], view: LinkMonitorView, stamp: (at: number) => string, only?: string,
): string {
  return monitors.filter(monitor => only === undefined || monitor.config.name === only)
    .map(monitor => renderMonitor(monitor, view, stamp)).join('\n');
}

function renderMonitor(monitor: LinkMonitorStatus, view: LinkMonitorView, stamp: (at: number) => string): string {
  const { config } = monitor;
  const state = monitor.alive ? 'alive' : 'dead';
  return [
    `Link Monitor: ${config.name}, Status: ${state}, Server num(${monitor.servers.length}), HA state: local(${state}), shared(${state})`,
    `Flags=${monitor.alive ? '0x1 init' : '0x9 init log_downgateway'}, Create time: ${stamp(monitor.createdAt)}`,
    `Source interface: ${config.srcintf} (${view.interfaceIndex(config.srcintf)})`,
    'VRF: 0',
    ...(config.gatewayIp === UNSPECIFIED ? [] : [`Gateway: ${config.gatewayIp}`]),
    `Interval: ${config.intervalMs} ms`,
    `Service-detect: ${config.serviceDetection ? 'enable' : 'disable'}`,
    `Diffservcode: ${config.diffservcode}`,
    `Class-ID: ${config.classId}`,
    ...monitor.servers.flatMap(server => renderServer(monitor, server, view)),
  ].join('\n');
}

function renderServer(monitor: LinkMonitorStatus, server: LinkMonitorServerState, view: LinkMonitorView): string[] {
  const { config, sourceIp = UNSPECIFIED } = monitor;
  const address = server.address ?? server.server;
  const gateway = config.gatewayIp === UNSPECIFIED ? view.gatewayTowards(address, config.srcintf) : config.gatewayIp;
  const quality = linkMonitorQuality(server);
  return [
    `  Peer: ${server.server}(${address})`,
    `        Source IP(${sourceIp})`,
    `        Route: ${sourceIp}->${address}/32${gateway === '' || gateway === UNSPECIFIED ? '' : `, gwy(${gateway})`}`,
    `        protocol: ${config.protocol}, state: ${server.alive ? 'alive' : 'dead'}`,
    ...(quality.times.length === 0 ? [] : [`                Latency(Min/Max/Avg): ${spread(quality.times)} ms`]),
    ...(quality.jitters.length === 0 ? [] : [`                Jitter(Min/Max/Avg): ${spread(quality.jitters)}`]),
    `                Packet lost: ${quality.lossPercent.toFixed(3)}%`,
    '                Number of out-of-sequence packets: 0',
    `                ${server.alive ? '' : `Recovery times(${server.successes}/${config.recoverytime}) `}Fail Times(${server.failures}/${config.failtime})`,
    `                Packet sent: ${server.sent}, received: ${server.received}, `
      + `Sequence(sent/rcvd/exp): ${server.sent + 1}/${server.received + 1}/${server.received + 2}`,
  ];
}

function spread(values: readonly number[]): string {
  const average = values.reduce((total, value) => total + value, 0) / values.length;
  return [Math.min(...values), Math.max(...values), average].map(value => value.toFixed(3)).join('/');
}
