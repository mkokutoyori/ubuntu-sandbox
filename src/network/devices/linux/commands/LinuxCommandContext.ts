/**
 * LinuxCommandContext - Narrow dependency surface passed to every
 * `LinuxCommand` implementation.
 *
 * The context intentionally exposes *only* what commands need:
 *   - `executor` for access to VFS, users, iptables, services, ...
 *   - `net` as a narrow façade over the `EndHost` L2/L3 stack
 *   - co-located L7 daemons (DNS)
 *   - the active `LinuxProfile`
 *   - formatting helpers shared across net commands
 *
 * Commands MUST NOT receive a reference to `LinuxMachine` itself — this is
 * what lets us test a command with a fake `LinuxNetKernel` and no
 * `Equipment` at all. See `linux_gap.md` §7.3.
 */

import type { SshDaemonPort } from '@/network/protocols/ssh/server/SshDaemonPort';
import type { LinuxDhcpd6Service } from '../dhcp/LinuxDhcpd6Service';
import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import type { LinuxNetKernel } from '../LinuxNetKernel';
import type { DnsService } from '../LinuxDnsService';
import type { Bind9Service } from '../bind9/Bind9Service';
import type { LinuxDhcpdService } from '../dhcp/LinuxDhcpdService';
import type { IpXfrmContext } from '../xfrm/IpXfrmCommand';
import type { IpLinkOpsContext, IpMaddrContext, NetnsExecResult } from '../LinuxIpCommand';
import type { LinuxProfile } from '../LinuxProfile';
import type { LinuxFormatHelpers } from '../LinuxFormatHelpers';
import type { RadiusClientAgent } from '@/network/radius/RadiusClientAgent';
import type { RadiusAccountingClient } from '@/network/radius/RadiusAccountingClient';
import type { CoaClient } from '@/network/radius/CoaClient';
import type { GreAgent } from '@/network/gre/GreAgent';
import type { LinuxNetworkConfigManager } from '../LinuxNetworkConfigManager';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { SshdServerConfigSnapshot } from '@/network/protocols/ssh/server/SshdServerConfig';
import type { Signal } from '../LinuxProcessManager';
import type { ListenerSpec } from '../freeradius/RadiusdSiteConfig';
import type { RadiusdCheckReport, RadiusdConfigPaths, RadiusdListenOverride, RadutmpEntry } from '../freeradius/RadiusdService';

export interface RadiusdCommandPort {
  checkConfigReport(paths?: RadiusdConfigPaths): RadiusdCheckReport;
  startFromCommandLine(listen?: RadiusdListenOverride): { ok: true } | { ok: false; errors: string[] };
  appendLog(path: string, text: string): void;
  utmpEntries(): RadutmpEntry[];
  listeners(): readonly ListenerSpec[];
  controlSocketPaths(): readonly { path: string; writable: boolean }[];
  configuredControlSockets(): readonly string[];
  clientListing(verbose: boolean): string[];
  homeServerStatisticsListing(kind: 'auth' | 'acct', address: string | null, port: number | null): string[] | null;
  clientConfig(address: string): string[] | null;
  moduleListing(): string[];
  socketStatisticsListing(address: string, port: number): string[] | null;
  queueStatisticsListing(): string[];
  threadStatisticsListing(): string[];
  moduleMethods(name: string): string[] | null;
  moduleFlags(name: string): string[] | null;
  moduleConfigListing(name: string): string[] | null;
  configValue(path: string): string | null;
  statisticsListing(kind: 'auth' | 'acct', clientIp: string | null): string[];
  homeServerListing(all: boolean): string[];
  homeServerStateText(address: string, port: number): string | null;
  setHomeServerState(address: string, port: number, state: 'alive' | 'dead' | 'down'): boolean;
}

export interface LinuxCommandContext {
  /** Kernel-level services: VFS, users, iptables, services, processes. */
  readonly executor: LinuxCommandExecutor;

  /** Narrow façade over the L2/L3 networking stack (EndHost). */
  readonly net: LinuxNetKernel;

