import type { DeviceType } from '../../../../core/types';
import type { SshKeyAlgorithm } from '../../../../protocols/ssh/SshHostKey';
import { isCiscoAsaPbkdf2, verifyCiscoAsaPbkdf2 } from '@/crypto/passwords';
import { Firewall, type FirewallOptions, type ReplayRejection } from '../../Firewall';
import type { InterfaceConfig } from '../../l3/InterfaceTable';
import { AsaAccessPolicy } from './acl/AsaAccessPolicy';
import { ASA_PROFILE } from './AsaProfile';
import { AsaShell } from './AsaShell';
import { AsaRunningState, ASA_KEY_EXCHANGE_GROUPS, ASA_DEFAULT_DNS_GROUP } from './AsaRunningState';
import { ciscoSshIdentification } from '../../../../protocols/ssh/serverIdentification';

const ASA_HOST_KEY_ALGORITHMS = ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'];

export class AsaFirewall extends Firewall {
  private shellInstance?: AsaShell;
  private readonly state = new AsaRunningState();
  private replayShell?: AsaShell;
  private readonly accessRules = new AsaAccessPolicy({
    objects: () => this.getObjectStore(),
    schedules: () => this.getScheduleStore(),
    stores: () => ({ in: this.getPolicyStore(), out: this.getVdom().egressPolicy, 'control-plane': this.getLocalInPolicy() }),
    portOf: (nameif) => this.portNamed(nameif),
    interfaceAddress: (nameif) => {
      const port = this.portNamed(nameif);
      return port === undefined ? undefined : this.getInterfaceTable().get(port)?.ip;
    },
    applyBindings: ({ ingress, egress, everywhere }) => {
      this.setPolicyBindings(everywhere ? this.getInterfaceTable().names() : ingress, egress);
    },
  });

  constructor(
    deviceType: DeviceType = 'firewall-cisco', name = 'ASA', x = 0, y = 0,
    options: Omit<FirewallOptions, 'profile'> = {},
  ) {
    super(deviceType, name, x, y, { ...options, profile: ASA_PROFILE });
    this.getLoggingConfig().enabled = false;
    this.applySshAlgorithms();
    this.setAdminSecretMatcher((stored, typed) => (isCiscoAsaPbkdf2(stored) ? verifyCiscoAsaPbkdf2(typed, stored) : stored === typed));
  }

  accessPolicy(): AsaAccessPolicy { return this.accessRules; }

  portNamed(nameif: string): string | undefined { return this.getZoneTable().interfacesOf(nameif)[0]; }

  natNames(object: string): boolean {
    return this.getNatPolicy().ordered().some((rule) => rule.id === object
      || [rule.originalSource, rule.originalDestination, rule.sourceTranslation?.translatedAddress].some((names) => names?.includes(object) === true)
      || rule.destinationTranslation?.translatedAddress === object);
  }

  override configureInterface(name: string, config: InterfaceConfig): void {
    super.configureInterface(name, config);
    this.accessRules?.refresh();
  }

  protected override configurationLines(text: string): readonly string[] {
    return super.configurationLines(text).filter((line) => !/^(!|:|ASA Version |Cryptochecksum:)/.test(line));
  }

  override async replayConfig(text: string): Promise<ReplayRejection[]> {
    this.replayShell = new AsaShell(this);
    this.replayShell.openAtConfiguration();
    try {
      return await super.replayConfig(text);
    } finally {
      this.replayShell = undefined;
    }
  }

  protected override replayLine(line: string): Promise<string> {
    const shell = this.replayShell;
    if (shell === undefined) return super.replayLine(line);
    const output = shell.execute(line);
    return shell.takePendingAsync() ?? Promise.resolve(output);
  }

  runningState(): AsaRunningState { return this.state; }

