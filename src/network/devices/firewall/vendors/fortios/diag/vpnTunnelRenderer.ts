import { peerAddress } from '../../../../../ipsec/IPSecEngine';
import type {
  GatewaySecurityAssociation, IpsecTunnelTable, Phase1Tunnel, Phase2Tunnel,
} from '../../../vpn/IpsecTunnelTable';
import { renderProposal } from '../../../vpn/IpsecProposals';

export function renderVpnTunnelList(
  tunnels: IpsecTunnelTable, now: number, host: Pick<IkeGatewayView, 'localGatewayOf' | 'selectorIsUp'>, only?: string,
): string {
  const all = tunnels.all().filter(tunnel => only === undefined || tunnel.name === only);
  if (all.length === 0) return '';

  const blocks = all.map(tunnel => renderTunnel(tunnels, tunnel, now, host));
  return blocks.join('\n------------------------------------------------------\n');
}

function liveSelectors(tunnels: IpsecTunnelTable, tunnel: Phase1Tunnel, host: Pick<IkeGatewayView, 'selectorIsUp'>): number {
  return tunnels.selectorsOf(tunnel.name).filter(selector => host.selectorIsUp(selector, tunnel)).length;
}

export function renderVpnTunnelSummary(tunnels: IpsecTunnelTable, host: Pick<IkeGatewayView, 'selectorIsUp'>): string {
  const lines = tunnels.all().map(tunnel => {
    const state = tunnels.stateOf(tunnel.name);
    const selectors = tunnels.selectorsOf(tunnel.name);
    const up = liveSelectors(tunnels, tunnel, host);
    const counters = state?.counters;

    return `'${tunnel.name}' ${tunnel.remoteGateway}:0  `
      + `selectors(total,up): ${selectors.length}/${up}  `
      + `rx(pkt,err): ${counters?.receivedPackets ?? 0}/0  `
      + `tx(pkt,err): ${counters?.sentPackets ?? 0}/0`;
  });
  return lines.join('\n');
}

function renderTunnel(
  tunnels: IpsecTunnelTable, tunnel: Phase1Tunnel, now: number, host: Pick<IkeGatewayView, 'localGatewayOf' | 'selectorIsUp'>,
): string {
  const state = tunnels.stateOf(tunnel.name);
  const selectors = tunnels.selectorsOf(tunnel.name);
  const serial = state?.serial ?? 1;

  const lines: string[] = [
    `name=${tunnel.name} ver=${tunnel.ikeVersion} serial=${serial} `
    + `${host.localGatewayOf(tunnel.name)}:0->${tunnel.remoteGateway}:0`,
    `bound_if=${tunnel.boundInterface} lgwy=static/1 tun=intf mode=auto/1 encap=none/yes`,
    `proxyid_num=${selectors.length} child_num=${selectors.length} refcnt=1 ilast=`
    + `${sinceSeconds(state?.lastInboundAt, now)} olast=`
    + `${sinceSeconds(state?.lastOutboundAt, now)}`,
    `stat: rxp=${state?.counters.receivedPackets ?? 0} `
    + `txp=${state?.counters.sentPackets ?? 0} `
    + `rxb=${state?.counters.receivedBytes ?? 0} `
    + `txb=${state?.counters.sentBytes ?? 0}`,
    `dpd: mode=${tunnel.dpd} on=${tunnel.dpd === 'disable' ? 0 : 1} `
    + `idle=5000ms retry=3 count=0`,
    `natt: mode=${state?.natTraversalUsed ? 'silent' : 'none'} `
    + 'draft=0 interval=0 remote_port=0',
  ];

  for (const selector of selectors) {
    lines.push(...renderSelector(selector, host.selectorIsUp(selector, tunnel)));
  }

  return lines.join('\n');
}

function renderSelector(
  selector: Phase2Tunnel, up: boolean,
): string[] {
  const proposals = selector.proposals.map(renderProposal).join('/') || 'aes256-sha256';

  return [
    `proxyid=${selector.name} proto=0 sa=${up ? 1 : 0} `
    + `ref=1 serial=1${selector.autoNegotiate ? ' auto-negotiate' : ''}`,
    `  src: 0:${selector.sourceSubnet}/${selector.sourceMask}:0`,
    `  dst: 0:${selector.destinationSubnet}/${selector.destinationMask}:0`,
    `  ${up ? 'SA:' : 'SA: no security association'} `
    + `life=${selector.keyLifeSeconds} pfs=${selector.pfs ? 'enabled' : 'disabled'} `
    + `dh=${selector.pfs ? selector.dhGroups.join(',') : 0} enc=${proposals}`,
  ];
}

