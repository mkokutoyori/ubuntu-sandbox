/**
 * The IPsec views of a Huawei AR router, in the VRP layout and from the one IPSecEngine.
 *
 * Sources. Huawei's own AR troubleshooting pages (info.support.huawei.com/network/ptmngsys/Web/tsrev_ar/en/content/ar/,
 * 01_edesk_ipsec_tunnel_cannot_establish pages 002 to 007 and 24_edesk_ipsec_tunnel_establish pages 001 to 005) carry verbatim
 * outputs of `display ike sa`, `display ike proposal`, `display ike peer verbose`, `display ike error-info`,
 * `display ipsec proposal`, `display ipsec policy name`, `display ipsec policy brief`, `display ipsec sa` and
 * `display ipsec interface brief`. The firewall sibling (tsrev_security, 45_edesk_IPSEC_VPN_tunnel_instability_edesk pages 001
 * and 004) carries `display ike peer brief` and `display ike sa verbose`. `undo version 1|2`, `ike peer NAME v1|v2` (before
 * V200R008) and the reset forms come from excerpts of the AR V200R009 command reference (EDOC1000174046, EDOC1000177810).
 *
 * Not verbatim: the labels of `display ipsec statistics` and the columns of `display ipsec sa brief` are quoted from excerpts
 * (EDOC1000079719, EDOC1100008283); their indentation and column widths are ours.
 *
 * Measured on the previous commit: 17 of the 18 cases fall (the views printed IOS text or an invented table, `version` was unknown, and
 * the configuration lost the ACL, PFS, the IKE proposal of the peer, the lifetimes and the AES key size). The one that passes
 * either way is the witness: the Cisco to Huawei tunnel already encrypted.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { ciscoVrpIpsecLab, type CiscoVrpLab, type CiscoVrpOptions } from './_helpers/ciscoVrpIpsecLab';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function tunnel(options: CiscoVrpOptions = {}): Promise<CiscoVrpLab> {
  const lab = await ciscoVrpIpsecLab(options);
  expect(await lab.vrpHost.executeCommand('ping -c 3 10.20.0.10')).toContain('3 received');
  return lab;
}

const CISCO_TEXT = /Crypto|ISAKMP SA|Transform set|QM_IDLE|Tunnel-id/;

describe('Huawei AR IPsec views', () => {
  it('witness: the mixed tunnel really encrypts', async () => {
    const { vrp } = await tunnel();
    const [sa] = vrp._getIPSecEngineInternal()!.getIPSecSAs('203.0.113.1');
    expect(sa.pktsEncaps).toBe(3);
    expect(sa.pktsDecaps).toBe(3);
  });

  it('display ike sa lists phase 2 then phase 1 and describes the flags', async () => {
    const { vrp } = await tunnel();
    const lines = (await vrp.executeCommand('display ike sa')).split('\n');
    expect(lines[0]).toBe('IKE SA information :');
    expect(lines[1]).toBe('    Conn-ID       Peer            VPN   Flag(s)   Phase   RemoteType  RemoteID');
    expect(lines[2]).toBe(`  ${'-'.repeat(82)}`);
    expect(lines[3]).toMatch(/^ {4}\d+ +203\.0\.113\.1:500 +RD\|ST\|A +v1:2 +IP +203\.0\.113\.1$/);
    expect(lines[4]).toMatch(/^ {4}\d+ +203\.0\.113\.1:500 +RD\|ST\|A +v1:1 +IP +203\.0\.113\.1$/);
    expect(lines[3].indexOf('v1:2')).toBe(lines[1].indexOf('Phase'));
    expect(lines[3].lastIndexOf('203.0.113.1')).toBe(lines[1].indexOf('RemoteID'));
    expect(lines[6]).toBe('   Number of IKE SA : 2');
    expect(lines).toContain('  M--ACTIVE   S--STANDBY   A--ALONE  NEG--NEGOTIATING');
  });

  it('the remote filter keeps that peer only', async () => {
    const { vrp } = await tunnel();
    expect(await vrp.executeCommand('display ike sa remote 203.0.113.1')).toContain('Number of IKE SA : 2');
    expect(await vrp.executeCommand('display ike sa remote 9.9.9.9')).toContain('Number of IKE SA : 0');
    expect(await vrp.executeCommand('display ike sa remote zorglub')).toContain('Error: Wrong parameter');
  });

  it('display ike sa verbose details the phase 1 SA', async () => {
    const { vrp } = await tunnel();
    const out = await vrp.executeCommand('display ike sa verbose remote 203.0.113.1');
    for (const line of ['Ike Sa phase   : 1', 'IKE Peer Name  : CISCO', 'Version        : v1', 'Local Address           : 203.0.113.2',
      'Remote Address          : 203.0.113.1', 'Encryption Algorithm    : AES-256', 'Authentication Algorithm: SHA2-256',
      'Authentication Method   : Pre-Shared key', 'Flags                   : RD|ST|A']) expect(out.split('\n')).toContain(line);
    expect(Number(/Remaining Duration {6}: (\d+)/.exec(out)![1])).toBeGreaterThan(28700);
  });

  it('display ipsec sa counts what the engine counted, both directions apart', async () => {
    const { vrp, cisco } = await tunnel();
    const out = await vrp.executeCommand('display ipsec sa');
    const lines = out.split('\n');
    expect(lines.slice(0, 4)).toEqual(['ipsec sa information:', '='.repeat(31), 'Interface: GigabitEthernet0/0/0', '='.repeat(31)]);
    for (const line of ['  IPSec policy name: "POL"', '  Sequence number  : 10', '  Acl group        : 3000', '  Acl rule         : 5',
      '  Mode             : ISAKMP', '    Encapsulation mode: Tunnel', '    Tunnel local      : 203.0.113.2:500',
      '    Tunnel remote     : 203.0.113.1:500', '    Flow source       : 10.30.0.0/255.255.255.0 0/0',
      '    Flow destination  : 10.20.0.0/255.255.255.0 0/0', '      Proposal: ESP-ENCRYPT-AES-256 SHA2-256-128',
      '      Outpacket encap count : 3', '      Inpacket decap count  : 3', '      Anti-replay : Enable']) expect(lines).toContain(line);
    const outbound = /Outbound ESP SAs\]\n {6}SPI: (\d+) \(0x([0-9a-f]+)\)/.exec(out)!;
    expect(Number(outbound[1])).toBe(parseInt(outbound[2], 16));
    expect(await cisco.executeCommand('show crypto ipsec sa')).toMatch(new RegExp(`inbound esp sas:\\n +spi: 0x${outbound[2].toUpperCase()}\\(`));
  });

  it('brief and statistics read the same SAs', async () => {
    const { vrp } = await tunnel();
    const brief = await vrp.executeCommand('display ipsec sa brief');
    expect(brief).toContain('Number of IPSec SA: 2');
    expect(brief).toContain('E:AES-256 A:SHA2_256_128');
    const statistics = await vrp.executeCommand('display ipsec statistics esp');
    expect(statistics).toContain('input/output security packets: 3/3');
    expect(statistics).toContain('input/output dropped security packets: 0/0');
    expect(await vrp.executeCommand('display ipsec statistics ah')).toContain('input/output security packets: 0/0');
  });

  it('display ike proposal, with and without number', async () => {
    const { vrp } = await ciscoVrpIpsecLab();
    await vrp.executeCommand('system-view'); await vrp.executeCommand('ike proposal 20'); await vrp.executeCommand('return');
    expect(await vrp.executeCommand('display ike proposal')).toContain('Number of IKE Proposals: 2');
    expect((await vrp.executeCommand('display ike proposal number 10')).split('\n')).toEqual([
      'Number of IKE Proposals: 1', '', '-'.repeat(43), ' IKE Proposal: 10',
      '  Authentication method      : pre-shared', '  Authentication algorithm   : SHA2-256',
      '  Encryption algorithm       : AES-CBC-256', '  DH group                   : MODP-2048',
      '  SA duration                : 28800', '  PRF                        : PRF-HMAC-SHA2-256', '-'.repeat(43),
    ]);
  });

  it('display ipsec proposal, policy, policy brief and interface brief', async () => {
    const { vrp } = await ciscoVrpIpsecLab({ vrpPolicyLines: ['pfs dh-group14'] });
    expect((await vrp.executeCommand('display ipsec proposal name P-AES')).trim().split('\n')).toEqual([
      'Number of proposals: 1', '', 'IPSec proposal name: P-AES', ' Encapsulation mode: Tunnel', ' Transform         : esp-new',
      ' ESP protocol      : Authentication SHA2-HMAC-256', '                     Encryption     AES-256',
    ]);
    const policy = (await vrp.executeCommand('display ipsec policy name POL')).split('\n');
    for (const line of ['IPSec policy group: "POL"', 'Using interface: GigabitEthernet0/0/0', '    Security data flow: 3000',
      '    Peer name    :  CISCO', '    Perfect forward secrecy: DH group 14', '    Proposal name:  P-AES',
      '    IPSec SA local duration(traffic based): 1843200 kilobytes']) expect(policy).toContain(line);
    expect(await vrp.executeCommand('display ipsec policy name NOPE')).toBe('');
    expect((await vrp.executeCommand('display ipsec policy brief')).split('\n').at(-1)).toMatch(/^POL-10 +isakmp +3000 CISCO$/);
    expect(await vrp.executeCommand('display ipsec interface brief')).toContain('  Using interface     : GigabitEthernet0/0/0');
  });

  it('display ike peer never shows the key in clear when it was typed as a cipher', async () => {
    const { vrp } = await ciscoVrpIpsecLab();
    const lines = (await vrp.executeCommand('display ike peer name CISCO verbose')).split('\n');
    for (const line of ['   Peer name                  : CISCO', '   IKE version                : Version one',
      '   Proposal                   : 10', '   Local ID type              : IP',
      '   Peer IP address            : 203.0.113.1']) expect(lines).toContain(line);
    expect(lines.join('\n')).not.toContain('Farine2026!');
    expect((await vrp.executeCommand('display ike peer brief')).split('\n').at(-1)).toMatch(/^CISCO +v1 +main +10 +IP +203\.0\.113\.1$/);
  });

  it('a wrong key is an authentication failure in display ike error-info', async () => {
    const lab = await ciscoVrpIpsecLab({ vrpKey: 'Autre2026!' });
    expect(await lab.ciscoHost.executeCommand('ping -c 1 -W 1 10.30.0.10')).toContain('0 received');
    const out = await lab.vrp.executeCommand('display ike error-info');
    expect(out).toContain(' current info Num :1');
    expect(out).toMatch(/203\.0\.113\.1 +500 +authentication fail +v1 +\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/);
  });

  it('no view of the tunnel speaks Cisco', async () => {
    const { vrp } = await tunnel();
    for (const view of ['display ike sa', 'display ike sa verbose', 'display ike proposal', 'display ike peer', 'display ipsec sa',
      'display ipsec sa brief', 'display ipsec proposal', 'display ipsec policy', 'display ipsec statistics',
      'display ipsec interface brief', 'display ike v2 sa']) {
      const out = await vrp.executeCommand(view);
      expect(out.length, view).toBeGreaterThan(20);
      expect(out, view).not.toMatch(CISCO_TEXT);
    }
  });
});

describe('Huawei AR IKE versions', () => {
  it('undo version 1 negotiates IKEv2 from the same ike proposal', async () => {
    const { vrp, cisco } = await tunnel({ ikeVersion: 2 });
    expect(vrp._getIPSecEngineInternal()!.ikev2SAFor('203.0.113.1')).toBeDefined();
    expect(await vrp.executeCommand('display ike sa')).toMatch(/v2:2[\s\S]*v2:1/);
    expect(await vrp.executeCommand('display ike sa verbose')).toMatch(/Intiator Cookie {9}: 0x[0-9a-f]{16}\nResponder Cookie {8}: 0x[0-9a-f]{16}/);
    expect(await cisco.executeCommand('show crypto ikev2 sa')).toContain('203.0.113.2/500');
  });

  it('undo version 2 refuses an IKEv2 initiator, which the default accepts', async () => {
    const refused = await ciscoVrpIpsecLab({ ikeVersion: 2, vrpPeerLines: ['undo version 2'] });
    expect(await refused.ciscoHost.executeCommand('ping -c 1 -W 1 10.30.0.10')).toContain('0 received');
    const accepted = await ciscoVrpIpsecLab({ ikeVersion: 2, vrpPeerLines: [] });
    expect(await accepted.ciscoHost.executeCommand('ping -c 1 10.30.0.10')).toContain('1 received');
  });

  it('version 2 restores the version, and the last one cannot be removed', async () => {
    const r = new HuaweiRouter('R');
    for (const line of ['system-view', 'ike peer P v1']) await r.executeCommand(line);
    expect(await r.executeCommand('display this')).toContain(' undo version 2');
    expect(await r.executeCommand('undo version 1')).toContain('Error');
    await r.executeCommand('version 2');
    expect(await r.executeCommand('display this')).not.toContain('version');
    expect(await r.executeCommand('version 3')).toContain('Error: Wrong parameter');
  });

  it('ike local-name is the identity an fqdn peer sends', async () => {
    const { vrp } = await ciscoVrpIpsecLab({ vrpPeerLines: ['undo version 2', 'local-id-type fqdn'] });
    for (const line of ['system-view', 'ike local-name agence.treval.example', 'return']) await vrp.executeCommand(line);
    const entry = vrp._getIPSecEngineInternal()!.getOrCreateCryptoMapEntry('POL', 10);
    expect(entry.localIdentity).toBe('agence.treval.example');
    expect(await vrp.executeCommand('display current-configuration')).toContain('ike local-name agence.treval.example');
  });
});

describe('Huawei AR IPsec configuration', () => {
  it('the current-configuration replayed on a blank router gives the same configuration', async () => {
    const { vrp } = await ciscoVrpIpsecLab({
      vrpPeerLines: ['undo version 2', 'exchange-mode main'], vrpPolicyLines: ['pfs dh-group14', 'sa duration time-based 1800'],
    });
    const sections = (config: string): string[] => config.split('#\n').filter((block) => /^(ike|ipsec) /.test(block));
    const original = sections(await vrp.executeCommand('display current-configuration'));
    expect(original.join('')).toContain(' sa duration 28800');
    expect(original.join('')).toContain(' security acl 3000');
    expect(original.join('')).toContain(' esp encryption-algorithm aes-256');
    const copy = new HuaweiRouter('COPY');
    await copy.executeCommand('system-view');
    for (const block of original) {
      for (const line of block.trimEnd().split('\n')) expect(await copy.executeCommand(line.trim()), line).toBe('');
      await copy.executeCommand('quit');
    }
    await copy.executeCommand('return');
    expect(sections(await copy.executeCommand('display current-configuration'))).toEqual(original);
  });

  it('display this in the four views prints that block only', async () => {
    const { vrp } = await ciscoVrpIpsecLab();
    for (const [enter, header] of [['ike proposal 10', 'ike proposal 10'], ['ike peer CISCO', 'ike peer CISCO'],
      ['ipsec proposal P-AES', 'ipsec proposal P-AES'], ['ipsec policy POL 10 isakmp', 'ipsec policy POL 10 isakmp']]) {
      await vrp.executeCommand('system-view');
      await vrp.executeCommand(enter);
      const out = await vrp.executeCommand('display this');
      expect(out).toContain(header);
      expect(out).not.toContain('sysname');
      await vrp.executeCommand('return');
    }
  });

  it('reset ipsec sa keeps the IKE SA, reset ike sa removes both, and both are silent', async () => {
    const { vrp } = await tunnel();
    const ikeRows = async () => Number(/Number of IKE SA : (\d+)/.exec(await vrp.executeCommand('display ike sa'))![1]);
    expect(await vrp.executeCommand('reset ipsec sa remote 203.0.113.1')).not.toContain('Info');
    expect(await ikeRows()).toBe(1);
    const connId = /^ {4}(\d+)/m.exec(await vrp.executeCommand('display ike sa'))![1];
    expect(await vrp.executeCommand('reset ike sa conn-id 424242')).toBe('');
    expect(await ikeRows()).toBe(1);
    await vrp.executeCommand(`reset ike sa conn-id ${connId}`);
    expect(await ikeRows()).toBe(0);
  });
});