  applySshAlgorithms(): void {
    const kex = this.state.sshKeyExchangeGroup === null ? null : ASA_KEY_EXCHANGE_GROUPS[this.state.sshKeyExchangeGroup];
    this.setSshAlgorithms({
      hostKey: ASA_HOST_KEY_ALGORITHMS,
      ...(kex === null ? {} : { kex: [kex] }),
      ...(this.state.sshEncryptionCustom.length > 0 ? { ciphers: this.state.sshEncryptionCustom } : {}),
      ...(this.state.sshIntegrityCustom.length > 0 ? { macs: this.state.sshIntegrityCustom } : {}),
    });
  }

  protected override managementSshHostKeyAlgorithm(): SshKeyAlgorithm { return 'ssh-rsa'; }

  protected override managementSshIdentification(): string {
    const version = this.state.sshVersion;
    if (version === 1) return 'SSH-1.5-Cisco-1.25';
    return ciscoSshIdentification(version ?? 0);
  }


  getShell(): AsaShell {
    if (!this.shellInstance) this.shellInstance = new AsaShell(this);
    return this.shellInstance;
  }

  protected override createManagementCli(user: string, origin: string): AsaShell {
    void origin;
    const shell = new AsaShell(this);
    if (this.getAdminAccount(user)?.profile === 'super_admin') shell.openAtPrivilegedExec();
    return shell;
  }

  protected override managementRunningConfig(): string {
    const shell = new AsaShell(this);
    shell.openAtPrivilegedExec();
    return shell.execute('show running-config');
  }

  executeCommand(command: string): Promise<string> {
    const shell = this.getShell();
    const output = shell.execute(command);
    return shell.takePendingAsync() ?? Promise.resolve(output);
  }

  getPrompt(): string {
    return this.getShell().getPrompt();
  }

  getBootSequence(): string {
    return [
      'Booting system, please wait...',
      '',
      `Cisco Adaptive Security Appliance Software Version ${ASA_PROFILE.defaultVersion}`,
      '',
      'Type help or \'?\' for a list of available commands.',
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
    return this.getShell().tabComplete(input);
  }

  applyDnsConfiguration(): void {
    const group = this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP);
    const reachable = (group?.servers ?? []).filter((server) => {
      const port = this.egressInterfaceOf(server);
      const nameif = port === undefined ? undefined : this.getZoneTable().zoneOf(port);
      return nameif !== undefined && this.state.dnsLookupInterfaces.has(nameif);
    });
    this.getDnsClient().applySettings({ primary: reachable[0] ?? '', secondary: reachable[1] ?? '', domain: group?.domain ?? '' });
  }

  addRoute(nameif: string, network: string, mask: string, gateway: string, metric: number): void {
    const port = this.getZoneTable().interfacesOf(nameif)[0];
    this.getVdom().routes.addStatic(network, mask, gateway, { iface: port, distance: metric });
  }

  removeRoute(network: string, mask: string, gateway: string): void {
    this.getVdom().routes.removeStatic(network, mask, gateway);
  }

  nameif(iface: string, zoneName: string, securityLevel: number): void {
    const zones = this.getZoneTable();
    const previous = zones.zoneOf(iface);
    if (previous !== undefined) zones.removeInterface(iface);

    if (!zones.has(zoneName)) zones.createZone(zoneName, { securityLevel });
    zones.assignInterface(zoneName, iface);
    this.accessRules.refresh();
  }

  withdrawNameif(iface: string): void {
    this.getZoneTable().removeInterface(iface);
    this.accessRules.refresh();
  }

  setSecurityLevel(iface: string, level: number): boolean {
    const zone = this.getZoneTable().zoneOf(iface);
    if (zone === undefined) return false;
    return this.getZoneTable().setSecurityLevel(zone, level).ok;
  }

  securityLevelOf(iface: string): number | undefined {
    const zone = this.getZoneTable().zoneOf(iface);
    return zone === undefined ? undefined : this.getZoneTable().getZone(zone)?.securityLevel;
  }

  getOSType(): string {
    return 'asa';
  }
}
