import type { CommandSpec } from '../../CommandTable';

export interface ErrdisableHost {
  setDetection(keyword: string, enabled: boolean): string;
  setLinkFlapRecovery(enabled: boolean): string;
  showDetect(): string;
}

const KEYWORDS: ReadonlyArray<readonly [string, string]> = [
  ['all', 'Enable error detection for all error-disabled causes'],
  ['arp-inspection', 'Enable error detection for dynamic ARP inspection'],
  ['dhcp-rate-limit', 'Enable error detection for DHCP snooping'],
  ['dtp-flap', 'Enable error detection for DTP flapping'],
  ['gbic-invalid', 'Enable error detection for an invalid GBIC module'],
  ['inline-power', 'Enable error detection for the PoE error-disabled cause'],
  ['link-flap', 'Enable error detection for link-state flapping'],
  ['loopback', 'Enable error detection for detected loopbacks'],
  ['pagp-flap', 'Enable error detection for the PAgP flap error-disabled cause'],
  ['pppoe-ia-rate-limit', 'Enable error detection for the PPPoE Intermediate Agent rate-limit error-disabled cause'],
  ['sfp-config-mismatch', 'Enable error detection on an SFP configuration mismatch'],
];

const PER_VLAN: ReadonlyArray<readonly [string, string, string]> = [
  ['bpduguard', 'bpduguard', 'Enable per-VLAN error-disable for BPDU guard'],
  ['psp', 'psp', 'Enable error detection for protocol storm protection (PSP)'],
  ['security-violation', 'security-violation', 'Enable voice aware 802.1x security'],
];

export function errdisableFamily(host: () => ErrdisableHost): CommandSpec[] {
  const config = { modes: ['config'], minPrivilege: 15 };
  const specs: CommandSpec[] = [];
  for (const [keyword, description] of KEYWORDS) {
    specs.push({
      ...config, id: `errdisable-detect-${keyword}`, path: ['errdisable', 'detect', 'cause', keyword],
      description, undoDescription: description.replace('Enable', 'Disable'),
      run: () => host().setDetection(keyword, true),
      undo: () => host().setDetection(keyword, false),
    });
  }
  for (const [keyword, cause, description] of PER_VLAN) {
    specs.push({
      ...config, id: `errdisable-detect-${keyword}-vlan`, path: ['errdisable', 'detect', 'cause', keyword, 'shutdown', 'vlan'],
      description, undoDescription: description.replace('Enable', 'Disable'),
      run: () => host().setDetection(cause, true),
      undo: () => host().setDetection(cause, false),
    });
  }
  specs.push({
    ...config, id: 'errdisable-recovery-link-flap', path: ['errdisable', 'recovery', 'cause', 'link-flap'],
    description: 'Enable the timer to recover from the link-flap error-disabled state',
    undoDescription: 'Disable the timer to recover from the link-flap error-disabled state',
    run: () => host().setLinkFlapRecovery(true),
    undo: () => host().setLinkFlapRecovery(false),
  });
  specs.push({
    id: 'show-errdisable-detect', path: ['show', 'errdisable', 'detect'], modes: ['user', 'privileged'], minPrivilege: 1,
    description: 'Display error-disabled detection status', run: () => host().showDetect(),
  });
  return specs;
}
