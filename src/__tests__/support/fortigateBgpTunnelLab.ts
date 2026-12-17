import { loadAllDevicePlatforms } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '@/labs/LabWorkbench';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

export interface BgpTunnelLabOptions {
  readonly withRemote?: boolean;
  readonly proposal?: string;
  readonly phase2Proposal?: string;
}

export const BGP_ESTABLISHED_WITH_B = /172\.31\.0\.2\s+4\s+65002\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+\S+\s+\d+\s*$/m;

export async function fortigateBgpTunnelLab(options: BgpTunnelLabOptions = {}) {
  const withRemote = options.withRemote ?? true;
  const proposal = options.proposal ?? 'aes256-sha256';
  const phase2Proposal = options.phase2Proposal ?? proposal;
  await loadAllDevicePlatforms();
  useNetworkStore.getState().clearAll();
  const clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const bench = new LabWorkbench();
  const a = bench.place('firewall-fortinet', 'A', 0, 0);
  const b = bench.place('firewall-fortinet', 'B', 0, 0);
  bench.connect(a, 'wan1', b, 'wan1');
  const side = (wan: string, peer: string, tunnelIp: string, remote: string, asn: number, peerAsn: number, id: string) => [
    'config system interface', 'edit wan1', 'set vdom root', 'set mode static', `set ip ${wan} 255.255.255.0`, 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "t"', 'set interface "wan1"', 'set ike-version 2', `set remote-gw ${peer}`,
    'set psksecret sekret123', `set proposal ${proposal}`, 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "t"', 'set phase1name "t"', `set proposal ${phase2Proposal}`,
    'set src-subnet 0.0.0.0 0.0.0.0', 'set dst-subnet 0.0.0.0 0.0.0.0', 'next', 'end',
    'config system interface', 'edit "t"', 'set vdom root', `set ip ${tunnelIp} 255.255.255.255`,
    ...(withRemote ? [`set remote-ip ${remote} 255.255.255.255`] : []), 'next', 'end',
    'config router bgp', `set as ${asn}`, `set router-id ${id}`, 'config neighbor', `edit ${remote}`, `set remote-as ${peerAsn}`, 'next', 'end', 'end',
    'config firewall policy', 'edit 1', 'set srcintf "t"', 'set dstintf "wan1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end',
  ];
  const typedA = await bench.shell(a, ...side('203.0.113.1', '203.0.113.2', '172.31.0.1', '172.31.0.2', 65001, 65002, '1.1.1.1'));
  const typedB = await bench.shell(b, ...side('203.0.113.2', '203.0.113.1', '172.31.0.2', '172.31.0.1', 65002, 65001, '2.2.2.2'));
  clock.advance(240_000);
  return { a, b, typed: typedA + typedB, clock };
}
