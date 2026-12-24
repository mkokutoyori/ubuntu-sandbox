import { PathClock } from '../../core/time/PathClock';
import type { Port } from '../../hardware/Port';
import type { VirtualFileSystem } from './VirtualFileSystem';
import type { LinuxLogManager } from './LinuxLogManager';
import type { LinuxNetKernel } from './LinuxNetKernel';
import { IPAddress, MACAddress, SubnetMask } from '../../core/types';
import {
  parseInterfacesFile,
  serializeInterfacesFile,
  serializeNetplanYaml,
  type DeclaredInterfaceConfig,
  type NetplanConfig,
  type NetplanReading,
  type NetplanSource,
} from './net/NetworkConfigFiles';
import { readNetplanSources } from './net/NetplanReader';
import {
  discoverNetworkdFiles,
  globMatches,
  networkdDiagnostics,
  matchLinkFile,
  matchNetworkFile,
  DEFAULT_LINK_FILE_PATH,
  DEFAULT_LINK_FILE_TEXT,
} from './net/NetworkdFiles';
import {
  resolveNetdevs,
  resolveNetworkdPlans,
  type NetworkdLinkPlan,
} from './net/NetworkdPlan';
import { addNameserver, addSearchDomain, removeNameserver, removeSearchDomain } from './ResolvConfEdit';
import { resolvConfFollowsResolved } from './net/ResolvedService';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export const INTERFACES_PATH = '/etc/network/interfaces';
export const NETPLAN_PATH = '/etc/netplan/01-netcfg.yaml';
const NETPLAN_DIRECTORIES: readonly string[] = ['/lib/netplan', '/etc/netplan', '/run/netplan'];
export const NM_CONF_PATH = '/etc/NetworkManager/NetworkManager.conf';

export interface DriftEntry {
  iface: string;
  field: 'address' | 'mtu' | 'gateway';
  declared: string;
  runtime: string;
}

const NETWORKD_HEADER = ['# This file is managed by systemd-networkd.', '# Do not edit.'];

export class LinuxNetworkConfigManager {
  constructor(
    private readonly vfs: VirtualFileSystem,
    private readonly logMgr: LinuxLogManager,
    private readonly daemonPid: (name: string) => number = () => 0,
  ) {}

  seedDefaults(ifaceNames: readonly string[]): void {
    if (!this.vfs.exists(INTERFACES_PATH)) {
      const configs = new Map<string, DeclaredInterfaceConfig>();
      for (const name of ifaceNames) configs.set(name, { method: 'dhcp' });
      if (!this.vfs.exists('/etc/network')) this.vfs.mkdirp('/etc/network', 0o755, 0, 0);
      this.vfs.createFileAt(INTERFACES_PATH, serializeInterfacesFile(configs), 0o644, 0, 0);
    }
    if (!this.vfs.exists(NETPLAN_PATH)) {
      const interfaces = new Map<string, DeclaredInterfaceConfig>();
      for (const name of ifaceNames) interfaces.set(name, { method: 'dhcp' });
      const cfg: NetplanConfig = { renderer: 'networkd', interfaces };
      if (!this.vfs.exists('/etc/netplan')) this.vfs.mkdirp('/etc/netplan', 0o755, 0, 0);
      this.vfs.createFileAt(NETPLAN_PATH, serializeNetplanYaml(cfg), 0o600, 0, 0);
    }
    // Le répertoire d'administration existe même vide sur un Ubuntu neuf,
    // et le .link par défaut est fourni par le paquet systemd — sans lui,
    // `networkctl status` nommait un fichier qui n'existait pas.
    if (!this.vfs.exists('/etc/systemd/network')) {
      this.vfs.mkdirp('/etc/systemd/network', 0o755, 0, 0);
    }
    if (!this.vfs.exists(DEFAULT_LINK_FILE_PATH)) {
      this.vfs.mkdirp('/usr/lib/systemd/network', 0o755, 0, 0);
      this.vfs.createFileAt(DEFAULT_LINK_FILE_PATH, DEFAULT_LINK_FILE_TEXT, 0o644, 0, 0);
    }
    if (!this.vfs.exists(NM_CONF_PATH)) {
      if (!this.vfs.exists('/etc/NetworkManager')) this.vfs.mkdirp('/etc/NetworkManager', 0o755, 0, 0);
      this.vfs.createFileAt(
        NM_CONF_PATH,
        '[main]\nplugins=ifupdown,keyfile\n\n[ifupdown]\nmanaged=false\n',
        0o644, 0, 0,
      );
    }
  }

