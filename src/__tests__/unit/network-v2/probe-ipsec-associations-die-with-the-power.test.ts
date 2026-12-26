/*
 * Les associations IKE et IPsec vivent en memoire : une passerelle que l'on eteint puis rallume n'en a plus aucune, et son
 * correspondant, qui n'a recu aucun DELETE, garde les siennes jusqu'a leur terme, jusqu'au DPD ou jusqu'a `clear crypto session`
 * (RFC 7296, section 2.4 : la perte d'etat d'un pair qui redemarre se decouvre, elle ne s'annonce pas). MESURE avant correctif :
 * `display ike sa` montrait encore ses deux lignes apres une coupure de courant, et le tunnel reprenait comme si de rien n'etait.
 * Avant correctif (git stash), les 2 premiers cas tombent sur 3 ; passe dans les deux etats : le TEMOIN, un tunnel sans coupure.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Cable } from '@/network/hardware/Cable';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';

const type = async (device: CiscoRouter, ...lines: string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await device.executeCommand(line));
  return said.join('\n');
};

const gateway = async (name: string, own: number, peer: number): Promise<CiscoRouter> => {
  const router = new CiscoRouter(name);
  router.powerOn();
  await type(router, 'enable', 'configure terminal',
    'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'authentication pre-share', 'group 14', 'exit',
    `crypto isakmp key Meule address 192.0.2.${peer}`,
    'crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac', 'exit',
    'ip access-list extended VPN', `permit ip 10.${own}.0.0 0.0.0.255 10.${peer}.0.0 0.0.0.255`, 'exit',
    'crypto map CM 10 ipsec-isakmp', `set peer 192.0.2.${peer}`, 'set transform-set TS', 'match address VPN', 'exit',
    'interface Loopback0', `ip address 10.${own}.0.1 255.255.255.0`, 'exit',
    'interface GigabitEthernet0/0', `ip address 192.0.2.${own} 255.255.255.0`, 'no shutdown', 'crypto map CM', 'exit',
    `ip route 0.0.0.0 0.0.0.0 192.0.2.${peer}`, 'end');
  return router;
};

const PING = 'ping 10.2.0.1 source Loopback0 repeat 2 timeout 1';
let left: CiscoRouter;
let right: CiscoRouter;

beforeEach(async () => {
  left = await gateway('GAUCHE', 1, 2);
  right = await gateway('DROITE', 2, 1);
  const middle = new GenericSwitch('switch-generic', 'OPERATEUR');
  middle.powerOn();
  const [west, east] = middle.getPorts();
  new Cable('ouest').connect(left.getPort('GigabitEthernet0/0')!, west);
  new Cable('est').connect(right.getPort('GigabitEthernet0/0')!, east);
  await type(right, 'write memory');
  await type(left, PING);
});

describe('a gateway that loses its power loses its associations', () => {
  it('shows none once it is back', async () => {
    expect(await type(right, 'show crypto isakmp sa')).toContain('QM_IDLE');
    right.powerOff();
    right.powerOn();
    expect(await type(right, 'enable', 'show crypto isakmp sa')).not.toContain('QM_IDLE');
    expect(await type(right, 'show crypto ipsec sa')).toContain('No IPSec SAs established.');
  });

  it('leaves its peer talking to nobody until the peer forgets too', async () => {
    right.powerOff();
    right.powerOn();
    expect(await type(left, 'show crypto isakmp sa')).toContain('QM_IDLE');
    expect(await type(left, PING)).toContain('Success rate is 0 percent');
    await type(left, 'clear crypto session');
    expect(await type(left, PING)).toContain('Success rate is 100 percent');
  });

  it('witness: without the cut the tunnel carries the ping', async () => {
    expect(await type(left, PING)).toContain('Success rate is 100 percent');
    expect(await type(right, 'show crypto isakmp sa')).toContain('QM_IDLE');
  });
});