  readonly netConfig: LinuxNetworkConfigManager;

  /** DNS daemon co-located with this machine (dnsmasq). */
  readonly dnsService: DnsService;

  /** BIND 9 daemon co-located with this machine (named). */
  readonly bind9: Bind9Service;

  /** ISC DHCP server co-located with this machine (dhcpd). */
  readonly dhcpd?: LinuxDhcpdService;
  readonly dnsmasq?: import('../dnsmasq/DnsmasqDaemon').DnsmasqDaemon;
  readonly dhcpd6?: LinuxDhcpd6Service;

  /** XFRM SAD/SPD context for `ip xfrm` commands. */
  readonly xfrm: IpXfrmContext;

  /** Real GRE tunnel engine backing `ip tunnel` — absent on devices without GRE support. */
  readonly greAgent?: GreAgent;

  readonly wireguard?: {
    names(): string[];
    device(name: string): import('@/network/wireguard/WireGuardDevice').WireGuardDevice | undefined;
    setListenPort(name: string, port: number): string | null;
    resolve(host: string): string | null;
    nowMs(): number;
  };

  /** Virtual interface CRUD for `ip link add/delete` (veth, vlan, dummy). */
  readonly linkOps?: IpLinkOpsContext;

  readonly netns?: {
    add(name: string): string;
    remove(name: string): string;
    list(): string[];
    exec(name: string, command: readonly string[], stdin?: string): Promise<NetnsExecResult>;
    execSync(name: string, command: readonly string[], stdin?: string): NetnsExecResult;
  };

  /** IPv4 multicast membership (IGMP) backing `ip maddr add/del/show`. */
  readonly maddr?: IpMaddrContext;

  /** Active machine profile (isServer, hostname, ...). */
  readonly profile: LinuxProfile;

  /** Shared formatting helpers for ping/traceroute/ifconfig output. */
  readonly fmt: LinuxFormatHelpers;

  /**
   * Backs the `radtest` CLI tool (freeradius-utils) — only present on a
   * `LinuxServer` (mirrors how the Oracle client tools are server-only).
   * A one-shot probe client, not persistent NAS configuration.
   */
  readonly radtestClient?: RadiusClientAgent;

  readonly radiusd?: RadiusdCommandPort;

  readonly radacctClient?: RadiusAccountingClient;

  readonly coaClient?: CoaClient;

  readonly openRadiusSockets?: () => () => void;
  readonly charon?: import('../ipsec/Charon').Charon;

  readonly tlsTrustAnchors: readonly X509Certificate[];

  readonly updateTrustStore: (options: { readonly verbose: boolean; readonly fresh: boolean }) => { readonly stdout: string[]; readonly stderr: string[] };

  /**
   * The sshd daemon's *live, cached* effective configuration — reflects
   * the last (re)load of `/etc/ssh/sshd_config`, not necessarily the
   * file's current on-disk content (real sshd only re-reads its config on
   * SIGHUP / `systemctl reload ssh`). Backs `sshd -T`.
   */
  readonly sshServerConfig: () => SshdServerConfigSnapshot;

  /**
   * Vrai quand la sortie standard de cette commande n'est pas un terminal
   * — étage suivant d'un tube, ou redirection vers un fichier. C'est le
   * `isatty(STDOUT_FILENO)` des vrais outils, que `ShellContext.isPiped`
   * offrait déjà aux commandes du grand `switch` et qui manquait ici :
   * `ip -c=auto` en dépend entièrement.
   */
  readonly outputPiped?: boolean;

  readonly invokedAs?: string;

  readonly sshDaemon?: SshDaemonPort;

  readonly createPppInterface: (wanted: string | null) => import('@/network/sslvpn/VpnInterface').PppInterface;
  readonly createTunInterface: (wanted: string | null) => import('@/network/sslvpn/VpnInterface').TunInterface;

  readonly whenKilled?: (listener: (signal: Signal) => void) => () => void;

  readonly supervised?: boolean;
}
