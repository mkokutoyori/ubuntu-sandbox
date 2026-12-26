/**
 * The IPsec views of a Cisco IOS router in the layout of IOS, from the one IPSecEngine.
 *
 * Sources. official_docs/cisco/ios-security, Commands S to Z: `show crypto engine` (p. 235), `show crypto ikev2 sa` (p. 301),
 * `show crypto ikev2 session` (p. 304), `show crypto ipsec sa` (p. 319), `show crypto isakmp sa` (p. 345), `show crypto map
 * (IPsec)` (p. 354). Captures: networktocode/ntc-templates tests/cisco_ios/show_crypto_ipsec_sa_detail (per-SA block, PFS line,
 * detail counters) and CiscoTestAutomation/genieparser tests ShowCryptoIsakmpSaDetail, ShowCryptoIkev2Sa,
 * ShowCryptoIkev2SaDetail, ShowCryptoIkev2Session, ShowCryptoIpsecSaPeer, ShowCryptoMap.
 *
 * Not verbatim: the AES256 and SHA256 words of the engine table (the book only shows AES+SHA and SHA+3DES).
 *
 * Measured on the previous commit: 7 of the 8 cases fall (a literal `...` instead of the SA attributes, `Crypto ISAKMP SA towards`,
 * `IKEv2 SA Details for`, `show crypto session` answering for the engine table, no peer keyword, no session view). The one that
 * passes either way is the witness: the tunnel and its counters were already right.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { ciscoVrpIpsecLab, type CiscoVrpLab } from './_helpers/ciscoVrpIpsecLab';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function tunnel(ikeVersion: 1 | 2 = 1): Promise<CiscoVrpLab> {
  const lab = await ciscoVrpIpsecLab({ ikeVersion });
  expect(await lab.ciscoHost.executeCommand('ping -c 3 10.30.0.10')).toContain('3 received');
  return lab;
}

describe('IOS IPsec views', () => {
  it('witness: the tunnel really encrypts and the counters are those of the engine', async () => {
    const { cisco } = await tunnel();
    const out = await cisco.executeCommand('show crypto ipsec sa');
    expect(out).toContain('#pkts encaps: 3, #pkts encrypt: 3, #pkts digest: 3');
    expect(cisco._getIPSecEngineInternal()!.getIPSecSAs('203.0.113.2')[0].pktsEncaps).toBe(3);
  });

  it('show crypto ipsec sa prints the whole block of each SA and the six sections', async () => {
    const { cisco } = await tunnel();
    const out = await cisco.executeCommand('show crypto ipsec sa');
    expect(out).not.toMatch(/^\s*\.\.\.$/m);
    const block = (side: string) => new RegExp([
      `     ${side} esp sas:`, '      spi: 0x[0-9A-F]+\\(\\d+\\)', '        transform: esp-256-aes esp-sha256-hmac ,',
      '        in use settings =\\{Tunnel, \\}',
      '        conn id: (\\d+), flow_id: SW:\\1, sibling_flags 80000040, crypto map: CMAP',
      '        sa timing: remaining key lifetime \\(k/sec\\): \\(\\d+/3[56]\\d\\d\\)', '        IV size: 16 bytes',
      '        replay detection support: Y', '        Status: ACTIVE\\(ACTIVE\\)', '',
      `     ${side} ah sas:`, '', `     ${side} pcp sas:`,
    ].join('\\n'));
    expect(out).toMatch(block('inbound'));
    expect(out).toMatch(block('outbound'));
    expect(out).toContain('     PFS (Y/N): N, DH group: none');
    expect(out).toContain('   local  ident (addr/mask/prot/port): (10.20.0.0/255.255.255.0/0/0)');
  });

  it('peer and interface keep the matching SAs only', async () => {
    const { cisco } = await tunnel();
    for (const kept of ['peer 203.0.113.2', 'interface GigabitEthernet0/1', 'interface g0/1']) {
      expect(await cisco.executeCommand(`show crypto ipsec sa ${kept}`), kept).toContain('current_peer 203.0.113.2 port 500');
    }
    for (const other of ['peer 198.51.100.9', 'interface GigabitEthernet0/0']) {
      expect(await cisco.executeCommand(`show crypto ipsec sa ${other}`), other).not.toContain('current_peer');
    }
    expect(await cisco.executeCommand('show crypto ipsec sa peer zorglub')).toContain('Invalid input');
    expect(await cisco.executeCommand('show crypto ipsec sa peer 203.0.113.2 detail')).toContain('replay detection support: Y  replay window size: 64');
  });

  it('show crypto isakmp sa detail is the legend and one aligned row', async () => {
    const { cisco } = await tunnel();
    const lines = (await cisco.executeCommand('show crypto isakmp sa detail')).split('\n');
    expect(lines[0]).toBe('Codes: C - IKE configuration mode, D - Dead Peer Detection');
    const header = lines.find((line) => line.startsWith('C-id'))!;
    expect(header).toBe('C-id  Local           Remote          I-VRF  Status Encr Hash   Auth DH Lifetime Cap.');
    const row = lines[lines.indexOf(header) + 2];
    expect(row).toMatch(/^1001 +203\.0\.113\.1 +203\.0\.113\.2 +ACTIVE aes +sha256 psk +14 0[78]:\d\d:\d\d$/);
    for (const [title, value] of [['Remote ', '203.0.113.2'], ['Status', 'ACTIVE'], ['Hash', 'sha256'], ['DH', '14']]) {
      expect(row.startsWith(value, header.indexOf(title)), title).toBe(true);
    }
    expect(lines[lines.indexOf(header) + 3]).toBe('       Engine-id:Conn-id =  SW:1');
    expect(lines).toContain('IPv6 Crypto ISAKMP SA');
  });

  it('show crypto engine connections active counts each direction on its own row', async () => {
    const { cisco } = await tunnel();
    const out = await cisco.executeCommand('show crypto engine connections active');
    expect(out).toMatch(/^ +ID Interface +Type +Algorithm +Encrypt +Decrypt IP-Address$/m);
    expect(out).toMatch(/^ +1 Gi0\/1 +IPsec AES256\+SHA256 +0 +3 203\.0\.113\.1$/m);
    expect(out).toMatch(/^ +2 Gi0\/1 +IPsec AES256\+SHA256 +3 +0 203\.0\.113\.1$/m);
    expect(out).toMatch(/^ +1001 <none> +IKE +SHA256\+AES256 +0 +0 203\.0\.113\.1$/m);
  });

  it('show crypto map prints the rules of the list, the current peer and the scope asked', async () => {
    const { cisco } = await tunnel();
    const out = await cisco.executeCommand('show crypto map');
    for (const line of ['Crypto Map "CMAP" 10 ipsec-isakmp', '\tPeer = 203.0.113.2', '\tExtended IP access list VERS-VRP',
      '\t    access-list VERS-VRP permit ip 10.20.0.0 0.0.0.255 10.30.0.0 0.0.0.255', '\tCurrent peer: 203.0.113.2',
      '\tPFS (Y/N): N', '\t\tTS: { esp-aes 256 esp-sha256-hmac } ,', '\t\tGigabitEthernet0/1']) expect(out.split('\n')).toContain(line);
    expect(await cisco.executeCommand('show crypto map tag CMAP')).toBe(out);
    expect(await cisco.executeCommand('show crypto map interface GigabitEthernet0/1')).toBe(out);
    expect(await cisco.executeCommand('show crypto map tag AUTRE')).not.toContain('Crypto Map "');
    expect(await cisco.executeCommand('show crypto map interface GigabitEthernet0/0')).not.toContain('Crypto Map "');
  });

  it('show crypto ikev2 sa, and detailed', async () => {
    const { cisco } = await tunnel(2);
    const plain = await cisco.executeCommand('show crypto ikev2 sa');
    expect(plain).toContain('Tunnel-id Local                 Remote                fvrf/ivrf            Status');
    expect(plain).toMatch(/^1 {9}203\.0\.113\.1\/500 {7}203\.0\.113\.2\/500 {7}none\/none {12}READY/m);
    expect(plain).toContain('      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:14, Auth sign: PSK, Auth verify: PSK');
    const lifetime = cisco._getIPSecEngineInternal()!.ikev2SAFor('203.0.113.2')!.lifetime;
    expect(plain).toMatch(new RegExp(` {6}Life/Active Time: ${lifetime}/\\d+ sec`));
    expect(plain).not.toContain('Local spi');
    const detailed = await cisco.executeCommand('show crypto ikev2 sa detailed');
    expect(detailed).toMatch(/ {6}Local spi: [0-9A-F]{16} {7}Remote spi: [0-9A-F]{16}/);
    for (const line of ['      Status Description: Negotiation done', '      Local id: 203.0.113.1', '      Remote id: 203.0.113.2',
      '      Initiator of SA : Yes']) expect(detailed.split('\n')).toContain(line);
  });

  it('show crypto ikev2 session carries the child SA of the engine', async () => {
    const { cisco } = await tunnel(2);
    const out = await cisco.executeCommand('show crypto ikev2 session');
    expect(out).toContain('Session-id:1, Status:UP-ACTIVE, IKE count:1, CHILD count:1');
    expect(out).toContain('Child sa: local selector  10.20.0.0/0 - 10.20.0.255/65535');
    expect(out).toContain('          remote selector 10.30.0.0/0 - 10.30.0.255/65535');
    const [sa] = cisco._getIPSecEngineInternal()!.getIPSecSAs('203.0.113.2');
    const hex = (spi: number) => `0x${spi.toString(16).toUpperCase()}`;
    expect(out).toContain(`ESP spi in/out: ${hex(sa.spiIn)}/${hex(sa.spiOut)}`);
    expect(out).not.toContain('esp_hmac');
    expect(await cisco.executeCommand('show crypto ikev2 session detailed'))
      .toContain('          Encr: AES-CBC, keysize: 256, esp_hmac: SHA256');
  });
});
