/**
 * TDD — Lot C: logging as config-driven real state (LoggingConfig)
 * + show tech-support as real aggregation. No silent no-ops, no
 * fabricated output.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LoggingConfig, DEBUG_VERBATIM } from '@/network/devices/inspection/config/LoggingConfig';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

describe('LoggingConfig (unit)', () => {
  it('records buffered/trap/hosts and renders them', () => {
    const l = new LoggingConfig();
    l.apply(['buffered', '64000', 'informational'], false);
    l.apply(['host', '10.0.0.5'], false);
    l.apply(['trap', 'warnings'], false);
    const out = l.render();
    // IOS 15 ne met PAS la taille sur cette ligne : elle porte le niveau
    // et le nombre de messages journalisés. La taille est sur
    // `Log Buffer (N bytes):`, et c'est le seul endroit où elle figure.
    expect(out).toMatch(/Buffer logging: {2}level informational, \d+ messages logged/);
    expect(out).toContain('Log Buffer (64000 bytes):');
    expect(out).toContain('Logging to 10.0.0.5');
    expect(out).toMatch(/Trap logging: level warnings/);
    l.apply(['host', '10.0.0.5'], true);
    expect(l.render()).not.toContain('Logging to 10.0.0.5');
  });

  it('appended messages appear in the buffer section of `show logging`', () => {
    const l = new LoggingConfig();
    l.apply(['buffered', '8000', 'informational'], false);
    l.append('informational', 'sec_login', 'Login accepted from 10.0.0.1', true, 'LOGIN_SUCCESS');
    l.append('warnings', 'tcp', 'Segment dropped (no-listener) from 10.0.0.9:1234 to 10.0.0.2:9999', true, 'CONN_STATE');
    const out = l.render();
    expect(out).toContain('Log Buffer (8000 bytes):');
    expect(out).toMatch(/%SEC_LOGIN-6-LOGIN_SUCCESS:.+Login accepted/);
    expect(out).toMatch(/%TCP-4-CONN_STATE:.+Segment dropped/);
  });

  it('drops entries below the buffered severity threshold', () => {
    const l = new LoggingConfig();
    // 4096 et non 4000 : la borne basse d'IOS est 4096, et une taille
    // hors bornes est maintenant refusée au lieu d'être appliquée.
    l.apply(['buffered', '4096', 'warnings'], false);
    l.append('debugging', 'sys', 'noise', true, DEBUG_VERBATIM);
    l.append('warnings', 'sys', 'kept', true, 'CONFIG_I');
    expect(l.render()).toContain('kept');
    expect(l.render()).not.toContain('noise');
  });
});

describe('Cisco router logging / tech-support — real state', () => {
  it('logging config is recognised and projected by show logging', async () => {
    const r = new CiscoRouter('R1');
    await r.executeCommand('enable');
    await r.executeCommand('configure terminal');
    for (const c of [
      'logging buffered 64000 informational',
      'logging console warnings',
      'logging trap notifications',
      'logging host 10.0.0.5',
      'logging host 10.0.0.6',
      'logging facility local6',
    ]) {
      expect(await r.executeCommand(c), c).not.toMatch(/Invalid input|Incomplete/);
    }
    await r.executeCommand('end');

    const out = await r.executeCommand('show logging');
    expect(out).not.toMatch(/Invalid input/);
    expect(out).toContain('Logging to 10.0.0.5');
    expect(out).toContain('Logging to 10.0.0.6');
    expect(out).toMatch(/Buffer logging: {2}level informational/);
    expect(out).toMatch(/Trap logging: level notifications/);
    expect(await r.executeCommand('show running-config')).toMatch(/^logging facility local6$/m);

    await r.executeCommand('configure terminal');
    await r.executeCommand('no logging host 10.0.0.5');
    await r.executeCommand('end');
    expect(await r.executeCommand('show logging')).not.toContain('Logging to 10.0.0.5');
  });

  it('show tech-support aggregates real show outputs', async () => {
    const r = new CiscoRouter('R1');
    await r.executeCommand('enable');
    await r.executeCommand('configure terminal');
    await r.executeCommand('interface GigabitEthernet0/0');
    await r.executeCommand('ip address 192.168.7.1 255.255.255.0');
    await r.executeCommand('no shutdown');
    await r.executeCommand('end');
    const ts = await r.executeCommand('show tech-support');
    expect(ts).not.toMatch(/Invalid input/);
    expect(ts).toContain('show version');
    expect(ts).toContain('show running-config');
    expect(ts).toContain('192.168.7.1');          // real config present
    expect(ts).toContain('show ip route');
  });
});
