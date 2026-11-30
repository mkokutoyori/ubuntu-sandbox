export type RaGuardDeviceRole = 'host' | 'monitor' | 'router';

export interface RaGuardPolicy {
  readonly name: string;
  deviceRole: RaGuardDeviceRole;
  trustedPort: boolean;
}

export type RaGuardVlanScope =
  | { readonly kind: 'all' }
  | { readonly kind: 'none' }
  | { readonly kind: 'only'; readonly vlans: ReadonlySet<number> }
  | { readonly kind: 'except'; readonly vlans: ReadonlySet<number> };

export interface RaGuardAttachment {
  readonly port: string;
  readonly policy: string | null;
  scope: RaGuardVlanScope;
}

export class RaGuardService {
  private readonly policies = new Map<string, RaGuardPolicy>();
  private readonly attachments = new Map<string, RaGuardAttachment>();
  private raDropped = 0;

  ensurePolicy(name: string): RaGuardPolicy {
    let policy = this.policies.get(name);
    if (!policy) {
      policy = { name, deviceRole: 'host', trustedPort: false };
      this.policies.set(name, policy);
    }
    return policy;
  }

  removePolicy(name: string): void {
    this.policies.delete(name);
    for (const [port, attachment] of this.attachments) if (attachment.policy === name) this.attachments.delete(port);
  }

  getPolicy(name: string): RaGuardPolicy | undefined {
    return this.policies.get(name);
  }

  attach(port: string, policy: string | null, scope: RaGuardVlanScope): void {
    this.attachments.set(port, { port, policy, scope });
  }

  detach(port: string): void {
    this.attachments.delete(port);
  }

  getAttachment(port: string): RaGuardAttachment | undefined {
    return this.attachments.get(port);
  }

  attachmentsOf(policy: string | null): RaGuardAttachment[] {
    return [...this.attachments.values()].filter(a => a.policy === policy);
  }

  mergeScope(port: string, change: 'add' | 'remove', vlans: readonly number[]): RaGuardVlanScope {
    const current = this.attachments.get(port)?.scope ?? { kind: 'none' };
    const set = new Set(current.kind === 'only' ? current.vlans : []);
    for (const vlan of vlans) {
      if (change === 'add') set.add(vlan);
      else set.delete(vlan);
    }
    return { kind: 'only', vlans: set };
  }

  inspects(port: string, vlan: number): boolean {
    const attachment = this.attachments.get(port);
    if (!attachment) return false;
    const scope = attachment.scope;
    switch (scope.kind) {
      case 'all': return true;
      case 'none': return false;
      case 'only': return scope.vlans.has(vlan);
      case 'except': return !scope.vlans.has(vlan);
    }
  }

  blocksRouterAdvertisement(port: string, vlan: number): boolean {
    if (!this.inspects(port, vlan)) return false;
    const attachment = this.attachments.get(port)!;
    const policy = attachment.policy === null ? undefined : this.policies.get(attachment.policy);
    if (policy?.trustedPort) return false;
    const role: RaGuardDeviceRole = policy?.deviceRole ?? 'host';
    return role !== 'router';
  }

  noteDropped(): void {
    this.raDropped++;
  }

  droppedCount(): number {
    return this.raDropped;
  }

  scopeText(scope: RaGuardVlanScope): string {
    switch (scope.kind) {
      case 'all': return 'vlan all';
      case 'none': return 'vlan none';
      case 'only': return `vlan ${[...scope.vlans].sort((a, b) => a - b).join(',')}`;
      case 'except': return `vlan except ${[...scope.vlans].sort((a, b) => a - b).join(',')}`;
    }
  }

  renderPolicy(name: string, shortInterface: (port: string) => string): string {
    const policy = this.policies.get(name);
    if (!policy) return '';
    const lines = [`Policy ${name} configuration:`, `  device-role ${policy.deviceRole}`];
    if (policy.trustedPort) lines.push('  trusted-port');
    lines.push('Policy applied on the following interfaces:');
    for (const attachment of this.attachmentsOf(name)) {
      lines.push(`  ${shortInterface(attachment.port).padEnd(12)} ${this.scopeText(attachment.scope)}`);
    }
    return lines.join('\n');
  }

  policyNames(): string[] {
    return [...this.policies.keys()];
  }
}
