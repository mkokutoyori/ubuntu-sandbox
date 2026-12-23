import type { DeviceType } from '../../../../core/types';
import { Firewall, type FirewallOptions } from '../../Firewall';
import { FORTIOS_PROFILE } from './FortiProfile';
import { FortiShell } from './FortiShell';
import { FortiConfigTree } from './runtime/FortiConfigTree';
import { schemaIndex } from './schema';
import { seedPredefinedConfig } from './schema/seedPredefined';
import { FortiAdminApp } from './admin/FortiAdminApp';
import type { AdminHttpApp } from '../../mgmt/AdminHttpServer';
import { daemonMemoryKib } from './diag/sysTopRenderer';
import { fortiGateSnmpIdentity } from './FortiSnmpObjects';
import { configLinesToReplay, FORTI_FIRMWARE, fortiFirmwareVersion, fortiVersionSuffix } from './FortiFirmware';
import type { FirewallSnmpIdentity } from '../../mgmt/FirewallSnmp';
import { sessionFamily } from '../../session/SessionFamily';
import { dhcpServerId } from '../../l3/FirewallDhcp';
import type { AdminAccessKind, AdminLoginFacts } from '../../mgmt/FirewallCliServer';
import { interfaceStatusDraft } from '../../logging/InterfaceStatusEvent';
import { adminAccessLog } from './log/trafficLog';

const FACTORY_ADMIN = 'admin';

export class FortiGate extends Firewall {
  private shellInstance?: FortiShell;
  private tree?: FortiConfigTree;
  private adminApp?: FortiAdminApp;

  protected override adminHttpApp(): AdminHttpApp {
    if (!this.adminApp) {
      this.adminApp = new FortiAdminApp({
        tree: () => this.configTree(),
        version: () => FORTIOS_PROFILE.defaultVersion,
        serial: () => this.serialNumber(),
        vdom: () => 'root',
        login: (user, password, source) => this.authenticateAdmin(user, password, source),
        apiKey: (token, source) => this.authenticateApiKey(token, source),
        mayRead: (profile, group) => this.getAccessMatrix().authorize(profile, group as never, 'read') !== 'absent',
        now: () => this.now(),
      });
    }
    return this.adminApp;
  }

  protected override logAdminAccess(kind: AdminAccessKind, facts: AdminLoginFacts): void {
    const account = this.getAccessMatrix().getAdmin(facts.username);
    this.getLogStore().append(adminAccessLog({
      now: this.now(),
      kind,
      user: facts.username,
      knownUser: account !== undefined,
      transport: facts.transport,
      source: facts.remote.ip,
      destination: facts.local.ip,
      profile: account?.profile,
    }));
  }

  protected override logInterfaceStatus(iface: string, up: boolean): void {
    this.getLogStore(this.vdomOfInterface(iface)).append(interfaceStatusDraft(this.now(), iface, up));
  }

  protected override snmpIdentity(): FirewallSnmpIdentity {
    return fortiGateSnmpIdentity({
      model: () => this.getProfile().model,
      firmwareVersion: () => fortiFirmwareVersion({
        version: FORTIOS_PROFILE.defaultVersion,
        build: FORTI_FIRMWARE.build,
        buildDate: FORTI_FIRMWARE.buildDate,
        versionSuffix: fortiVersionSuffix(FORTI_FIRMWARE),
      }),
      serialNumber: () => this.serialNumber(),
      hardwareAddress: () => this.getPorts()[0].getMAC(),
      managementVdomIndex: () => this.vdomIndex(this.managementVdom()),
      cpuUsagePercent: () => this.getSystemLoad().cpuUsagePercent(),
      memory: () => this.getSystemLoad().memory(),
      logDisk: () => {
        const disk = this.getProfile().logDisk;
        return disk === undefined ? null
          : { usedBytes: this.logDiskUsedBytes(), capacityBytes: disk.partitionBytes };
      },
      activeSessions: (family) => this.vdomNames().reduce((total, vdom) =>
        total + this.getSessionTable(vdom).view().all()
          .filter((session) => sessionFamily(session) === family).length, 0),
      setupRate: (minutes) => this.getSystemLoad().averageSetupRate(minutes),
      uptimeHundredths: () => Math.floor(this.getUptimeMs() / 10),
      serial: () => this.serialNumber(),
      dhcpLeaseUsage: () => this.getDhcp().leaseUsage().flatMap(({ scope, percent }) => {
        const serverId = dhcpServerId(scope);
        return serverId === null
          ? [] : [{ vdomIndex: this.vdomIndex(this.vdomOfInterface(scope.iface)), serverId, percent }];
      }),
    });
  }

