/*
 * charon (strongSwan 5.9.5, Ubuntu 22.04) en passerelle : repondeur, pieges, reserves d'adresses, cles
 * publiques, renouvellement et detection de pair mort.
 *
 * Mesure de depart : une offre IKE recue sur 500 restait sans reponse, un second `ipsec up` effacait les
 * politiques des autres connexions, le trafic de transit n'etait jamais chiffre, et `leftauth=pubkey`
 * s'arretait sur « no private key found ».
 *
 * L'AUTORITE : le source de strongSwan 5.9.5 : sa/ikev2/tasks/ike_init.c, ike_auth.c, child_create.c,
 * child_delete.c, sa/ikev1/tasks/aggressive_mode.c, main_mode.c, quick_delete.c, authenticators
 * psk_authenticator.c et pubkey_authenticator.c, sa/trap_manager.c, kernel/kernel_interface.c (reqid),
 * plugins/kernel_netlink/kernel_netlink_ipsec.c (priorites, drapeaux, modeles), attributes/mem_pool.c,
 * plugins/stroke/stroke_list.c, certificate_printer.c.
 *
 * Discrimination (sources de mandeng d97b61ad4, avant le repondeur) : les 20 cas tombent, tous montent un tunnel entre
 * deux passerelles strongSwan, ce qu'aucune ne savait accepter. Les temoins sont internes a chaque cas : la
 * cle juste monte la ou la fausse est refusee, le mode principal la ou l'agressif est refuse.
 * « each direction has its own ... keys » : mesure a part, sources au commit b06d0c6a8, les 2 cas tombent (une
 * seule cle pour les deux sens ; RFC 2409 5.5 : le KEYMAT depend du SPI, RFC 7296 2.17 : un jeu par sens).
 * « IKEv2 lists of subnets » et « a second ipsec up » : sources au commit 712f79523, les 3 cas tombent (premiere paire
 * seule, seconde CHILD_SA a la place de la premiere).
 * « a child deleted by the peer » publie lui-meme les deux evenements du moteur dans l'ordre d'un pair
 * IKEv1 (un DELETE par CHILD_SA, puis celui de l'IKE_SA) : c'est le contrat entre le moteur et charon.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { charonLog, isEsp, linuxGatewayLab, simulatedClock, strongswan, type, typeOnClock, type LinuxGatewayLab } from '../../support/linuxGatewayLab';

const SUITE = ['ike=aes256-sha256-modp2048!', 'esp=aes256-sha256-modp2048!'];
const WEST = { left: '198.51.100.1', leftsubnet: '10.1.0.0/24', right: '198.51.100.2', rightsubnet: '10.2.0.0/24' };
const EAST = { left: '198.51.100.2', leftsubnet: '10.2.0.0/24', right: '198.51.100.1', rightsubnet: '10.1.0.0/24' };
const SECRET = '198.51.100.1 198.51.100.2 : PSK "Seigle2026!"';

const conn = (name: string, ends: Readonly<Record<string, string>>, options: readonly string[]): string[] =>
  [`conn ${name}`, ...Object.entries(ends).map(([key, value]) => `  ${key}=${value}`), ...options.map(option => `  ${option}`)];
const site = (ends: Readonly<Record<string, string>>, ...options: string[]): string[] =>
  conn('site', ends, ['keyexchange=ikev2', 'authby=secret', ...SUITE, ...options]);

let clock: VirtualTimeScheduler;
let lab: LinuxGatewayLab;
const on = (device: LinuxServer, command: string): Promise<string> => typeOnClock(clock, device, command);

beforeEach(async () => {
  clock = simulatedClock();
  lab = await linuxGatewayLab();
});

describe('charon answers a peer', () => {
  it('auto=add responds, logs the responder lines, and the hosts behind both gateways talk through ESP', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=add'), [SECRET]);
    const up = (await on(lab.westGateway, 'sudo ipsec up site')).split('\n');
    expect(up.slice(0, 6)).toEqual([
      'initiating IKE_SA site[1] to 198.51.100.2',
      'selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048',
      "authentication of '198.51.100.1' (myself) with pre-shared key",
      'establishing CHILD_SA site{1}',
      "authentication of '198.51.100.2' with pre-shared key successful",
      'IKE_SA site[1] established between 198.51.100.1[198.51.100.1]...198.51.100.2[198.51.100.2]',
    ]);
    const log = await charonLog(lab.eastGateway);
    expect(log.slice(0, 7)).toEqual([
      '[IKE] 198.51.100.1 is initiating an IKE_SA',
      '[CFG] selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048',
      '[CFG] looking for peer configs matching 198.51.100.2[198.51.100.2]...198.51.100.1[198.51.100.1]',
      "[CFG] selected peer config 'site'",
      "[IKE] authentication of '198.51.100.1' with pre-shared key successful",
      "[IKE] authentication of '198.51.100.2' (myself) with pre-shared key",
      '[IKE] IKE_SA site[1] established between 198.51.100.2[198.51.100.2]...198.51.100.1[198.51.100.1]',
    ]);
    expect(await on(lab.west, 'ping -c 2 10.2.0.10')).toContain('2 received');
    expect(await on(lab.east, 'ping -c 1 10.1.0.10')).toContain('1 received');
    expect(lab.wan.filter(isEsp)).toHaveLength(6);
    const status = await on(lab.eastGateway, 'sudo ipsec statusall');
    expect(status).toMatch(/site\[1\]: IKEv2 SPIs: [0-9a-f]{16}_i [0-9a-f]{16}_r\*, pre-shared key reauthentication in/);
    expect(status).toMatch(/site\{1\}: {2}INSTALLED, TUNNEL, reqid 1, ESP SPIs: [0-9a-f]{8}_i [0-9a-f]{8}_o/);
    expect(status).toMatch(/AES_CBC_256\/HMAC_SHA2_256_128, 252 bytes_i \(3 pkts, \ds ago\), 252 bytes_o \(3 pkts, \ds ago\), rekeying in/);
    expect(await on(lab.eastGateway, 'ip route show table 220')).toContain('10.1.0.0/24 via 198.51.100.1 dev eth0 proto static src 10.2.0.1');
  });

  it('the SAD and the SPD are those of the tunnel, with the priorities of kernel_netlink_ipsec.c', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=start'), [SECRET]);
    const spis = /ESP SPIs: ([0-9a-f]{8})_i ([0-9a-f]{8})_o/.exec(await on(lab.westGateway, 'sudo ipsec status')) ?? [];
    const states = (await on(lab.westGateway, 'sudo ip xfrm state')).split('\n');
    expect(states.slice(0, 3)).toEqual([
      'src 198.51.100.1 dst 198.51.100.2', `\tproto esp spi 0x${spis[2]} reqid 1 mode tunnel`, '\treplay-window 0 flag af-unspec',
    ]);
    expect(states.slice(6, 9)).toEqual([
      'src 198.51.100.2 dst 198.51.100.1', `\tproto esp spi 0x${spis[1]} reqid 1 mode tunnel`, '\treplay-window 32 flag af-unspec',
    ]);
    expect(states[3]).toMatch(/^\tauth-trunc hmac\(sha256\) 0x[0-9a-f]{64} 128$/);
    const policies = (await on(lab.westGateway, 'sudo ip xfrm policy')).split('\n');
    expect(policies.slice(0, 6)).toEqual([
      'src 10.1.0.0/24 dst 10.2.0.0/24 ', '\tdir out priority 375423 ',
      '\ttmpl src 198.51.100.1 dst 198.51.100.2', `\t\tproto esp spi 0x${spis[2]} reqid 1 mode tunnel`,
      'src 10.2.0.0/24 dst 10.1.0.0/24 ', '\tdir fwd priority 375423 ',
    ]);
    expect(policies.filter(line => line.startsWith('\tsocket '))).toHaveLength(8);
    await on(lab.westGateway, 'sudo ipsec down site');
    expect(await on(lab.westGateway, 'sudo ip xfrm state')).toBe('');
    expect(await on(lab.westGateway, 'sudo ip xfrm policy list nosock')).toBe('');
    expect(await on(lab.eastGateway, 'sudo ip xfrm state')).toBe('');
  });

  it.each(['ikev1', 'ikev2'])('%s: each direction has its own encryption and integrity keys, the same ones on both gateways', async (version) => {
    const between = (ends: Readonly<Record<string, string>>): string[] => conn('site', ends, [`keyexchange=${version}`, 'authby=secret', ...SUITE, 'auto=add']);
    await strongswan(lab.eastGateway, between(EAST), [SECRET]);
    await strongswan(lab.westGateway, between(WEST), [SECRET]);
    await on(lab.westGateway, 'sudo ipsec up site');
    const keys = async (gateway: LinuxServer) => [...(await on(gateway, 'sudo ip xfrm state'))
      .matchAll(/^src (\S+) dst .*\n\tproto esp spi (\S+) .*\n.*\n\tauth-trunc \S+ (\S+) 128\n\tenc \S+ (\S+)$/gm)].map(match => match.slice(1)).sort();
    const west = await keys(lab.westGateway);
    expect(west.map(([source]) => source)).toEqual(['198.51.100.1', '198.51.100.2']);
    expect(await keys(lab.eastGateway)).toEqual(west);
    expect(new Set(west.flatMap(([, , integrity, encryption]) => [integrity, encryption])).size).toBe(4);
    expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
  });

  it('a transit packet that meets a trap raises the tunnel, only the first packet is lost', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=route'), [SECRET]);
    expect(await on(lab.west, 'ping -c 3 10.2.0.10')).toContain('2 received');
    expect(await charonLog(lab.westGateway))
      .toContain('[KNL] creating acquire job for policy 10.1.0.10/32[icmp/8] === 10.2.0.10/32[icmp] with reqid {1}');
  });

  it('a wrong key is refused on both sides in the words of psk_authenticator.c, an unknown peer has no IKE config', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), ['198.51.100.1 198.51.100.2 : PSK "autre"']);
    await strongswan(lab.westGateway, site(WEST, 'auto=add'), [SECRET]);
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain('received AUTHENTICATION_FAILED notify error');
    expect((await charonLog(lab.eastGateway)).at(-1)).toBe("[IKE] tried 1 shared key for '198.51.100.2' - '198.51.100.1', but MAC mismatched");
    await strongswan(lab.eastGateway, site({ ...EAST, right: '198.51.100.77' }, 'auto=add'), [SECRET]);
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain('received NO_PROPOSAL_CHOSEN notify error');
    expect((await charonLog(lab.eastGateway)).at(-1))
      .toBe('[IKE] no IKE config found for 198.51.100.2...198.51.100.1, sending NO_PROPOSAL_CHOSEN');
  });

  it('PSK in aggressive mode is refused by default', async () => {
    const old = (ends: Readonly<Record<string, string>>, ...options: string[]) => conn('site', ends, ['keyexchange=ikev1', 'authby=secret', 'auto=add', ...options]);
    await strongswan(lab.eastGateway, old(EAST), [SECRET]);
    await strongswan(lab.westGateway, old(WEST, 'aggressive=yes'), [SECRET]);
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain('received AUTHENTICATION_FAILED error notify');
    expect((await charonLog(lab.eastGateway)).slice(-2)).toEqual([
      '[IKE] 198.51.100.1 is initiating a Aggressive Mode IKE_SA', '[IKE] Aggressive Mode PSK disabled for security reasons',
    ]);
    await strongswan(lab.westGateway, old(WEST), [SECRET]);
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain("connection 'site' established successfully");
    expect(await charonLog(lab.eastGateway)).toContain('[IKE] 198.51.100.1 is initiating a Main Mode IKE_SA');
  });

  it('right=%any with rightsourceip leases an address, ipsec leases shows it online then offline', async () => {
    await strongswan(lab.eastGateway, conn('rw', { left: EAST.left, leftsubnet: EAST.leftsubnet, right: '%any', rightsourceip: '10.3.0.0/24' },
      ['keyexchange=ikev2', 'authby=secret', 'auto=add']), [': PSK "rw"']);
    await strongswan(lab.westGateway, conn('home', { leftid: 'carol@treval.fr', leftsourceip: '%config', right: WEST.right, rightsubnet: WEST.rightsubnet },
      ['keyexchange=ikev2', 'authby=secret', 'auto=add']), [': PSK "rw"']);
    expect(await on(lab.westGateway, 'sudo ipsec up home')).toContain('installing new virtual IP 10.3.0.1');
    expect(await on(lab.westGateway, 'ping -c 1 10.2.0.10')).toContain('1 received');
    expect(await on(lab.eastGateway, 'sudo ipsec leases'))
      .toBe("Leases in pool '10.3.0.0/24', usage: 1/254, 1 online\n         10.3.0.1   online   'carol@treval.fr'");
    await on(lab.westGateway, 'sudo ipsec down home');
    expect(await on(lab.eastGateway, 'sudo ipsec leases')).toContain('1/254, 0 online');
  });
});

describe('the life of a tunnel', () => {
  it('the child is rekeyed before it expires, and traffic still passes after the first lifetime', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=start'), [SECRET]);
    const before = await on(lab.westGateway, 'sudo ip xfrm state');
    clock.advance(3_700_000);
    expect(await charonLog(lab.westGateway)).toContainEqual(expect.stringMatching(/^\[KNL\] creating rekey job for CHILD_SA ESP\/0x[0-9a-f]{8}\/198\.51\.100\.1$/));
    expect(await on(lab.westGateway, 'sudo ip xfrm state')).not.toBe(before);
    expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
  });

  it('a child deleted by the peer is closed alone, then the DELETE of the IKE_SA takes the rest', async () => {
    const old = (ends: Readonly<Record<string, string>>): string[] => conn('site', ends, ['keyexchange=ikev1', 'authby=secret', ...SUITE, 'auto=add']);
    await strongswan(lab.eastGateway, old(EAST), [SECRET]);
    await strongswan(lab.westGateway, old(WEST), [SECRET]);
    await on(lab.westGateway, 'sudo ipsec up site');
    const [, own, far] = /SPIs: ([0-9a-f]{8})_i ([0-9a-f]{8})_o/.exec(await on(lab.eastGateway, 'sudo ipsec status')) ?? [];
    const ref = { deviceId: lab.eastGateway.id, peerIp: '198.51.100.1', reason: 'peer' as const };
    lab.eastGateway.getBus().publish({ topic: 'ipsec.sa.deleted', payload: { ...ref, spiInbound: Number.parseInt(own, 16) } });
    expect((await charonLog(lab.eastGateway)).slice(-2)).toEqual([
      `[IKE] received DELETE for ESP CHILD_SA with SPI ${far}`,
      `[IKE] closing CHILD_SA site{1} with SPIs ${own}_i (0 bytes) ${far}_o (0 bytes) and TS 10.2.0.0/24 === 10.1.0.0/24`,
    ]);
    expect(await on(lab.eastGateway, 'sudo ipsec status')).toContain('(1 up, 0 connecting)');
    expect(await on(lab.eastGateway, 'sudo ip xfrm state')).toBe('');
    lab.eastGateway.getBus().publish({ topic: 'ipsec.ike.sa-deleted', payload: ref });
    expect((await charonLog(lab.eastGateway)).at(-2)).toBe('[IKE] received DELETE for IKE_SA site[1]');
    expect(await on(lab.eastGateway, 'sudo ipsec status')).toContain('(0 up, 0 connecting)');
  });

  it('a transfer larger than the MTU crosses the tunnel, and a host behind it learns the reduced path MTU', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=start'), [SECRET]);
    await on(lab.east, 'sudo apt install -y nginx; seq 1 5000 | sudo tee /var/www/html/big.txt > /dev/null; sudo systemctl start nginx');
    expect((await on(lab.west, 'curl -s http://10.2.0.10/big.txt | wc -c')).trim()).toBe('23893');
    expect((await on(lab.westGateway, 'curl -s http://10.2.0.10/big.txt | wc -c')).trim()).toBe('23893');
    expect(await on(lab.west, 'ping -c 2 -M do -s 1460 10.2.0.10')).toMatch(/Frag needed and DF set \(mtu = \d+\)/);
    expect(lab.wan.filter(packet => !isEsp(packet) && packet.protocol !== 17)).toEqual([]);
  });

  it('dpdaction=restart declares the silent peer dead and brings the tunnel back with keyingtries=%forever', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=start', 'dpdaction=restart', 'dpddelay=30', 'keyingtries=%forever'), [SECRET]);
    await on(lab.eastGateway, 'sudo ip link set eth0 down');
    clock.advance(300_000);
    expect(await on(lab.westGateway, 'sudo ipsec status')).toContain('(0 up, 0 connecting)');
    expect(await charonLog(lab.westGateway)).toContain('[IKE] restarting CHILD_SA site');
    await on(lab.eastGateway, 'sudo ip link set eth0 up');
    clock.advance(400_000);
    expect(await on(lab.westGateway, 'sudo ipsec status')).toContain('(1 up, 0 connecting)');
  });
});

describe('renewals inside the IKE_SA', () => {
  it.each([
    ['its selectors', { leftsubnet: '10.77.0.0/24' }, 'esp=aes256-sha256-modp2048!', 'TS_UNACCEPTABLE', '[IKE] traffic selectors 10.2.0.0/24 === 10.77.0.0/24 unacceptable'],
    ['its suite', {}, 'esp=aes128-sha256-modp2048!', 'NO_PROPOSAL_CHOSEN', '[IKE] no acceptable proposal found'],
  ])('a child refused for %s leaves the IKE_SA up on both sides', async (_what, ends, esp, notify, cause) => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, conn('site', { ...WEST, ...ends }, ['keyexchange=ikev2', 'authby=secret', SUITE[0], esp, 'auto=add']), [SECRET]);
    expect((await on(lab.westGateway, 'sudo ipsec up site')).split('\n').slice(-3)).toEqual([
      `received ${notify} notify, no CHILD_SA built`, 'failed to establish CHILD_SA, keeping IKE_SA', "establishing connection 'site' failed",
    ]);
    expect((await charonLog(lab.eastGateway)).slice(-2)).toEqual([cause, '[IKE] failed to establish CHILD_SA, keeping IKE_SA']);
    for (const gateway of [lab.westGateway, lab.eastGateway]) {
      expect(await on(gateway, 'sudo ipsec status')).toMatch(/\(1 up, 0 connecting\):\n +site\[1\]: ESTABLISHED [^\n]*$/);
    }
  });

  it('a rekeyed child keeps its IKE_SA, each side writes the lines of child_rekey.c and child_delete.c', async () => {
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=start'), [SECRET]);
    const spis = async () => /SPIs: ([0-9a-f]{16}_i\*? [0-9a-f]{16}_r)/.exec(await on(lab.westGateway, 'sudo ipsec statusall'))?.[1];
    const before = await spis();
    await on(lab.west, 'ping -c 1 10.2.0.10');
    clock.advance(3_300_000);
    expect(await spis()).toBe(before);
    expect((await charonLog(lab.westGateway)).slice(-7)).toEqual([
      '[CFG] selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/MODP_2048/NO_EXT_SEQ',
      expect.stringMatching(/^\[IKE\] inbound CHILD_SA site\{2\} established with SPIs /),
      expect.stringMatching(/^\[IKE\] outbound CHILD_SA site\{2\} established with SPIs /),
      expect.stringMatching(/^\[IKE\] closing CHILD_SA site\{1\} with SPIs [0-9a-f]{8}_i \(84 bytes\)/),
      expect.stringMatching(/^\[IKE\] sending DELETE for ESP CHILD_SA with SPI /),
      expect.stringMatching(/^\[IKE\] received DELETE for ESP CHILD_SA with SPI /),
      '[IKE] CHILD_SA closed',
    ]);
    expect((await charonLog(lab.eastGateway)).slice(-6).map(line => line.replace(/ (SPIs?|established) .*$/, ''))).toEqual([
      '[IKE] inbound CHILD_SA site{2}', '[IKE] received DELETE for ESP CHILD_SA with', '[IKE] closing CHILD_SA site{1} with',
      '[IKE] sending DELETE for ESP CHILD_SA with', '[IKE] CHILD_SA closed', '[IKE] outbound CHILD_SA site{2}',
    ]);
    expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
  });

  it('reauth=no rekeys the IKE_SA in place, its SPIs change on both sides and the child stays', async () => {
    const options = ['reauth=no', 'ikelifetime=20m', 'margintime=2m'];
    await strongswan(lab.eastGateway, site(EAST, 'auto=add', 'reauth=no'), [SECRET]);
    await strongswan(lab.westGateway, site(WEST, 'auto=start', ...options), [SECRET]);
    const states = await on(lab.westGateway, 'sudo ip xfrm state');
    clock.advance(1_150_000);
    expect(await on(lab.westGateway, 'sudo ip xfrm state')).toBe(states);
    const between = '198.51.100.1[198.51.100.1]...198.51.100.2[198.51.100.2]';
    const log = await charonLog(lab.westGateway);
    expect(log).toContain('[IKE] initiating IKE_SA site[2] to 198.51.100.2');
    expect(log).toContain(`[IKE] IKE_SA site[2] rekeyed between ${between}`);
    expect(log.slice(-3)).toEqual([`[IKE] deleting IKE_SA site[1] between ${between}`, '[IKE] sending DELETE for IKE_SA site[1]', '[IKE] IKE_SA deleted']);
    const spis = async (gateway: LinuxServer) => /IKEv2 SPIs: ([0-9a-f]{16})_i\*? ([0-9a-f]{16})_r/.exec(await on(gateway, 'sudo ipsec statusall'))?.slice(1);
    expect(await spis(lab.eastGateway)).toEqual(await spis(lab.westGateway));
    expect(await on(lab.eastGateway, 'sudo ipsec status')).toContain('site[2]: ESTABLISHED');
  });

  it('a DH group the responder refuses is asked again, in the words of ike_init.c', async () => {
    const suites = (ends: Readonly<Record<string, string>>, ike: string): string[] =>
      conn('site', ends, ['keyexchange=ikev2', 'authby=secret', `ike=${ike}!`, 'esp=aes256-sha256!', 'auto=add']);
    await strongswan(lab.eastGateway, suites(EAST, 'aes256-sha256-modp3072'), [SECRET]);
    await strongswan(lab.westGateway, suites(WEST, 'aes256-sha256-modp2048-modp3072'), [SECRET]);
    expect((await on(lab.westGateway, 'sudo ipsec up site')).split('\n').slice(0, 4)).toEqual([
      'initiating IKE_SA site[1] to 198.51.100.2', "peer didn't accept DH group MODP_2048, it requested MODP_3072",
      'initiating IKE_SA site[1] to 198.51.100.2', 'selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_3072',
    ]);
    expect((await charonLog(lab.eastGateway)).slice(0, 3)).toEqual([
      '[IKE] 198.51.100.1 is initiating an IKE_SA', '[IKE] DH group MODP_2048 unacceptable, requesting MODP_3072',
      '[IKE] 198.51.100.1 is initiating an IKE_SA',
    ]);
  });
});

describe('several connections and public keys', () => {
  it.each(['ikev1', 'ikev2'])('%s: two connections to one peer are two children of one IKE_SA', async (version) => {
    const both = (ends: Readonly<Record<string, string>>, second: Readonly<Record<string, string>>): string[] => [
      ...conn('site', ends, [`keyexchange=${version}`, 'authby=secret', ...SUITE, 'auto=add']),
      ...conn('atelier', { ...ends, ...second }, [`keyexchange=${version}`, 'authby=secret', ...SUITE, 'auto=add']),
    ];
    await type(lab.eastGateway, ['sudo ip addr add 10.3.0.1/24 dev eth1']);
    await type(lab.east, ['sudo ip addr add 10.3.0.10/24 dev eth0']);
    await strongswan(lab.eastGateway, both(EAST, { leftsubnet: '10.3.0.0/24' }), [SECRET]);
    await strongswan(lab.westGateway, both(WEST, { rightsubnet: '10.3.0.0/24' }), [SECRET]);
    await on(lab.westGateway, 'sudo ipsec up site');
    const second = (await on(lab.westGateway, 'sudo ipsec up atelier')).split('\n');
    expect(second.filter(line => !line.startsWith('selected') && !line.startsWith('CHILD_SA'))).toEqual([
      ...(version === 'ikev2' ? ['establishing CHILD_SA atelier{2}'] : []), "connection 'atelier' established successfully"]);
    expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
    expect(await on(lab.west, 'ping -c 1 10.3.0.10')).toContain('1 received');
    for (const gateway of [lab.westGateway, lab.eastGateway]) {
      const status = await on(gateway, 'sudo ipsec statusall');
      expect(status).toContain('Security Associations (1 up, 0 connecting):');
      expect(status.match(/^ +\S+: {3}child: .*$/gm)).toHaveLength(2);
      expect(status).toMatch(/atelier\{2\}: {2}INSTALLED, TUNNEL, reqid 2, ESP SPIs/);
      expect(status).toMatch(/atelier\{2\}: .* 84 bytes_i \(1 pkt, \ds ago\), 84 bytes_o \(1 pkt, \ds ago\)/);
    }
    const closed = await on(lab.westGateway, 'sudo ipsec down atelier{}');
    expect(closed).toMatch(/^closing CHILD_SA atelier\{2\} with SPIs /);
    expect(closed).toContain('CHILD_SA {2} closed successfully');
    expect(await on(lab.eastGateway, 'sudo ipsec status')).not.toContain('atelier{2}');
    expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
    expect(await on(lab.westGateway, 'sudo ipsec down atelier')).toBe('');
  });

  it('IKEv2 lists of subnets are one child with one policy per pair, narrowed to what the responder accepts', async () => {
    await type(lab.eastGateway, ['sudo ip addr add 10.3.0.1/24 dev eth1']);
    await type(lab.east, ['sudo ip addr add 10.3.0.10/24 dev eth0']);
    await strongswan(lab.eastGateway, site({ ...EAST, leftsubnet: '10.2.0.0/24,10.3.0.0/24' }, 'auto=add'), [SECRET]);
    await strongswan(lab.westGateway, site({ ...WEST, rightsubnet: '10.2.0.0/24,10.3.0.0/24,10.4.0.0/24' }, 'auto=route'), [SECRET]);
    expect(await on(lab.westGateway, 'sudo ipsec status')).toContain('site{1}:   10.1.0.0/24 === 10.2.0.0/24 10.3.0.0/24 10.4.0.0/24');
    expect(await on(lab.west, 'ping -c 3 10.3.0.10')).toContain('2 received');
    expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
    const status = await on(lab.eastGateway, 'sudo ipsec statusall');
    expect(status).toContain('child:  10.2.0.0/24 10.3.0.0/24 === 10.1.0.0/24 TUNNEL');
    expect(status.match(/INSTALLED, TUNNEL/g)).toHaveLength(1);
    expect(status).toContain('site{1}:   10.2.0.0/24 10.3.0.0/24 === 10.1.0.0/24');
    expect((await on(lab.eastGateway, 'sudo ip xfrm policy list nosock dir out')).match(/^src .*$/gm)?.map(line => line.trim()).sort())
      .toEqual(['src 10.2.0.0/24 dst 10.1.0.0/24', 'src 10.3.0.0/24 dst 10.1.0.0/24']);
    clock.advance(3_300_000);
    expect(await on(lab.eastGateway, 'sudo ipsec status')).toMatch(/site\{2\}: {3}10\.2\.0\.0\/24 10\.3\.0\.0\/24 === 10\.1\.0\.0\/24$/);
    expect(await on(lab.west, 'ping -c 1 10.3.0.10')).toContain('1 received');
    await on(lab.westGateway, 'sudo ipsec down site');
    expect(await on(lab.eastGateway, 'sudo ip xfrm policy list nosock')).toBe('');
    expect(await on(lab.eastGateway, 'ip route show table 220')).toBe('');
  });

  it.each(['ikev1', 'ikev2'])('%s: a second ipsec up adds a child beside the first, the newest carries the traffic', async (version) => {
    const plain = (ends: Readonly<Record<string, string>>): string[] => conn('site', ends, [`keyexchange=${version}`, 'authby=secret', ...SUITE, 'auto=add']);
    await strongswan(lab.eastGateway, plain(EAST), [SECRET]);
    await strongswan(lab.westGateway, plain(WEST), [SECRET]);
    await on(lab.westGateway, 'sudo ipsec up site');
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toMatch(/CHILD_SA site\{2\} established/);
    await on(lab.west, 'ping -c 1 10.2.0.10');
    const carried = async (gateway: LinuxServer) => [...(await on(gateway, 'sudo ipsec statusall')).matchAll(/site\{(\d)\}: .* (\d+) bytes_i.*? (\d+) bytes_o/g)].map(([, ...rest]) => rest.join(' '));
    for (const gateway of [lab.westGateway, lab.eastGateway]) expect(await carried(gateway)).toEqual(['1 0 0', '2 84 84']);
    await on(lab.westGateway, 'sudo ipsec down site{2}');
    expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
    for (const gateway of [lab.westGateway, lab.eastGateway]) expect(await carried(gateway)).toEqual(['1 84 84']);
    await on(lab.westGateway, 'sudo ipsec up site');
    clock.advance(3_300_000);
    for (const gateway of [lab.westGateway, lab.eastGateway]) expect(await carried(gateway)).toHaveLength(2);
    expect(await on(lab.east, 'ping -c 1 10.1.0.10')).toContain('1 received');
  });

  it('two connections with their own suites stay up together', async () => {
    const third = lab.east;
    const extra = { left: '198.51.100.1', right: '10.2.0.10' };
    await type(third, ['sudo ip route add 198.51.100.0/24 via 10.2.0.1']);
    await strongswan(lab.eastGateway, site(EAST, 'auto=add'), [SECRET]);
    await strongswan(third, conn('host', { left: '10.2.0.10', right: '198.51.100.1' },
      ['keyexchange=ikev1', 'authby=secret', 'ike=aes128-sha1-modp1536!', 'esp=aes128-sha1!', 'auto=add']), ['10.2.0.10 198.51.100.1 : PSK "deux"']);
    await strongswan(lab.westGateway, [
      ...site({ ...WEST, rightsubnet: '10.9.0.0/24' }, 'auto=add'),
      ...conn('host', extra, ['keyexchange=ikev1', 'authby=secret', 'ike=aes128-sha1-modp1536!', 'esp=aes128-sha1!', 'auto=add']),
    ], [SECRET, '198.51.100.1 10.2.0.10 : PSK "deux"']);
    await on(lab.eastGateway, "sudo sed -i 's/leftsubnet=10.2.0.0/leftsubnet=10.9.0.0/' /etc/ipsec.conf; sudo ipsec restart");
    expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain('established successfully');
    expect(await on(lab.westGateway, 'sudo ipsec up host')).toContain('established successfully');
    const status = await on(lab.westGateway, 'sudo ipsec statusall');
    expect(status).toContain('Security Associations (2 up, 0 connecting):');
    expect(status).toContain('site[1]: IKE proposal: AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048');
    expect(status).toContain('host[2]: IKE proposal: AES_CBC_128/HMAC_SHA1_96/PRF_HMAC_SHA1/MODP_1536');
    expect(await on(third, 'sudo ipsec status')).toContain('(1 up, 0 connecting)');
  });

  describe('leftauth=pubkey', () => {
    const DN = (name: string): string => `C=FR, O=Treval, CN=${name}.treval.fr`;
    const signed = (ends: Readonly<Record<string, string>>, own: string, peer: string): string[] =>
      conn('site', ends, ['keyexchange=ikev2', 'leftauth=pubkey', 'rightauth=pubkey', ...SUITE, `leftcert=${own}.crt`, `rightid="${DN(peer)}"`, 'auto=add']);

    beforeEach(async () => {
      const issue = (name: string): string[] => [
        `openssl genrsa -out /root/${name}.pem 2048`,
        `openssl req -new -key /root/${name}.pem -subj "/C=FR/O=Treval/CN=${name}.treval.fr" -out /root/${name}.csr`,
        `openssl x509 -req -in /root/${name}.csr -CA /root/ca.crt -CAkey /root/ca.key -CAcreateserial -days 365 -out /root/${name}.crt`,
      ];
      for (const gateway of [lab.westGateway, lab.eastGateway]) await type(gateway, ['sudo apt install -y strongswan']);
      await type(lab.westGateway, [
        'openssl req -x509 -newkey rsa:2048 -nodes -keyout /root/ca.key -out /root/ca.crt -days 3650 -subj "/C=FR/O=Treval/CN=AC Treval"',
        ...issue('west'), ...issue('east'),
      ]);
      const install = async (gateway: LinuxServer, name: string): Promise<void> => {
        for (const [from, to] of [['ca.crt', 'cacerts/ca.crt'], [`${name}.crt`, `certs/${name}.crt`], [`${name}.pem`, `private/${name}.pem`]]) {
          const text = await lab.westGateway.executeCommand(`cat /root/${from}`);
          await gateway.executeCommand(`printf '%s\\n' '${text}' | sudo tee /etc/ipsec.d/${to}`);
        }
      };
      await install(lab.westGateway, 'west');
      await install(lab.eastGateway, 'east');
    });

    it('certificates and keys of /etc/ipsec.d authenticate both ends, listcerts shows the private key', async () => {
      await strongswan(lab.eastGateway, signed(EAST, 'east', 'west'), [': RSA east.pem']);
      await strongswan(lab.westGateway, signed(WEST, 'west', 'east'), [': RSA west.pem']);
      const up = await on(lab.westGateway, 'sudo ipsec up site');
      expect(up).toContain(`authentication of '${DN('west')}' (myself) with RSA signature successful`);
      expect(up).toContain(`authentication of '${DN('east')}' with RSA signature successful`);
      expect(up).toContain(`established between 198.51.100.1[${DN('west')}]...198.51.100.2[${DN('east')}]`);
      expect(await charonLog(lab.eastGateway)).toContain(`[IKE] received end entity cert "${DN('west')}"`);
      expect(await on(lab.west, 'ping -c 1 10.2.0.10')).toContain('1 received');
      const listing = await on(lab.westGateway, 'sudo ipsec listcerts');
      expect(listing).toContain(`\nList of X.509 End Entity Certificates\n\n  subject:  "${DN('west')}"\n  issuer:   "C=FR, O=Treval, CN=AC Treval"`);
      expect(listing).toContain('  pubkey:    RSA 2048 bits, has private key');
      expect(await on(lab.westGateway, 'sudo ipsec listcacerts')).toContain('  flags:     CA self-signed ');
    });

    it('a rightid that the certificate does not carry is refused by each side in turn', async () => {
      await strongswan(lab.eastGateway, signed(EAST, 'east', 'west'), [': RSA east.pem']);
      await strongswan(lab.westGateway, signed(WEST, 'west', 'autre'), [': RSA west.pem']);
      expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain(`constraint check failed: identity '${DN('autre')}' required `);
      await strongswan(lab.eastGateway, signed(EAST, 'east', 'autre'), [': RSA east.pem']);
      await strongswan(lab.westGateway, signed(WEST, 'west', 'east'), [': RSA west.pem']);
      expect(await on(lab.westGateway, 'sudo ipsec up site')).toContain('received AUTHENTICATION_FAILED notify error');
      expect(await charonLog(lab.eastGateway)).toContain(`[CFG] constraint check failed: identity '${DN('autre')}' required `);
    });
  });
});
