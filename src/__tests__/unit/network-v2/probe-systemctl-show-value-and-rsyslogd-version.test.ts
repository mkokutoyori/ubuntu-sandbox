/*
 * `systemctl show --value` / `-P` print the bare value; `rsyslogd -v` prints the banner of the 8.2610.0 it announces.
 *
 * Authority:
 * - systemd v249.11 src/systemctl/systemctl.c `systemctl_parse_argv()`: the optstring is "ht:p:P:alqfs:H:M:n:o:iTr.::";
 *   `-P NAME` sets `arg_value` and falls through to `-p NAME`; `--value` sets `arg_value`. With `arg_value`,
 *   bus-print-properties prints the value without the "NAME=" prefix.
 * - rsyslog v8.2610.0 tools/rsyslogd.c `printVersion()`: "rsyslogd  " VERSION " (aka %4d.%2.2d) compiled with:" with
 *   2000 + VERSION_YEAR and VERSION_MONTH (26 and 10 in configure.ac); then "\tFEATURE_IMPSTATS_PUSH:\t\t\tYes|No" and
 *   "\tTLS network stream driver:\t\t" followed by the first of wolfSSL, OpenSSL, GnuTLS, Mbed TLS the build enables.
 *
 * Measured before the fix (git stash of src/network): `systemctl show -p Type --value ssh` printed "Type=notify";
 * `systemctl show -P Type ssh` was refused ("invalid option -- 'P'"); `rsyslogd -v` announced "(aka 2021.12)" for 8.2610.0
 * and had neither the FEATURE_IMPSTATS_PUSH nor the TLS network stream driver line.
 *
 * 6 cases, 4 fall before the fix. Pass either way: the two WITNESSES (`systemctl show -p Type ssh` prints "Type=notify",
 * and the first line of `rsyslogd -v` names 8.2610.0).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

describe('systemctl show --value / -P (systemd 249.11)', () => {
  it('WITNESS: -p prints NAME=value', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect((await srv.executeCommand('systemctl show -p Type ssh')).trim()).toBe('Type=notify');
  });

  it('--value prints the bare value', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect((await srv.executeCommand('systemctl show -p Type --value ssh')).trim()).toBe('notify');
  });

  it('-P NAME is -p NAME --value', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect((await srv.executeCommand('systemctl show -P Type ssh')).trim()).toBe('notify');
  });
});

describe('rsyslogd -v (rsyslog 8.2610.0)', () => {
  it('WITNESS: the banner names 8.2610.0', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect((await srv.executeCommand('rsyslogd -v')).split('\n')[0]).toMatch(/^rsyslogd {2}8\.2610\.0 /);
  });

  it('the release month is that of the version: aka 2026.10', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect((await srv.executeCommand('rsyslogd -v')).split('\n')[0]).toBe('rsyslogd  8.2610.0 (aka 2026.10) compiled with:');
  });

  it('the build lines of 8.2610 follow "systemd support"', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect(await srv.executeCommand('rsyslogd -v')).toContain(
      '\tsystemd support:\t\t\tYes\n\tFEATURE_IMPSTATS_PUSH:\t\t\tYes\n\tTLS network stream driver:\t\tOpenSSL\n',
    );
  });
});
