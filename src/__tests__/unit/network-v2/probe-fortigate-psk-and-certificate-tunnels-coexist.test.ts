/*
 * Probe: on one FortiGate, each phase 1 authenticates by its OWN `authmethod`. Measured on lab 04 of the FortiGate book, reopened once
 * chapter 16 had added a certificate dial-up tunnel (VPN-Nomades) beside two pre-shared-key tunnels: the IKE engine held a single
 * certificate configuration for the whole box, so as soon as one tunnel signed, every other peer was asked for a certificate. The
 * site-to-site tunnel and the XAuth client never renegotiated ("establishing connection 'siege' failed", selectors 1/0). Nothing
 * showed it before the lab was reopened, because the SAs already up survived the new configuration.
 * The authentication is now carried by the crypto-map entry of the tunnel (`ikeAuthentication`), on both sides of the exchange.
 * Before the change 3 of 5 cases fell (git stash on src/network). The two witnesses, the same labs without a signing tunnel, pass
 * either way and prove the labs.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem } from '@/network/pki/pem';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { strongswanDialupLab, type } from '@/__tests__/support/strongswanDialupLab';
import { flat, issue } from '@/__tests__/unit/network-v2/firewall/_fortiCertificateLab';

beforeEach(() => restoreProductionDefaults());

async function addSigningTunnel(fgt: FortiGate): Promise<void> {
  const ca = CertificateAuthority.generate('CN = Siege Root CA', { now: Date.now() - 86_400_000 });
  const server = issue(ca, 'CN = 203.0.113.1');
  await type(fgt, [
    'config vpn certificate ca', 'edit "CA_Cert_1"', `set ca "${flat(certToPem(ca.rootCertificate))}"`, 'next', 'end',
    'config vpn certificate local', 'edit "FGT-VPN"', `set certificate "${server.certificate}"`,
    `set private-key "${server.privateKey}"`, 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN-CERT"', 'set type dynamic', 'set interface "port1"', 'set ike-version 2',
    'set authmethod signature', 'set certificate "FGT-VPN"', 'set peertype any', 'set net-device disable',
    'set proposal aes256-sha256', 'set dhgrp 14', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-CERT-P2"', 'set phase1name "VPN-CERT"', 'set proposal aes256-sha256', 'next', 'end',
  ]);
  expect(await fgt.executeCommand('show vpn ipsec phase1-interface VPN-CERT')).toContain('set certificate "FGT-VPN"');
}

async function site(name: string, own: string, peer: string, lan: string, remote: string): Promise<{ fgt: FortiGate; host: LinuxPC }> {
  const fgt = new FortiGate('firewall-fortinet', name, 0, 0);
  const host = new LinuxPC('linux-pc', `PC-${name}`, 0, 0);
  new Cable(`lan-${name}`).connect(host.getPort('eth0')!, fgt.getPort('port2')!);
  await type(host, [`sudo ip addr add ${lan}.10/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${lan}.1`]);
  await type(fgt, [
    'config system interface', 'edit port1', 'set mode static', `set ip ${own} 255.255.255.0`, 'set allowaccess ping', 'next',
    'edit port2', 'set mode static', `set ip ${lan}.1 255.255.255.0`, 'set allowaccess ping', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "SITE"', 'set interface "port1"', 'set ike-version 2', 'set peertype any',
    'set net-device disable', 'set proposal aes256-sha256', 'set dhgrp 14', `set remote-gw ${peer}`, 'set psksecret "CleDesSites2026!"', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "SITE-P2"', 'set phase1name "SITE"', 'set proposal aes256-sha256', 'set dhgrp 14',
    `set src-subnet ${lan}.0 255.255.255.0`, `set dst-subnet ${remote}.0 255.255.255.0`, 'next', 'end',
    'config router static', 'edit 1', `set dst ${remote}.0 255.255.255.0`, 'set device "SITE"', 'next', 'end',
    'config firewall policy',
    'edit 1', 'set name "out"', 'set srcintf "port2"', 'set dstintf "SITE"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'next',
    'edit 2', 'set name "in"', 'set srcintf "SITE"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end',
  ]);
  return { fgt, host };
}

async function twoSites(signingTunnel: boolean): Promise<{ first: LinuxPC; second: LinuxPC }> {
  const a = await site('A', '203.0.113.1', '203.0.113.2', '192.168.10', '10.50.0');
  if (signingTunnel) await addSigningTunnel(a.fgt);
  const b = await site('B', '203.0.113.2', '203.0.113.1', '10.50.0', '192.168.10');
  new Cable('wan').connect(a.fgt.getPort('port1')!, b.fgt.getPort('port1')!);
  return { first: a.host, second: b.host };
}

describe('pre-shared-key and certificate tunnels on one FortiGate', () => {
  it('witness: the XAuth client connects without a signing tunnel', async () => {
    const { laptop } = await strongswanDialupLab();
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain("connection 'siege' established successfully");
  });

  it('the XAuth client still connects, and reaches the LAN, beside a signing tunnel', async () => {
    const { fgt, laptop } = await strongswanDialupLab();
    await addSigningTunnel(fgt);
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain("connection 'siege' established successfully");
    expect(await laptop.executeCommand('ping -c 2 192.168.10.10')).toContain('2 received');
  });

  it('witness: two sites reach each other without a signing tunnel', async () => {
    const { first } = await twoSites(false);
    expect(await first.executeCommand('ping -c 3 -W 1 10.50.0.10')).toMatch(/[23] received/);
  });

  it('a site that also has a signing tunnel initiates its pre-shared-key tunnel', async () => {
    const { first } = await twoSites(true);
    expect(await first.executeCommand('ping -c 3 -W 1 10.50.0.10')).toMatch(/[23] received/);
  });

  it('a site that also has a signing tunnel answers a pre-shared-key peer', async () => {
    const { second } = await twoSites(true);
    expect(await second.executeCommand('ping -c 3 -W 1 192.168.10.10')).toMatch(/[23] received/);
  });
});