  netplanSources(): NetplanSource[] {
    const byName = new Map<string, NetplanSource>();
    for (const directory of NETPLAN_DIRECTORIES) {
      for (const entry of this.vfs.listDirectory(directory) ?? []) {
        if (!entry.name.endsWith('.yaml')) continue;
        const path = `${directory}/${entry.name}`;
        const text = this.vfs.readFile(path);
        if (text !== null) byName.set(entry.name, { path, text });
      }
    }
    return [...byName.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, source]) => source);
  }

  readNetplanFiles(): NetplanReading | null {
    const sources = this.netplanSources();
    return sources.length === 0 ? null : readNetplanSources(sources);
  }

  readNetplan(): NetplanConfig | null {
    return this.readNetplanFiles()?.config ?? null;
  }

  netplanFileFor(iface: string): string | null {
    const owner = this.readNetplan()?.sources?.get(iface);
    if (owner !== undefined) return owner;
    return this.vfs.exists(NETPLAN_PATH) ? NETPLAN_PATH : null;
  }

  private netplanPorts(net: LinuxNetKernel, id: string, cfg: DeclaredInterfaceConfig): string[] {
    if (cfg.setName !== undefined) return [];
    if (cfg.match === undefined) return net.getPorts().has(id) ? [id] : [];
    const { name, macAddress, driver } = cfg.match;
    if (driver !== undefined) return [];
    return [...net.getPorts()]
      .filter(([portName, port]) => (name === undefined || globMatches(name, portName))
        && (macAddress === undefined || port.getMAC().toString().toLowerCase() === macAddress.toLowerCase()))
      .map(([portName]) => portName);
  }

  private netplanPlan(iface: string, cfg: DeclaredInterfaceConfig, path: string): NetworkdLinkPlan {
    const addresses = cfg.address === undefined ? [] : [`${cfg.address}/${cfg.cidr ?? 24}`];
    return {
      iface,
      addresses: [...addresses, ...(cfg.secondaryAddresses ?? [])],
      gateway: cfg.gateway ?? null,
      routes: (cfg.routes ?? []).map((route) => ({ destination: route.to, gateway: route.via, metric: route.metric ?? null })),
      dns: cfg.nameservers ?? [],
      domains: cfg.searchDomains ?? [],
      dhcp: cfg.method === 'dhcp' ? 'ipv4' : 'no',
      mtu: cfg.mtu ?? null,
      macAddress: cfg.macAddress ?? null,
      activationPolicy: 'up',
      useDns: true,
      useRoutes: true,
      useMtu: true,
      networkFile: path,
      linkFile: null,
    };
  }

  readInterfacesFile(): Map<string, DeclaredInterfaceConfig> | null {
    const text = this.vfs.readFile(INTERFACES_PATH);
    if (text === null) return null;
    return parseInterfacesFile(text);
  }

  private applyDeclaredConfig(net: LinuxNetKernel, name: string, cfg: DeclaredInterfaceConfig): string[] {
    const applied: string[] = [];
    const port = net.getPorts().get(name);
    if (!port) return applied;
    if (cfg.method === 'static' && cfg.address) {
      const mask = SubnetMask.fromCIDR(cfg.cidr ?? 24);
      net.configureInterface(name, new IPAddress(cfg.address), mask);
      applied.push(`${name}: IPv4 address ${cfg.address}/${cfg.cidr ?? 24} applied from configuration file`);
      if (cfg.gateway) {
        net.setDefaultGateway(new IPAddress(cfg.gateway));
        applied.push(`${name}: default gateway ${cfg.gateway} applied from configuration file`);
      }
    }
    if (cfg.mtu !== undefined && port.getMTU() !== cfg.mtu) {
      port.setMTU(cfg.mtu);
      applied.push(`${name}: MTU set to ${cfg.mtu} from configuration file`);
    }
    return applied;
  }

  /**
   * Applique les fichiers natifs de networkd, et rend les liens qu'ils
   * gouvernent. Un lien retenu par un `.network` échappe ensuite au
   * chemin netplan : sur Ubuntu netplan *génère* ces fichiers, donc le
   * format natif est la source la plus spécifique, et appliquer les deux
   * reviendrait à configurer deux fois (`docs/PRD-networkd.md` §2.2).
   */
  applyNetworkd(net: LinuxNetKernel): { applied: string[]; governed: Set<string> } {
    const plans = resolveNetworkdPlans(this.vfs, [...net.getPorts().keys()]);
    const applied: string[] = [];
    const pid = this.daemonPid('systemd-networkd');
    for (const diagnostic of networkdDiagnostics(this.vfs)) this.logMgr.logAt(diagnostic.priority <= 3 ? 'daemon.err' : 'daemon.warning', 'systemd-networkd', diagnostic.message, pid);
    for (const plan of plans.values()) {
      applied.push(...this.applyLinkPlan(net, plan));
    }
    if (plans.size > 0) this.writeResolvConf(net, [...plans.values()]);
    return { applied, governed: new Set(plans.keys()) };
  }

  private booting = false;
  private readonly awaitingCarrier = new Set<string>();

  whileBooting(run: () => void): void {
    this.awaitingCarrier.clear();
    this.booting = true;
    try {
      run();
    } finally {
      this.booting = false;
    }
  }

  gainedCarrier(net: LinuxNetKernel, iface: string): void {
    const port = net.getPorts().get(iface);
    if (port === undefined || !this.awaitingCarrier.delete(iface)) return;
    if (!this.keepsAddressTypedByHand(net, iface, port)) this.leaseInBackground(net, iface);
  }

  private startDhcpv4(net: LinuxNetKernel, iface: string, port: Port): void {
    if (!port.hasCarrier()) this.awaitingCarrier.add(iface);
    else if (!this.booting || !this.keepsAddressTypedByHand(net, iface, port)) this.leaseInBackground(net, iface);
  }

  private keepsAddressTypedByHand(net: LinuxNetKernel, iface: string, port: Port): boolean {
    return port.getIPAddress() !== null && net.getDhcpClient().getState(iface).lease === null;
  }

  private leaseInBackground(net: LinuxNetKernel, iface: string): void {
    const timeline = PathClock.detach();
    try {
      net.getDhcpClient().requestLease(iface, {});
    } finally {
      timeline.close();
    }
  }

  private applyLinkPlan(net: LinuxNetKernel, plan: NetworkdLinkPlan): string[] {
    const applied: string[] = [];
    const port = net.getPorts().get(plan.iface);
    if (!port) return applied;

    if (plan.macAddress) {
      port.setMAC(new MACAddress(plan.macAddress));
      applied.push(`${plan.iface}: MAC address set to ${plan.macAddress}`);
    }
    if (plan.mtu !== null && port.getMTU() !== plan.mtu) {
      port.setMTU(plan.mtu);
      applied.push(`${plan.iface}: MTU set to ${plan.mtu}`);
    }

    // `manual` et `down` disent explicitement de ne pas monter le lien ;
    // tout le reste le monte, ce qui est le défaut de systemd.
    if (plan.activationPolicy === 'down' || plan.activationPolicy === 'always-down') {
      net.setInterfaceAdmin(plan.iface, false);
      applied.push(`${plan.iface}: brought down by ActivationPolicy=${plan.activationPolicy}`);
    } else if (plan.activationPolicy !== 'manual' && !port.getIsUp()) {
      net.setInterfaceAdmin(plan.iface, true);
      applied.push(`${plan.iface}: brought up`);
    }

    for (const [index, cidr] of plan.addresses.entries()) {
      const [addr, prefix] = cidr.split('/');
      if (!addr || addr.includes(':')) continue;
      const mask = SubnetMask.fromCIDR(prefix ? Number(prefix) : 24);
      if (index === 0) net.configureInterface(plan.iface, new IPAddress(addr), mask);
      else net.addSecondaryInterfaceIP(plan.iface, new IPAddress(addr), mask);
      applied.push(`${plan.iface}: IPv4 address ${cidr}`);
    }

    if (plan.gateway) {
      net.setDefaultGateway(new IPAddress(plan.gateway));
      applied.push(`${plan.iface}: default gateway ${plan.gateway}`);
    }
    for (const route of plan.routes) {
      const [dest, prefix] = route.destination.split('/');
      if (!dest || !route.gateway || dest.includes(':')) continue;
      const mask = SubnetMask.fromCIDR(prefix ? Number(prefix) : 32);
      // Réappliquer la même configuration ne doit rien empiler : le noyau
      // refuse un doublon (`RTNETLINK answers: File exists`), et un
      // redémarrage du démon rejoue forcément le même plan.
      const already = net.getRoutingTable().some((r) =>
        r.network.toString() === dest
        && r.mask.toString() === mask.toString()
        && r.nextHop?.toString() === route.gateway);
      if (already) continue;
      net.addStaticRoute(new IPAddress(dest), mask, new IPAddress(route.gateway), route.metric ?? undefined);
      applied.push(`${plan.iface}: route ${route.destination} via ${route.gateway}`);
    }

    if (plan.dhcp === 'yes' || plan.dhcp === 'ipv4') {
      this.startDhcpv4(net, plan.iface, port);
      applied.push(`${plan.iface}: DHCPv4 client started`);
    }
    return applied;
  }

  private resolverContribution: { servers: readonly string[]; domains: readonly string[] } = { servers: [], domains: [] };

  /**
   * Les serveurs déclarés d'abord, ceux du bail ensuite — l'ordre de
   * systemd. Écrit en clair plutôt que via un stub 127.0.0.53 : le
   * résolveur du simulateur lit ce fichier directement, et pointer vers
   * un stub inexistant casserait toute résolution (`PRD-networkd` §7).
   * Le fichier n'appartient pas au démon : il y ajoute ses entrées, reprend
   * celles qu'il avait posées à l'application précédente, et retire les
   * serveurs d'un bail dont un lien refuse `UseDNS`.
   */
  private writeResolvConf(net: LinuxNetKernel, plans: readonly NetworkdLinkPlan[]): void {
    for (const plan of plans) net.declareResolverLink(plan.iface, { servers: plan.dns, domains: plan.domains, useDns: plan.useDns });
    if (resolvConfFollowsResolved(this.vfs)) return;
    const servers: string[] = [];
    const domains: string[] = [];
    const refused: string[] = [];
    for (const plan of plans) {
      for (const s of plan.dns) if (!servers.includes(s)) servers.push(s);
      for (const d of plan.domains) if (!domains.includes(d)) domains.push(d);
      const lease = net.getDhcpClient().getState(plan.iface)?.lease;
      for (const s of lease?.dnsServers ?? []) {
        if (!plan.useDns) refused.push(s);
        else if (!servers.includes(s)) servers.push(s);
      }
    }
    if (servers.length === 0 && domains.length === 0 && refused.length === 0) return;
    const previous = this.resolverContribution;
    let text = (this.vfs.readFile('/etc/resolv.conf') ?? '').split('\n').filter((line) => !NETWORKD_HEADER.includes(line)).join('\n');
    for (const s of [...previous.servers, ...refused]) text = removeNameserver(text, s);
    for (const d of previous.domains) text = removeSearchDomain(text, d);
    for (const d of domains) text = addSearchDomain(text, d);
    for (const s of servers) text = addNameserver(text, s);
    this.resolverContribution = { servers, domains };
    this.vfs.writeFile('/etc/resolv.conf', `${NETWORKD_HEADER.join('\n')}\n${text}`, 0, 0, 0o022);
  }

  /** Crée les périphériques virtuels déclarés par `.netdev`. */
  applyNetdevs(linkOps: {
    addDummy(name: string): string;
    addVlan(name: string, parent: string, vid: number): string;
    addVeth(name: string, peerName: string): string;
  } | undefined, existing: ReadonlySet<string>): string[] {
    if (!linkOps) return [];
    const applied: string[] = [];
    for (const dev of resolveNetdevs(this.vfs)) {
      if (existing.has(dev.name)) continue;
      // Seuls les trois types que le simulateur sait réellement créer :
      // annoncer bond ou bridge sans modèle serait un mensonge.
      if (dev.kind === 'dummy') linkOps.addDummy(dev.name);
      else if (dev.kind === 'vlan' && dev.vlanId !== null) {
        const parent = [...existing][0];
        if (!parent) continue;
        linkOps.addVlan(dev.name, parent, dev.vlanId);
      } else continue;
      applied.push(`${dev.name}: netdev of kind ${dev.kind} created from ${dev.path}`);
    }
    return applied;
  }

  applyNetplan(net: LinuxNetKernel, skip: ReadonlySet<string> = new Set()): { applied: string[]; warnings: string[]; failed: boolean } {
    const reading = this.readNetplanFiles();
    if (reading !== null && reading.errors.length > 0) return { applied: [], warnings: [...reading.errors], failed: true };
    const cfg = reading?.config ?? null;
    const plans: NetworkdLinkPlan[] = [];
    const applied: string[] = [];
    if (cfg) {
      const planned = new Set<string>();
      const ids = [...cfg.interfaces.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const id of ids) {
        const iface = cfg.interfaces.get(id)!;
        for (const name of this.netplanPorts(net, id, iface)) {
          if (skip.has(name) || planned.has(name)) continue;
          planned.add(name);
          plans.push(this.netplanPlan(name, iface, cfg.sources?.get(id) ?? NETPLAN_PATH));
        }
      }
    }
    for (const plan of plans) applied.push(...this.applyLinkPlan(net, plan));
    if (plans.length > 0) this.writeResolvConf(net, plans);
    const warnings = this.detectManagementConflicts(cfg);
    for (const w of warnings) this.logMgr.logDaemon('netplan', w);
    return { applied, warnings, failed: false };
  }

  tryNetplan(net: LinuxNetKernel): string {
    const cfg = this.readNetplan();
    if (!cfg) return 'Cannot find any netplan configuration.';
    const drift = this.computeDrift(net, cfg.interfaces);
    if (drift.length === 0) {
      return 'No configuration changes to apply.';
    }
    const lines = [
      'Warning: cannot apply new config: press ENTER before the timeout to accept the new configuration',
      '',
      ...drift.map(d => `  ${d.iface}: ${d.field} ${d.runtime || '(none)'} -> ${d.declared}`),
      '',
      'Configuration was not applied (dry-run).',
    ];
    return lines.join('\n');
  }

  ifup(net: LinuxNetKernel, ifaceName?: string, noAct = false): string {
    const configs = this.readInterfacesFile();
    if (!configs) return 'ifup: could not read /etc/network/interfaces';
    const targets = ifaceName ? [ifaceName] : [...configs.keys()];
    const lines: string[] = [];
    for (const name of targets) {
      const cfg = configs.get(name);
      if (!cfg) { lines.push(`ifup: unknown interface ${name}`); continue; }
      if (noAct) {
        lines.push(...this.describeDeclaredConfig(name, cfg));
        continue;
      }
      net.setInterfaceAdmin(name, true);
      const applied = this.applyDeclaredConfig(net, name, cfg);
      for (const line of applied) this.logMgr.logDaemon('ifup', line);
      lines.push(...applied);
    }
    return lines.length ? lines.join('\n') : '';
  }

  /** Dry-run (`--no-act`) equivalent of applyDeclaredConfig: validates and
   * describes what would happen, without touching interface state. */
  private describeDeclaredConfig(name: string, cfg: DeclaredInterfaceConfig): string[] {
    const described: string[] = [];
    if (cfg.method === 'static' && cfg.address) {
      described.push(`ifup: (dry-run) would set ${name} IPv4 address ${cfg.address}/${cfg.cidr ?? 24}`);
      if (cfg.gateway) described.push(`ifup: (dry-run) would set ${name} default gateway ${cfg.gateway}`);
    } else if (cfg.method === 'dhcp') {
      described.push(`ifup: (dry-run) would run dhclient on ${name}`);
    }
    if (cfg.mtu !== undefined) described.push(`ifup: (dry-run) would set ${name} MTU to ${cfg.mtu}`);
    if (described.length === 0) described.push(`ifup: (dry-run) ${name}: nothing to apply`);
    return described;
  }

  ifdown(net: LinuxNetKernel, ifaceName: string): string {
    const port = net.getPorts().get(ifaceName);
    if (!port) return `ifdown: unknown interface ${ifaceName}`;
    net.clearInterfaceIP(ifaceName);
    net.setInterfaceAdmin(ifaceName, false);
    this.logMgr.logDaemon('ifdown', `${ifaceName}: interface brought down and IPv4 config cleared`);
    return '';
  }

  computeDrift(net: LinuxNetKernel, declared: ReadonlyMap<string, DeclaredInterfaceConfig>): DriftEntry[] {
    const drift: DriftEntry[] = [];
    for (const [name, cfg] of declared) {
      const port = net.getPorts().get(name);
      if (!port) continue;
      if (cfg.method === 'static' && cfg.address) {
        const runtimeIp = port.getIPAddress()?.toString() ?? '';
        const runtimeCidr = port.getSubnetMask()?.toCIDR();
        const declaredAddr = `${cfg.address}/${cfg.cidr ?? 24}`;
        const runtimeAddr = runtimeIp ? `${runtimeIp}/${runtimeCidr}` : '';
        if (runtimeAddr !== declaredAddr) {
          drift.push({ iface: name, field: 'address', declared: declaredAddr, runtime: runtimeAddr });
        }
      }
      if (cfg.mtu !== undefined && port.getMTU() !== cfg.mtu) {
        drift.push({ iface: name, field: 'mtu', declared: String(cfg.mtu), runtime: String(port.getMTU()) });
      }
    }
    return drift;
  }

  isManagedByNetworkManager(_iface: string): boolean {
    const cfg = this.readNetplan();
    if (cfg?.renderer === 'NetworkManager') return true;
    const nmConf = this.vfs.readFile(NM_CONF_PATH) ?? '';
    const explicitlyUnmanaged = /\[ifupdown\][^[]*managed\s*=\s*false/is.test(nmConf);
    return !explicitlyUnmanaged;
  }

  private detectManagementConflicts(cfg: NetplanConfig | null): string[] {
    if (!cfg || cfg.renderer !== 'networkd') return [];
    const warnings: string[] = [];
    for (const [name] of cfg.interfaces) {
      if (this.isManagedByNetworkManager(name)) {
        warnings.push(`netplan apply: WARNING: ${name} is configured by networkd but is also managed by NetworkManager`);
      }
    }
    return warnings;
  }

  /** True si un `.network` retient ce lien — c'est networkd qui le gouverne. */
  isGovernedByNetworkd(iface: string): boolean {
    return matchNetworkFile(discoverNetworkdFiles(this.vfs), iface) !== null;
  }

  /** Fichiers networkd qui s'appliquent réellement à `iface` (§5 du PRD). */
  resolveNetworkdFiles(iface: string): { networkFile: string | null; linkFile: string | null } {
    const files = discoverNetworkdFiles(this.vfs);
    const network = matchNetworkFile(files, iface);
    const link = matchLinkFile(files, iface);
    return {
      // Netplan reste prioritaire quand il existe : c'est ce que fait
      // Ubuntu, et netplan génère justement ces fichiers-là.
      networkFile: network?.path ?? this.netplanFileFor(iface),
      linkFile: link?.path ?? null,
    };
  }

  /** `networkctl cat` / `networkctl edit`. */
  networkdFileAction(
    net: LinuxNetKernel,
    verb: 'cat' | 'edit',
    targets: readonly string[],
  ): { output: string; exitCode: number } {
    const files = discoverNetworkdFiles(this.vfs);
    const paths: string[] = [];
    if (targets.length === 0) {
      paths.push(...files.map((f) => f.path));
      paths.push(...this.netplanSources().map((source) => source.path));
    }
    for (const target of targets) {
      if (net.getPorts().has(target)) {
        const resolved = this.resolveNetworkdFiles(target);
        for (const p of [resolved.networkFile, resolved.linkFile]) if (p) paths.push(p);
        continue;
      }
      const byName = files.find((f) => f.basename === target || f.path === target);
      if (byName) { paths.push(byName.path); continue; }
      if (this.vfs.exists(target)) { paths.push(target); continue; }
      return { output: `Cannot find device or file '${target}'.`, exitCode: 1 };
    }

    const unique = [...new Set(paths)];
    if (unique.length === 0) {
      return { output: 'No network configuration files found.', exitCode: 1 };
    }
    if (verb === 'edit') {
      // L'édition passe par l'éditeur déjà simulé ; ici on se borne à
      // désigner le fichier, sans prétendre l'avoir ouvert.
      return { output: unique.map((p) => `Would edit ${p}`).join('\n'), exitCode: 0 };
    }
    const blocks = unique.map((p) => `# ${p}\n${this.vfs.readFile(p) ?? ''}`.trimEnd());
    return { output: blocks.join('\n\n'), exitCode: 0 };
  }

  /** `networkctl reconfigure <iface>` — réapplique le seul lien visé. */
  reconfigureInterface(net: LinuxNetKernel, iface: string): string[] {
    // Le fichier natif d'abord : c'est la source la plus spécifique, et
    // c'est celle que `networkctl reconfigure` relit sur un vrai système.
    const plan = resolveNetworkdPlans(this.vfs, [iface]).get(iface);
    if (plan) {
      return this.applyLinkPlan(net, plan);
    }
    const config = this.readNetplan();
    const declared = [...(config?.interfaces ?? [])].find(([id, cfg]) => cfg.method === 'static' && this.netplanPorts(net, id, cfg).includes(iface));
    if (!declared) return [];
    return this.applyLinkPlan(net, this.netplanPlan(iface, declared[1], config?.sources?.get(declared[0]) ?? NETPLAN_PATH));
  }

  /**
   * Table des étiquettes d'adresses de la RFC 3484, telle que systemd la
   * porte en dur : c'est une constante du protocole, pas un état.
   */
  addressLabelTable(): string {
    const rows: Array<[string, number]> = [
      ['::1/128', 0], ['::/0', 1], ['2002::/16', 2], ['::/96', 3],
      ['::ffff:0.0.0.0/96', 4], ['2001::/32', 5], ['fc00::/7', 13],
      ['::ffff:0.0.0.0/96', 4],
    ];
    const seen = new Set<string>();
    const lines = ['LABEL PREFIX/PREFIXLEN'];
    for (const [prefix, label] of rows) {
      const key = `${prefix}|${label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`${padToWidth(String(label), 5, 'right')} ${prefix}`);
    }
    return lines.join('\n');
  }

  networkctlStatus(net: LinuxNetKernel, ifaceName?: string): string {
    const cfg = this.readNetplan();
    const names = ifaceName ? [ifaceName] : [...net.getPorts().keys()];
    const blocks: string[] = [];
    for (const name of names) {
      const port = net.getPorts().get(name);
      if (!port) { blocks.push(`Unknown interface ${name}`); continue; }
      const declared = cfg?.interfaces.get(name);
      const state = port.getIsUp() && port.isConnected() ? 'routable (configured)' : 'off';
      const source = declared?.method === 'static' ? 'static' : 'DHCPv4';
      const managed = this.isManagedByNetworkManager(name);
      const lines = [
        `● ${name}`,
        `       Link File: /usr/lib/systemd/network/99-default.link`,
        `    Network File: ${this.netplanFileFor(name) ?? 'n/a'} (${cfg?.renderer ?? 'networkd'})`,
        `            Type: ether`,
        `           State: ${state}`,
        `  Address Source: ${source}`,
      ];
      if (cfg?.renderer === 'networkd' && managed) {
        lines.push('         Warning: also managed by NetworkManager (conflicting configuration)');
      }
      blocks.push(lines.join('\n'));
    }
    return blocks.join('\n\n');
  }

  nmcliDeviceStatus(net: LinuxNetKernel): string {
    const header = 'DEVICE  TYPE      STATE                   CONNECTION';
    const rows: string[] = [];
    for (const [name, port] of net.getPorts()) {
      const managed = this.isManagedByNetworkManager(name);
      let state: string;
      let connection: string;
      if (!managed) {
        state = 'unmanaged';
        connection = '--';
      } else if (port.getIsUp() && port.isConnected()) {
        state = 'connected';
        connection = name;
      } else {
        state = 'disconnected';
        connection = '--';
      }
      rows.push(`${padToWidth(name, 8)}ethernet  ${padToWidth(state, 24)}${connection}`);
    }
    return [header, ...rows].join('\n');
  }

  nmcliDeviceShow(net: LinuxNetKernel, ifaceName: string): string {
    const port = net.getPorts().get(ifaceName);
    if (!port) return `Error: Device '${ifaceName}' not found.`;
    const managed = this.isManagedByNetworkManager(ifaceName);
    const ip = port.getIPAddress();
    const mask = port.getSubnetMask();
    const lines = [
      `GENERAL.DEVICE:                        ${ifaceName}`,
      `GENERAL.TYPE:                          ethernet`,
      `GENERAL.HWADDR:                        ${port.getMAC().toString()}`,
      `GENERAL.MTU:                           ${port.getMTU()}`,
      `GENERAL.STATE:                         ${!managed ? 'unmanaged' : (port.getIsUp() && port.isConnected() ? '100 (connected)' : '20 (unavailable)')}`,
      `GENERAL.CONNECTION:                    ${managed && ip ? ifaceName : '--'}`,
    ];
    if (ip && mask) {
      lines.push(`IP4.ADDRESS[1]:                        ${ip.toString()}/${mask.toCIDR()}`);
    }
    return lines.join('\n');
  }
}
