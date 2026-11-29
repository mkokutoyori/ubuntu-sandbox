/*
 * Probe: a saved lab replays each FortiGate's configuration text line by line, in render order (see probe-fortigate-export-keeps-routing-references).
 * Three more losses measured by replaying `show full-configuration` of the labs of the firewall tests into a new unit (a hook run after every test):
 *   - `config system sdwan` rendered at 245, after `config router static` (220): a static route whose `set device` names an SD-WAN zone hit "entry not found in
 *     datasource" and was dropped, so the reopened unit lost the route. SD-WAN now renders at 200, after the interfaces, zones and IPsec tunnels it names.
 *   - `config user group` rendered at 510, after `config vpn ipsec phase1-interface` (119): a dial-up phase 1 lost `set authusrgrp` and, the phase 1 being
 *     incomplete, the phase 2 that follows it. The user tables now render before the tunnels (after the certificates they use).
 *   - `set vdom-mode` is a hidden attribute (fortios-revisions keeps it out of `show` and `?`), so the exported text carried `config system global` EMPTY and a
 *     multi-VDOM unit reopened as a single-VDOM one. The exported text (running config, backups, revisions) now carries the hidden attributes; `show` still hides them.
 * An SNMP manager pinned to an interface (`set interface-select-method specify`, `set interface`) rendered `interface` BEFORE the method that makes it available, so
 * the replay refused it and the reopened manager lost its interface; the schema now declares the method first.
 * A syslog collector named by host name (`set server "syslog.lab"`) was accepted, then every configuration-change log record threw "Invalid IP address" from the
 * agent; the collector now resolves the name with the firewall's own DNS client and sends nothing until the name resolves.
 *
 * Discriminated with git stash on src/network: see the commit message for the count; the witnesses (the references are there before the export) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

beforeEach(() => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function run(device: FortiGate, ...lines: string[]): Promise<string[]> {
  const replies: string[] = [];
  for (const line of lines) replies.push(await device.executeCommand(line));
  return replies;
}

async function reopened(fgt: FortiGate): Promise<FortiGate> {
  const devices = new Map<string, Equipment>([[fgt.getId(), fgt as Equipment]]);
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', devices, [])));
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  const imported = await importTopology(saved);
  expect(imported.warnings).toEqual([]);
  return [...imported.deviceInstances.values()][0] as FortiGate;
}

const fortigate = () => new FortiGate('firewall-fortinet', 'FGT', 0, 0);

describe('SD-WAN renders before the static route that names its zone', () => {
  const build = async () => {
    const fgt = fortigate();
    await run(fgt,
      'config system interface', 'edit port2', 'set mode static', 'set ip 10.8.0.1 255.255.255.0', 'next', 'end',
      'config system sdwan', 'set status enable',
      'config zone', 'edit "WAN-ZONE"', 'next', 'end',
      'config members', 'edit 1', 'set interface "port2"', 'set gateway 10.8.0.254', 'set zone "WAN-ZONE"', 'next', 'end',
      'end',
      'config router static', 'edit 1', 'set dst 0.0.0.0 0.0.0.0', 'set device "WAN-ZONE"', 'next', 'end');
    return fgt;
  };

  it('WITNESS the route names the zone before the export', async () => {
    expect(await (await build()).executeCommand('show router static')).toContain('set device "WAN-ZONE"');
  });

  it('the route survives a save and reopen', async () => {
    expect(await (await reopened(await build())).executeCommand('show router static')).toContain('set device "WAN-ZONE"');
  });

  it('the configuration text lists system sdwan before router static', async () => {
    const text = (await build()).getRunningConfig();
    expect(text.indexOf('config system sdwan')).toBeGreaterThan(-1);
    expect(text.indexOf('config system sdwan')).toBeLessThan(text.indexOf('config router static'));
  });
});

describe('user groups render before the tunnels that name them', () => {
  const build = async () => {
    const fgt = fortigate();
    await run(fgt,
      'config system interface', 'edit port1', 'set mode static', 'set ip 10.9.0.1 255.255.255.0', 'next', 'end',
      'config user group', 'edit "VPNUSERS"', 'next', 'end',
      'config vpn ipsec phase1-interface', 'edit "dial"', 'set type dynamic', 'set interface "port1"', 'set peertype dialup', 'set authusrgrp "VPNUSERS"', 'set psksecret secret12', 'next', 'end',
      'config vpn ipsec phase2-interface', 'edit "dial-p2"', 'set phase1name "dial"', 'next', 'end');
    return fgt;
  };

  it('WITNESS the tunnel names the group before the export', async () => {
    expect(await (await build()).executeCommand('show vpn ipsec phase1-interface')).toContain('set authusrgrp "VPNUSERS"');
  });

  it('the group reference survives a save and reopen', async () => {
    expect(await (await reopened(await build())).executeCommand('show vpn ipsec phase1-interface')).toContain('set authusrgrp "VPNUSERS"');
  });

  it('the phase 2 that follows the phase 1 survives too', async () => {
    expect(await (await reopened(await build())).executeCommand('show vpn ipsec phase2-interface')).toContain('edit "dial-p2"');
  });
});

describe('the VDOM mode is part of the configuration text', () => {
  it('WITNESS multi-vdom is on before the export', async () => {
    const fgt = fortigate();
    await run(fgt, 'config system global', 'set vdom-mode multi-vdom', 'end');
    expect(await fgt.executeCommand('get system status')).toContain('Virtual domain configuration: enable');
  });

  it('config system global carries set vdom-mode', async () => {
    const fgt = fortigate();
    await run(fgt, 'config system global', 'set vdom-mode multi-vdom', 'end');
    expect(fgt.getRunningConfig()).toContain('config system global\n    set vdom-mode multi-vdom\nend');
  });

  it('a multi-VDOM unit reopens multi-VDOM', async () => {
    const fgt = fortigate();
    await run(fgt, 'config system global', 'set vdom-mode multi-vdom', 'end');
    expect(await (await reopened(fgt)).executeCommand('get system status')).toContain('Virtual domain configuration: enable');
  });
});

describe('a syslog collector named by host name', () => {
  const build = async () => {
    const fgt = fortigate();
    await run(fgt, 'config log syslogd setting', 'set status enable', 'set server "syslog.lab"', 'end');
    return fgt;
  };

  it('does not break the configuration log that follows', async () => {
    const fgt = await build();
    await expect(run(fgt, 'config system interface', 'edit port1', 'set alias lan', 'next', 'end')).resolves.toBeDefined();
  });

  it('keeps the name in the configuration', async () => {
    expect(await (await build()).executeCommand('show log syslogd setting')).toContain('set server "syslog.lab"');
  });
});

describe('an SNMP manager pinned to an interface', () => {
  const build = async () => {
    const fgt = fortigate();
    await run(fgt,
      'config system snmp community', 'edit 1', 'set name "pinned"',
      'config hosts', 'edit 1', 'set ip 10.1.1.9 255.255.255.255', 'set interface-select-method specify', 'set interface "port3"', 'next', 'end',
      'next', 'end');
    return fgt;
  };

  it('WITNESS the manager is pinned before the export', async () => {
    expect(await (await build()).executeCommand('show system snmp community')).toContain('set interface "port3"');
  });

  it('the interface is rendered after its method', async () => {
    const shown = await (await build()).executeCommand('show system snmp community');
    expect(shown.indexOf('set interface-select-method specify')).toBeLessThan(shown.indexOf('set interface "port3"'));
  });

  it('the interface survives a save and reopen', async () => {
    expect(await (await reopened(await build())).executeCommand('show system snmp community')).toContain('set interface "port3"');
  });
});