function sinceSeconds(at: number | null | undefined, now: number): number {
  if (at === null || at === undefined) return 0;
  return Math.max(0, Math.floor((now - at) / 1000));
}

export interface IkeGatewayView {
  interfaceIndex(name: string): number;
  ikeGatewaysOf(tunnel: string): readonly GatewaySecurityAssociation[];
  localGatewayOf(tunnel: string): string;
  selectorIsUp(selector: Phase2Tunnel, tunnel: Phase1Tunnel): boolean;
  getModeCfgPool(): {
    assignmentOf(tunnel: string, peer: string): {
      address: string; netmask: string; user?: string;
    } | undefined;
  };
}

const IKE_PORT = 500;
const NAT_TRAVERSAL_PORT = 4500;

function renderDialupGateway(
  tunnel: Phase1Tunnel, gateway: GatewaySecurityAssociation, index: number,
  selectors: number, now: number, host: IkeGatewayView,
): string {
  const assignment = host.getModeCfgPool().assignmentOf(tunnel.name, gateway.peer);
  const lines = [
    'vd: root/0',
    `name: ${tunnel.name}_${index}`,
    ...gatewayIdentity(tunnel, gateway, host),
    `created: ${sinceSeconds(gateway.createdAt, now)}s ago`,
  ];
  if (assignment?.user !== undefined) {
    lines.push(`${tunnel.ikeVersion === 2 ? 'eap-user' : 'xauth-user'}: ${assignment.user}`);
  }
  if (assignment !== undefined) lines.push(`assigned IPv4 address: ${assignment.address}/${assignment.netmask}`);
  lines.push('IKE SA: created 1/1', `IPsec SA: created ${selectors}/${selectors}`);
  return lines.join('\n');
}

function gatewayIdentity(
  tunnel: Phase1Tunnel,
  gateway: Pick<GatewaySecurityAssociation, 'peer' | 'peerPort' | 'local' | 'natTraversal'>, host: IkeGatewayView,
): readonly string[] {
  const port = gateway.natTraversal ? NAT_TRAVERSAL_PORT : IKE_PORT;
  return [
    `version: ${tunnel.ikeVersion}`,
    `interface: ${tunnel.boundInterface} ${host.interfaceIndex(tunnel.boundInterface)}`,
    `addr: ${gateway.local}:${port} -> ${peerAddress(gateway.peer)}:${gateway.peerPort ?? port}`,
  ];
}

export function renderIkeGatewayList(
  tunnels: IpsecTunnelTable, now: number, host: IkeGatewayView, only?: string,
): string {
  const listed = only === undefined
    ? tunnels.all() : tunnels.all().filter(entry => entry.name === only);
  const blocks = listed.flatMap(tunnel => {
    const state = tunnels.stateOf(tunnel.name);
    const selectors = tunnels.selectorsOf(tunnel.name);
    if (tunnel.type === 'dynamic') {
      return host.ikeGatewaysOf(tunnel.name).map((gateway, index) =>
        renderDialupGateway(tunnel, gateway, index, selectors.length, now, host));
    }
    const up = liveSelectors(tunnels, tunnel, host);

    const lines = [
      `vd: root/0`,
      `name: ${tunnel.name}`,
      ...gatewayIdentity(tunnel, {
        local: host.localGatewayOf(tunnel.name), peer: tunnel.remoteGateway,
        natTraversal: state?.natTraversalUsed === true,
      }, host),
      `created: ${sinceSeconds(state?.establishedAt ?? null, now)}s ago`,
    ];
    const held = tunnels.receivedAssignment(tunnel.name);
    if (held) lines.push(`assigned IPv4 address: ${held.address}/${held.netmask}`);
    lines.push(`IKE SA: created ${state?.gatewayUp ? '1/1' : '0/0'}`);
    lines.push(`IPsec SA: created ${up}/${selectors.length}`);
    return [lines.join('\n')];
  });
  return blocks.join('\n------------------------------------------------------\n');
}