  protected override interfaceDescription(name: string): string {
    const tree = this.configTree();
    const spec = tree.spec(['system', 'interface']);
    return spec === undefined ? '' : tree.table(spec).get(name)?.effective('description')[0] ?? '';
  }

  configTree(): FortiConfigTree {
    if (!this.tree) {
      this.tree = new FortiConfigTree(schemaIndex());
      this.tree.bindScope(() => this.activeVdomName());
      seedPredefinedConfig(this.tree);
    }
    return this.tree;
  }

  constructor(
    deviceType: DeviceType = 'firewall-fortinet', name = 'FortiGate', x = 0, y = 0,
    options: Omit<FirewallOptions, 'profile'> = {},
  ) {
    super(deviceType, name, x, y, { ...options, profile: FORTIOS_PROFILE });
    this.factoryHostname = name;
    this.getSystemLoad().addWorkload(() => ({
      usedBytes: daemonMemoryKib(this) * 1024, freeableBytes: 0,
    }));
    this.applyFactoryIdentity();
  }

  private readonly factoryHostname: string;


  applyFactoryIdentity(): void {
    this.applyDeviceName(this.factoryHostname);
    for (const existing of this.adminNames()) {
      if (existing !== FACTORY_ADMIN) this.getAccessMatrix().removeAdmin(existing);
    }
    this.applyAdminAccount({
      name: FACTORY_ADMIN, password: '', profile: 'super_admin',
      vdoms: ['root'], trustHosts: [],
    });
  }

  getShell(): FortiShell {
    if (!this.shellInstance) this.shellInstance = new FortiShell(this);
    return this.shellInstance;
  }

  protected override createManagementCli(user: string, origin: string): FortiShell {
    const shell = new FortiShell(this);
    shell.setAdminIdentity(user.length > 0 ? user : null);
    shell.setAdministrativeInterface(origin);
    return shell;
  }

  protected override runAutomationScript(accessProfile: string, lines: readonly string[]): string | null {
    if (accessProfile !== 'super_admin' && this.getAccessMatrix().getProfile(accessProfile) === undefined) return null;
    const shell = this.createManagementCli('', 'autod');
    shell.actAsAccessProfile(accessProfile);
    return lines.map(line => shell.execute(line)).filter(output => output !== '').join('\n');
  }

  protected override managementRunningConfig(): string {
    return new FortiShell(this).exportedConfiguration();
  }

  executeCommand(command: string): Promise<string> {
    const shell = this.getShell();
    const output = shell.execute(command);
    return shell.takePendingAsync() ?? Promise.resolve(output);
  }

  protected override configurationLines(text: string): readonly string[] {
    return configLinesToReplay(text);
  }

  protected override replayLine(line: string): Promise<string> {
    const shell = this.getShell();
    const output = shell.execute(line, false);
    return shell.takePendingAsync() ?? Promise.resolve(output);
  }

  getPrompt(): string {
    return this.getShell().getPrompt();
  }

  getBootSequence(): string {
    return [
      'FortiGate booting...',
      '',
      `FortiOS ${FORTIOS_PROFILE.defaultVersion}`,
      '',
      'System is starting...',
    ].join('\n');
  }

  getBanner(_type: string): string {
    return '';
  }

  cliHelp(inputBeforeQuestion: string): string {
    return this.getShell().help(inputBeforeQuestion).join('\n');
  }

  cliTabCandidates(input: string): string[] {
    return [...this.getShell().completions(input)];
  }

  cliTabComplete(input: string): string | null {
    const candidates = this.cliTabCandidates(input);
    return candidates.length === 1 ? candidates[0] : null;
  }

  getOSType(): string {
    return 'fortios';
  }
}
