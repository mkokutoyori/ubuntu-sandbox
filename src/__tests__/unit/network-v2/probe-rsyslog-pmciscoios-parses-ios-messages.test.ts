/**
 * Probe — rsyslog reads Cisco IOS messages with pmciscoios, and a message no parser can process is discarded.
 *
 * Measured in the Brulerie lab (book chapter 10): `module(load="pmciscoios")` on SRV-LOGS answered "could not load module
 * 'pmciscoios'", although Debian's rsyslog package installs /usr/lib/x86_64-linux-gnu/rsyslog/pmciscoios.so (file list of
 * package rsyslog in bookworm/amd64). A Cisco message could therefore only go through pmrfc3164, which keeps the sender's
 * address as HOSTNAME and the message counter ("12:") as TAG. Ported from rsyslog v8.2610.0: plugins/pmciscoios/pmciscoios.c
 * (counter, optional origin, optional XR location, '*'/'.' before the date, ParseTIMESTAMP3164 with PARSE3164_TZSTRING, the
 * '%' tag ended by ": "), runtime/parser.c ParseMsg (a message no parser of the list can process is discarded with
 * "Error: one message could not be processed by any parser, message is being discarded (start of raw msg: '%.60s')", at
 * most 999 times), runtime/rsconf.c parserProcessCnf (RS_RET_PARSER_NAME_EXISTS -2402, RS_RET_MOD_NO_PARSER_STMT -2403 for
 * pmrfc5424, which has no newParserInst) and runtime/datetime.c (a time-zone id after the time is looked up in timezone()).
 *
 * Discrimination with `git stash`: 10 of 12 cases fall before the fix. Two pass either way: the witness that the default
 * chain keeps the counter as TAG and the sender as HOSTNAME (the motivation), and the fallback to pmrfc3164 of a message
 * whose service sequence number stands where pmciscoios expects the date (before the fix the unknown parser name was
 * dropped from the list, leaving pmrfc3164 alone, which gives the same line).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LabHost, LabNetwork, lines, startRsyslog } from './_helpers/rsyslogLab';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

const FIELDS = 'template(name="F" type="string" string="%timereported%|%hostname%|%syslogtag%|%msg%\\n")';

function collector(rules: string): { host: LabHost; lab: ReturnType<typeof startRsyslog> } {
  const host = new LabHost('10.0.0.1', new LabNetwork());
  return { host, lab: startRsyslog(host, `${FIELDS}\n${rules}`) };
}

function fromRouter(lab: ReturnType<typeof startRsyslog>, raw: string, ruleset: string | null): void {
  lab.engine.submit({ raw, inputName: 'imudp', fromHost: '192.168.50.1', fromHostIp: '192.168.50.1', fromHostPort: '49153', ruleset });
}

const written = (host: LabHost, path: string): string[] => lines(host.fileSystem.get(path) ?? null);

describe('pmciscoios', () => {
  it('witness: the default chain keeps the counter as TAG and the sender as HOSTNAME', () => {
    const { host, lab } = collector('*.* action(type="omfile" file="/var/log/cisco.log" template="F")');
    fromRouter(lab, '<189>27: *Dec 20 16:16:43.173: %SYS-5-CONFIG_I: Configured from console by console', null);
    expect(written(host, '/var/log/cisco.log')).toEqual([
      expect.stringMatching(/^\w{3} [ \d]\d \d\d:\d\d:\d\d\|192\.168\.50\.1\|27:\| \*Dec 20 16:16:43\.173: %SYS-5-CONFIG_I: Configured from console by console$/),
    ]);
  });

  it('loads and parses the date, the tag and the text of an IOS message', () => {
    const { host, lab } = collector(`module(load="pmciscoios")
ruleset(name="cisco" parser="rsyslog.ciscoios") { action(type="omfile" file="/var/log/cisco.log" template="F") }`);
    expect(lab.loader.log.lines()).toEqual([]);
    fromRouter(lab, '<189>27: *Dec 20 16:16:43.173: %SYS-5-CONFIG_I: Configured from console by console', 'cisco');
    expect(written(host, '/var/log/cisco.log')).toEqual(['Dec 20 16:16:43|192.168.50.1|%SYS-5-CONFIG_I:| Configured from console by console']);
  });

  it('present.origin takes the origin as HOSTNAME', () => {
    const { host, lab } = collector(`module(load="pmciscoios")
parser(name="custom.ciscoios.withOrigin" type="pmciscoios" present.origin="on")
ruleset(name="cisco" parser="custom.ciscoios.withOrigin") { action(type="omfile" file="/var/log/cisco.log" template="F") }`);
    expect(lab.loader.log.lines()).toEqual([]);
    fromRouter(lab, '<189>15: SW-BUREAU: *Dec 20 16:16:43.173: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to down', 'cisco');
    expect(written(host, '/var/log/cisco.log')).toEqual(['Dec 20 16:16:43|SW-BUREAU|%LINEPROTO-5-UPDOWN:| Line protocol on Interface FastEthernet0/2, changed state to down']);
  });

  it('reads the year before the time and applies a time-zone id declared by timezone()', () => {
    const { host, lab } = collector(`module(load="pmciscoios")
timezone(id="CET" offset="+01:00")
template(name="R" type="string" string="%timereported:::date-rfc3339%|%syslogtag%\\n")
ruleset(name="cisco" parser="rsyslog.ciscoios") { action(type="omfile" file="/var/log/cisco.log" template="R") }`);
    fromRouter(lab, '<189>12: *Dec 20 2026 16:16:40.173 CET: %SYS-5-CONFIG_I: Configured from console by console', 'cisco');
    expect(written(host, '/var/log/cisco.log')).toEqual(['2026-12-20T16:16:40.173+01:00|%SYS-5-CONFIG_I:']);
  });

  it('present.xr skips the node location and the process tag', () => {
    const { host, lab } = collector(`module(load="pmciscoios")
parser(name="custom.ciscoios.withXr" type="pmciscoios" present.xr="on")
ruleset(name="xr" parser="custom.ciscoios.withXr") { action(type="omfile" file="/var/log/cisco.log" template="F") }`);
    fromRouter(lab, '<189>27: RP/0/RSP0/CPU0:Dec 20 16:16:43.173 : bgpd[1003]: %ROUTING-BGP-5-ADJCHANGE : neighbor 10.0.0.2 Up', 'xr');
    expect(written(host, '/var/log/cisco.log')).toEqual(['Dec 20 16:16:43|192.168.50.1|%ROUTING-BGP-5-ADJCHANGE:| neighbor 10.0.0.2 Up']);
  });

  it('a sequence number where the date belongs falls through to the next parser of the list', () => {
    const { host, lab } = collector(`module(load="pmciscoios")
ruleset(name="cisco" parser=["rsyslog.ciscoios", "rsyslog.rfc3164"]) { action(type="omfile" file="/var/log/cisco.log" template="F") }`);
    fromRouter(lab, '<189>12: 000002: *Dec 20 2026 16:16:40.173 UTC: %SYS-5-CONFIG_I: Configured from console by console', 'cisco');
    expect(written(host, '/var/log/cisco.log')).toEqual([
      expect.stringMatching(/^\w{3} [ \d]\d \d\d:\d\d:\d\d\|192\.168\.50\.1\|12:\| 000002: \*Dec 20 2026 16:16:40\.173 UTC: %SYS-5-CONFIG_I: Configured from console by console$/),
    ]);
  });

  it('a message no parser of the list can process is discarded and reported', () => {
    const { host, lab } = collector(`module(load="pmciscoios")
ruleset(name="cisco" parser="rsyslog.ciscoios") { action(type="omfile" file="/var/log/cisco.log" template="F") }`);
    fromRouter(lab, '<13>Oct 19 12:00:01 ubuntu alice: hello from a Linux sender that is not IOS', 'cisco');
    expect(written(host, '/var/log/cisco.log')).toEqual([]);
    expect(lab.internalMessages).toContainEqual({
      severity: 3,
      code: -2160,
      text: "Error: one message could not be processed by any parser, message is being discarded (start of raw msg: '<13>Oct 19 12:00:01 ubuntu alice: hello from a Linux sender ') [v8.2610.0 try https://www.rsyslog.com/e/2160 ]",
    });
  });

  it('pmrfc5424 does not support the parser() statement', () => {
    const { lab } = collector('parser(name="mine" type="pmrfc5424")\n*.* /var/log/x.log');
    expect(lab.loader.log.lines()).toContain("rsyslogd: parser module 'pmrfc5424' does not support parser() statement [v8.2610.0 try https://www.rsyslog.com/e/2403 ]");
  });

  it('a parser name declared twice is RS_RET_PARSER_NAME_EXISTS', () => {
    const { lab } = collector(`module(load="pmciscoios")
parser(name="rsyslog.ciscoios" type="pmciscoios")
*.* /var/log/x.log`);
    expect(lab.loader.log.lines()).toContain("rsyslogd: parser module name 'rsyslog.ciscoios' already exists [v8.2610.0 try https://www.rsyslog.com/e/2402 ]");
  });

  it('a pmrfc3164 parameter is not a pmciscoios parameter', () => {
    const { lab } = collector(`module(load="pmciscoios")
parser(name="mine" type="pmciscoios" detect.headerless="on")
*.* /var/log/x.log`);
    expect(lab.loader.log.lines().join('\n')).toContain("parameter 'detect.headerless' not known -- typo in config file?");
  });
});

describe('pmciscoios on the wire', () => {
  beforeEach(() => {
    resetCounters();
    resetDeviceCounters();
    MACAddress.resetCounter();
    EquipmentRegistry.resetInstance();
    Logger.clear();
  });

  it('the package installs pmciscoios.so', async () => {
    const server = new LinuxServer('linux-server', 'collecteur', 0, 0);
    server.powerOn();
    expect(await server.executeCommand('ls /usr/lib/x86_64-linux-gnu/rsyslog/pmciscoios.so')).toBe('/usr/lib/x86_64-linux-gnu/rsyslog/pmciscoios.so');
  }, 30_000);

  it('a router message crosses the wire and lands under the name the router gives', async () => {
    const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
    const server = new LinuxServer('linux-server', 'collecteur', 0, 0);
    server.powerOn();
    const router = new CiscoRouter('R1', 0, 0);
    [server, router].forEach((device, index) => { new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]); });
    server.getPorts()[0].configureIP(new IPAddress('192.168.100.50'), new SubnetMask('255.255.255.0'));
    [router, sw].forEach((device) => device.powerOn());
    await server.executeCommand(`cat > /etc/rsyslog.d/10-cisco.conf <<'EOF'
module(load="imudp")
module(load="pmciscoios")
parser(name="cisco.origin" type="pmciscoios" present.origin="on")
input(type="imudp" port="514" ruleset="cisco")
ruleset(name="cisco" parser="cisco.origin") { action(type="omfile" file="/var/log/cisco.log") }
EOF`);
    expect(await server.executeCommand('rsyslogd -N1 2>&1')).toContain('End of config validation run. Bye.');
    await server.executeCommand('systemctl restart rsyslog');
    for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 192.168.100.1 255.255.255.0', 'no shutdown', 'exit',
      'hostname R1-PROD', 'logging origin-id hostname', 'logging host 192.168.100.50', 'end']) {
      await router.executeCommand(line);
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(await server.executeCommand('cat /var/log/cisco.log')).toMatch(/^\w{3} [ \d]\d \d\d:\d\d:\d\d R1-PROD %SYS-5-CONFIG_I: Configured from console by console$/m);
  }, 60_000);
});
