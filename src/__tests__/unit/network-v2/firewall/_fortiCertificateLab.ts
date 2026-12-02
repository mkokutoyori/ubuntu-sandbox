import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem, privateKeyToPem } from '@/network/pki/pem';

export interface Cmd { executeCommand(cmd: string): Promise<string> }

export const runOn = (d: Cmd, cmds: string[]) =>
  cmds.reduce(async (p, c) => { await p; await d.executeCommand(c); }, Promise.resolve<unknown>(undefined));

export function run(sh: FortiShell, ...lines: string[]): string {
  let last = '';
  for (const line of lines) last = sh.execute(line);
  return last;
}

export function flat(pem: string): string {
  return pem.replace(/\s+/g, ' ').trim();
}

export const NOW = Date.UTC(2026, 0, 1);

export interface Identity {
  certificate: string;
  privateKey: string;
}

export function issue(ca: CertificateAuthority, subject: string): Identity {
  const issued = ca.issueCertificate({
    subject,
    notBefore: NOW - 3600_000,
    notAfter: NOW + 365 * 24 * 3600_000,
  });
  return {
    certificate: flat(certToPem(issued.cert)),
    privateKey: flat(privateKeyToPem(issued.privateKey)),
  };
}

export interface Site {
  fw: FortiGate;
  sh: FortiShell;
  pc: LinuxPC;
}

export function site(name: string, lan: string, wan: string, at: number): Site {
  const fw = new FortiGate('firewall-fortinet', name, at, 0, { now: () => NOW });
  const sh = new FortiShell(fw);
  const pc = new LinuxPC('linux-pc', `PC-${name}`, at, 120);

  run(sh,
    'config system interface',
    'edit "port1"', 'set mode static',
    `set ip ${lan}.1 255.255.255.0`, 'set allowaccess ping', 'next',
    'edit "port2"', 'set mode static',
    `set ip ${wan} 255.255.255.0`, 'set allowaccess ping', 'next', 'end');

  return { fw, sh, pc };
}

export function installerCertificats(
  s: Site, local: Identity, autorite: string, localName: string,
): void {
  run(s.sh,
    'config vpn certificate ca',
    'edit "CA_Cert_1"', `set certificate "${autorite}"`, 'next', 'end',
    'config vpn certificate local',
    `edit "${localName}"`,
    `set certificate "${local.certificate}"`,
    `set private-key "${local.privateKey}"`,
    'next', 'end');
}

export function tunnel(
  s: Site, name: string, peer: string, localLan: string, remoteLan: string,
  auth: { method: 'psk' } | { method: 'signature'; certificate: string },
): void {
  run(s.sh,
    'config vpn ipsec phase1-interface',
    `edit "${name}"`,
    'set interface "port2"',
    'set ike-version 2',
    `set remote-gw ${peer}`,
    'set proposal aes256-sha256',
    'set dhgrp 14');

  if (auth.method === 'psk') run(s.sh, 'set psksecret "SecretPartage2026"');
  else run(s.sh, 'set authmethod signature', `set certificate "${auth.certificate}"`);

  run(s.sh, 'next', 'end',
    'config vpn ipsec phase2-interface',
    `edit "${name}-p2"`,
    `set phase1name "${name}"`,
    `set src-subnet ${localLan}.0 255.255.255.0`,
    `set dst-subnet ${remoteLan}.0 255.255.255.0`,
    'next', 'end',
    'config router static',
    'edit 1',
    `set dst ${remoteLan}.0 255.255.255.0`,
    `set device "${name}"`,
    'next', 'end',
    'config firewall policy',
    'edit 1',
    'set srcintf "port1"', `set dstintf "${name}"`,
    'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"',
    'next',
    'edit 2',
    `set srcintf "${name}"`, 'set dstintf "port1"',
    'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"',
    'next', 'end');
}

