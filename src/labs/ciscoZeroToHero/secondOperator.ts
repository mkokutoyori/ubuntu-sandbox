import { LabWorkbench } from '@/labs/LabWorkbench';
import { loadDevicePlatform, type Equipment } from '@/network';
import { MUSEUM } from './plan';

const { firstOperator, internet, operator, owned, secondOperator } = MUSEUM;

export const BGP_SECRETS = { first: 'Canard-Mecanique-64501', second: 'Ecrivain-a-Plume-64502' } as const;

const configured = (name: string, lines: readonly string[]): readonly string[] =>
  ['enable', 'configure terminal', `hostname ${name}`, 'no ip domain-lookup', ...lines, 'end', 'write memory'];

const bgp = (asNumber: number, routerId: string, lines: readonly string[]): readonly string[] =>
  [`router bgp ${asNumber}`, `bgp router-id ${routerId}`, 'bgp log-neighbor-changes', ...lines, 'exit'];

export async function installSecondOperator(devices: Map<string, Equipment>): Promise<void> {
  for (const platform of ['router-cisco', 'switch-generic'] as const) await loadDevicePlatform(platform);
  const bench = new LabWorkbench();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };
  const first = devices.get('R-FAI')!;
  const backup = devices.get('R-SECOURS')!;
  const web = devices.get('SRV-INTERNET')!;
  bench.unplug(backup, 'GigabitEthernet0/0');
  bench.unplug(web, 'eth0');
  const second = place('router-cisco', 'R-FAI2', 760, -60);
  const exchange = place('switch-generic', 'SW-ECHANGE', 980, -60);
  const world = place('router-cisco', 'R-MONDE', 1180, -60);
  bench.connect(second, 'GigabitEthernet0/0', backup, 'GigabitEthernet0/0');
  bench.connect(first, 'GigabitEthernet0/2', exchange, 'eth0');
  bench.connect(second, 'GigabitEthernet0/1', exchange, 'eth1');
  bench.connect(world, 'GigabitEthernet0/0', exchange, 'eth2');
  bench.connect(world, 'GigabitEthernet0/1', web, 'eth0');

  await bench.shell(first, ...configured('R-FAI', [
    'interface GigabitEthernet0/2', 'description Point d echange', `ip address ${firstOperator.exchange} ${MUSEUM.mask}`, 'no shutdown', 'exit',
    `ip route ${firstOperator.block} ${MUSEUM.mask} Null0`,
    ...bgp(firstOperator.as, firstOperator.exchange, [
      `neighbor ${operator.museum} remote-as ${owned.as}`, `neighbor ${operator.museum} description Musee d Orvalle`, `neighbor ${operator.museum} password ${BGP_SECRETS.first}`,
      `neighbor ${secondOperator.exchange} remote-as ${secondOperator.as}`, `neighbor ${internet.exchange} remote-as ${internet.as}`, `network ${firstOperator.block}`,
    ]),
  ]));
  await bench.shell(second, ...configured('R-FAI2', [
    'interface GigabitEthernet0/0', 'description Clients : Musee d Orvalle', `ip address ${secondOperator.museumSide} ${secondOperator.museumMask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'description Point d echange', `ip address ${secondOperator.exchange} ${MUSEUM.mask}`, 'no shutdown', 'exit',
    `ip route ${secondOperator.block} ${MUSEUM.mask} Null0`,
    ...bgp(secondOperator.as, secondOperator.exchange, [
      `neighbor ${secondOperator.museum} remote-as ${owned.as}`, `neighbor ${secondOperator.museum} description Musee d Orvalle`, `neighbor ${secondOperator.museum} password ${BGP_SECRETS.second}`,
      `neighbor ${firstOperator.exchange} remote-as ${firstOperator.as}`, `neighbor ${internet.exchange} remote-as ${internet.as}`, `network ${secondOperator.block}`,
    ]),
  ]));
  await bench.shell(world, ...configured('R-MONDE', [
    'interface GigabitEthernet0/0', 'description Point d echange', `ip address ${internet.exchange} ${MUSEUM.mask}`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'description Gazette des Musees', `ip address ${operator.webSide} ${MUSEUM.mask}`, 'no shutdown', 'exit',
    ...bgp(internet.as, internet.exchange, [
      `neighbor ${firstOperator.exchange} remote-as ${firstOperator.as}`, `neighbor ${secondOperator.exchange} remote-as ${secondOperator.as}`, `network ${operator.webSide.replace(/1$/, '0')}`,
    ]),
  ]));
}
