/**
 * Probe — RELP: `src/network/rsyslog/relp/`, `modules/Imrelp.ts`, `modules/Omrelp.ts`, and the package `rsyslog-relp`.
 *
 * Authority: librelp v1.10.0 (relpframe.c, relpsess.c, copen.c, cclose.c, scsyslog.c, scrsp.c, relpsrv.c, tcp.c) and
 * rsyslog v8.2610.0 (plugins/imrelp/imrelp.c, plugins/omrelp/omrelp.c, action.c actionDoRetry). Packages: packages.ubuntu.com,
 * file lists of `rsyslog-relp` and `librelp0` for jammy.
 *
 * Measured on the parent commit: neither module exists, so every case falls but the one named "witness:", which sends the
 * same burst over plain TCP and loses it: it proves that the collector outage of the lab is a real loss without RELP.
 *
 * The case "a refused sender whose action has its own queue" was added later (action.c actionCommitAllDirect commits only the actions whose queue is
 * Direct): it falls alone when the main queue also commits the actions that have a queue of their own.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { StreamConnection } from '@/network/rsyslog/engine/Host';
import { LabHost, LabNetwork, lines, startRsyslog, submitLocal, type LabEngine } from './_helpers/rsyslogLab';

const OPEN = 'relp_version=0\nrelp_software=librelp,1.10.0,http://librelp.adiscon.com\ncommands=syslog';
const COLLECTOR = `
module(load="imrelp")
input(type="imrelp" port="2514")
template(name="onlyMsg" type="string" string="%msg%\\n")
if $inputname == "imrelp" then action(type="omfile" file="/var/log/remote.log" template="onlyMsg")
`;
const SENDER = 'module(load="omrelp")\nif $inputname == "imuxsock" then action(type="omrelp" target="10.0.0.2" port="2514" template="RSYSLOG_ForwardFormat" action.resumeRetryCount="-1")';

const internal = (host: LabHost): string[] => host.libcSyslog.map((entry) => entry.message);
const told = (lab: LabEngine): string => [...lab.loader.log.lines(), ...lab.internalMessages.map((entry) => entry.text)].join('\n');
const remote = (host: LabHost): string[] => lines(host.fileSystem.get('/var/log/remote.log') ?? null).map((line) => line.trim());
const frame = (transaction: number, command: string, data = ''): string =>
  `${transaction} ${command} ${data.length}${data === '' ? '' : ` ${data}`}\n`;
const say = (cli: LabEngine, text: string): void => {
  submitLocal(cli, `<13>Oct 19 12:00:01 ubuntu app: ${text}`);
  cli.host.advance(1000);
};

function machines(senderConfig: string, collectorConfig = COLLECTOR): { net: LabNetwork; client: LabHost; server: LabHost; cli: LabEngine; srv: LabEngine } {
  const net = new LabNetwork();
  const client = new LabHost('10.0.0.1', net);
  const server = new LabHost('10.0.0.2', net);
  const srv = startRsyslog(server, collectorConfig);
  return { net, client, server, srv, cli: startRsyslog(client, senderConfig) };
}

function rawClient(net: LabNetwork, collector: LabHost): { connection: StreamConnection; received: () => string } {
  const peer = new LabHost('10.0.0.9', net);
  const connection = peer.network.connectStream(collector.address, 2514);
  if ('errno' in connection) throw new Error(connection.errno);
  return { connection, received: () => (connection as unknown as { receivedText(): string }).receivedText() };
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('the protocol on the wire', () => {
  it('the client opens the session, then numbers each message', () => {
    const { server, cli } = machines(SENDER);
    say(cli, 'one');
    say(cli, 'two');
    const sent = server.tcpAccepted[0].receivedText();
    const messages = ['one', 'two'].map((text) => `<13>2026-10-19T12:00:01+00:00 ubuntu app: ${text}`);
    expect(sent).toBe(frame(1, 'open', OPEN) + frame(2, 'syslog', messages[0]) + frame(3, 'syslog', messages[1]));
    expect(remote(server)).toEqual(['one', 'two']);
  });

  it('the collector answers 200 OK to the opening, to every message and to the closing', () => {
    const { net, server } = machines('');
    const raw = rawClient(net, server);
    raw.connection.write(bytes(frame(1, 'open', OPEN) + frame(2, 'syslog', '<13>Oct 19 12:00:01 web app: raw') + frame(3, 'close')));
    expect(raw.received()).toBe(frame(1, 'rsp', `200 OK\n${OPEN}`) + frame(2, 'rsp', '200 OK') + frame(3, 'rsp') + frame(0, 'serverclose'));
    expect(remote(server)).toEqual(['raw']);
  });

  it('a frame cut anywhere between two segments is put back together', () => {
    const { net, server } = machines('');
    const raw = rawClient(net, server);
    for (const octet of bytes(frame(1, 'open', OPEN) + frame(2, 'syslog', '<13>Oct 19 12:00:01 web app: sliced'))) raw.connection.write(Uint8Array.of(octet));
    expect(remote(server)).toEqual(['sliced']);
  });

  it('a message sent before the opening is refused, and a client that does not offer syslog is turned away', () => {
    const { net, server } = machines('');
    const early = rawClient(net, server);
    early.connection.write(bytes(frame(1, 'syslog', '<13>x')));
    expect(early.received()).toBe(frame(1, 'rsp', '500 command disabled'));
    const poor = rawClient(net, server);
    poor.connection.write(bytes(frame(1, 'open', 'relp_version=0')));
    expect(poor.received()).toBe(frame(1, 'rsp', '500 required command not supported by client') + frame(0, 'serverclose'));
    expect(remote(server)).toEqual([]);
  });

  it('a transaction number out of sequence ends the session', () => {
    const { net, server } = machines('');
    const raw = rawClient(net, server);
    raw.connection.write(bytes(frame(1, 'open', OPEN) + frame(7, 'syslog', '<13>x')));
    expect(raw.received()).toBe(frame(1, 'rsp', `200 OK\n${OPEN}`) + frame(0, 'serverclose'));
    expect(raw.connection.closedByPeer).toBe(true);
  });

  it('a client that vanishes is reported with its address', () => {
    const { net, server } = machines('');
    const raw = rawClient(net, server);
    raw.connection.write(bytes(frame(1, 'open', OPEN)));
    raw.connection.close();
    expect(internal(server).join('\n')).toContain(
      "imrelp[2514]: error 'server closed relp session, session broken', object  'lstn 2514: conn to clt 10.0.0.9/10.0.0.9' - input may not work as intended",
    );
  });
});

describe('losing and finding the collector again', () => {
  it('the frame a dying collector never acknowledged is sent again to the next one', () => {
    const net = new LabNetwork();
    const client = new LabHost('10.0.0.1', net);
    const mute = new LabHost('10.0.0.2', net);
    const accepted: StreamConnection[] = [];
    const listening = mute.network.listenStream(2514, null, { family: 'unspecified' } as never, (connection) => {
      accepted.push(connection);
      connection.write(bytes(frame(1, 'rsp', `200 OK\n${OPEN}`)));
    });
    const cli = startRsyslog(client, SENDER);
    say(cli, 'swallowed');
    expect((accepted[0] as unknown as { receivedText(): string }).receivedText()).toContain('app: swallowed');
    for (const listener of listening.listeners) listener.close();
    accepted[0].close();
    startRsyslog(mute, COLLECTOR);
    say(cli, 'after');
    client.advance(60_000);
    expect(remote(mute)).toEqual(['swallowed', 'after']);
    expect(internal(client).join('\n')).toContain('librelp error 10007[connection broken] forwarding to server 10.0.0.2:2514 - suspending');
  });

  it('nothing is lost nor doubled when the collector stops cleanly and comes back', () => {
    const { client, server, cli, srv } = machines(SENDER);
    say(cli, 'before');
    srv.engine.stop();
    for (const text of ['down 1', 'down 2']) say(cli, text);
    expect(internal(client).join('\n')).toContain('librelp error 10008 forwarding to server 10.0.0.2:2514 - suspending');
    startRsyslog(server, COLLECTOR);
    client.advance(600_000);
    expect(remote(server)).toEqual(['before', 'down 1', 'down 2']);
  });

  it('a collector absent from the start is told once, and receives everything when it appears', () => {
    const net = new LabNetwork();
    const client = new LabHost('10.0.0.1', net);
    const server = new LabHost('10.0.0.2', net);
    const cli = startRsyslog(client, SENDER);
    for (const text of ['one', 'two']) say(cli, text);
    client.advance(30_000);
    expect(internal(client).filter((line) => line.includes('omrelp: could not connect to remote server, librelp error 10014'))).toHaveLength(1);
    startRsyslog(server, COLLECTOR);
    client.advance(600_000);
    expect(remote(server)).toEqual(['one', 'two']);
  });

  it('a collector that stops answering fills the window, then times out', () => {
    const net = new LabNetwork();
    const client = new LabHost('10.0.0.1', net);
    const mute = new LabHost('10.0.0.2', net);
    mute.network.listenStream(2514, null, { family: 'unspecified' } as never, (connection) => connection.write(bytes(frame(1, 'rsp', `200 OK\n${OPEN}`))));
    const cli = startRsyslog(client, SENDER.replace('port="2514"', 'port="2514" windowSize="2" timeout="10"'));
    for (const text of ['a', 'b', 'c']) submitLocal(cli, `<13>Oct 19 12:00:01 ubuntu app: ${text}`);
    client.advance(5_000);
    expect(internal(client).join('\n')).not.toContain('10015');
    client.advance(10_000);
    expect(internal(client).join('\n')).toContain("error 'error waiting on required session state, session broken', object  'conn to srvr 10.0.0.2:2514'");
    expect(internal(client).join('\n')).toContain('librelp error 10015 forwarding to server 10.0.0.2:2514 - suspending');
  });
});

describe('the configuration', () => {
  it('imrelp without an input, and with an unusable port', () => {
    const net = new LabNetwork();
    const alone = new LabHost('10.0.0.2', net);
    const lone = startRsyslog(alone, 'module(load="imrelp")\n*.* /var/log/x');
    expect(told(lone)).toContain('imrelp: no RELP listener defined, module can not run.');
    const busy = new LabHost('10.0.0.3', net);
    busy.busyPorts.add(2514);
    const refused = startRsyslog(busy, COLLECTOR);
    expect(told(refused)).toContain("imrelp[2514]: error 'error while binding relp tcp socket on port '2514'', object  'lstn 2514' - input may not work as intended");
    expect(told(refused)).toContain('imrelp: could not activate relp listener, code 10005');
  });

  it('the old selector form and the old directive still work', () => {
    const { server, cli } = machines(
      '$ModLoad omrelp\n:inputname, isequal, "imuxsock" :omrelp:10.0.0.2:2514;RSYSLOG_ForwardFormat',
      '$ModLoad imrelp\n$InputRELPServerRun 2514\n:inputname, isequal, "imrelp" /var/log/remote.log',
    );
    say(cli, 'legacy');
    expect(remote(server)[0]).toMatch(/ubuntu app: legacy$/);
  });

  it('a wrong authentication mode, flow control or oversize mode is told', () => {
    const { cli, srv } = machines(
      'module(load="omrelp")\naction(type="omrelp" target="10.0.0.2" tls="on" tls.authmode="anon")\n*.* /var/log/x',
      'module(load="imrelp")\ninput(type="imrelp" port="2514" flowcontrol="hard" oversizemode="cut")\n*.* /var/log/x',
    );
    expect(told(cli)).toContain("omrelp: invalid auth mode 'anon'");
    expect(told(srv)).toContain("imrelp: wrong flowcontrol parameter value 'hard', using default: 'light'; possible values: 'no', 'light', 'full'");
    expect(told(srv)).toContain('imrelp: wrong oversizeMode parameter value cut, using default: truncate');
  });

  it('an oversized frame is cut, refused or kept as oversizeMode says', () => {
    const outcome = (mode: string): { stored: number; said: string; closed: boolean } => {
      const { net, server } = machines('', `global(maxMessageSize="200")\n${COLLECTOR.replace('port="2514"', `port="2514" maxdatasize="300" oversizemode="${mode}"`)}`);
      const raw = rawClient(net, server);
      raw.connection.write(bytes(frame(1, 'open', OPEN) + frame(2, 'syslog', `<13>Oct 19 12:00:01 web app: ${'x'.repeat(400)}`)));
      return { stored: remote(server).length, said: internal(server).join('\n'), closed: raw.connection.closedByPeer };
    };
    expect(outcome('truncate')).toMatchObject({ closed: false, said: expect.stringContaining('configured max 300 -frame will be truncated, but session continues') });
    expect(outcome('accept')).toMatchObject({ closed: false, said: expect.stringContaining('-frame will still be accepted and session continues.') });
    expect(outcome('abort')).toMatchObject({ stored: 0, closed: true, said: expect.stringContaining('-session will be closed (aborted)') });
  });

  it('impstats counts what each listener submitted', () => {
    const { client, server, cli } = machines(SENDER, `module(load="impstats" interval="10" log.syslog="off" log.file="/var/log/stats")\n${COLLECTOR}`);
    say(cli, 'counted');
    client.advance(1000);
    server.advance(11_000);
    expect(server.fileSystem.get('/var/log/stats')).toMatch(/imrelp\(2514\): origin=imrelp submitted=1/);
  });
});

describe('two Ubuntu servers', () => {
  let web: LinuxServer;
  let logs: LinuxServer;
  let clock: VirtualTimeScheduler;

  beforeEach(() => {
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
    logs = new LinuxServer('linux-server', 'logs');
    web = new LinuxServer('linux-server', 'web');
    [logs, web].forEach((server, index) => {
      server.getPort('eth0')!.configureIP(new IPAddress(`10.0.0.${index + 1}`), new SubnetMask('255.255.255.0'));
      new Cable(`c${index}`).connect(server.getPort('eth0')!, sw.getPorts()[index]);
    });
  });

  const configure = async (server: LinuxServer, text: string): Promise<void> => {
    await server.executeCommand(`cat > /etc/rsyslog.d/60-relp.conf <<'EOF'\n${text}\nEOF`);
    await server.executeCommand('systemctl restart rsyslog');
  };
  const store = 'action(type="omfile" file="/var/log/remote.log")';

  it('the module comes with the package rsyslog-relp and leaves with it', async () => {
    await logs.executeCommand('echo \'module(load="imrelp")\' > /etc/rsyslog.d/60-relp.conf');
    expect(await logs.executeCommand('rsyslogd -N1 2>&1')).toContain("could not load module 'imrelp'");
    expect(await logs.executeCommand('apt-get install -y rsyslog-relp')).toContain('Setting up librelp0 (1.10.0-1ubuntu2)');
    expect((await logs.executeCommand('dpkg -S /usr/lib/x86_64-linux-gnu/rsyslog/imrelp.so')).trim()).toBe('rsyslog-relp: /usr/lib/x86_64-linux-gnu/rsyslog/imrelp.so');
    expect(await logs.executeCommand('rsyslogd -N1 2>&1')).not.toContain('could not load module');
    await logs.executeCommand('apt-get remove -y rsyslog-relp');
    expect(await logs.executeCommand('ls /usr/lib/x86_64-linux-gnu/rsyslog')).not.toContain('relp');
  });

  it('messages written while the collector is without power all arrive', async () => {
    for (const server of [logs, web]) await server.executeCommand('apt-get install -y rsyslog-relp');
    await configure(logs, `module(load="imrelp")\ninput(type="imrelp" port="2514")\nif $inputname == "imrelp" then ${store}`);
    await configure(web, 'module(load="omrelp")\naction(type="omrelp" target="10.0.0.1" port="2514" action.resumeRetryCount="-1" queue.type="LinkedList")');
    await web.executeCommand('logger -t app before');
    clock.advance(2_000);
    expect(await logs.executeCommand('grep -c "app: before" /var/log/remote.log')).toBe('1');
    expect(await logs.executeCommand('ss -tln')).toMatch(/:2514/);
    logs.powerOff();
    for (const text of ['dark1', 'dark2', 'dark3']) await web.executeCommand(`logger -t app ${text}`);
    clock.advance(5_000);
    logs.powerOn();
    expect(await logs.executeCommand('grep -c "session broken" /var/log/syslog')).toBe('0');
    clock.advance(120_000);
    await web.executeCommand('logger -t app after');
    clock.advance(120_000);
    const kept = await logs.executeCommand('grep -o "app: .*" /var/log/remote.log | sort -u');
    expect(kept.split('\n')).toEqual(['app: after', 'app: before', 'app: dark1', 'app: dark2', 'app: dark3']);
  });

  describe('over TLS', () => {
    const PKI = '/etc/relp';
    const tls = (name: string, peer: string, mode = 'name'): string =>
      `tls="on" tls.cacert="${PKI}/ca.crt" tls.mycert="${PKI}/${name}.crt" tls.myprivkey="${PKI}/${name}.key" tls.authmode="${mode}" tls.permittedpeer=["${peer}"]`;

    beforeEach(async () => {
      for (const server of [logs, web]) await server.executeCommand('apt-get install -y rsyslog-relp');
      await logs.executeCommand(`mkdir -p ${PKI}`);
      const run = (command: string): Promise<string> => logs.executeCommand(`cd ${PKI} && ${command}`);
      await run('openssl req -x509 -newkey rsa:2048 -keyout ca.key -out ca.crt -days 365 -nodes -subj "/CN=Lab CA" -addext "basicConstraints=critical,CA:TRUE"');
      for (const name of ['logs', 'web']) {
        await run(`openssl req -new -newkey rsa:2048 -nodes -keyout ${name}.key -out ${name}.csr -subj "/CN=${name}.lab"`);
        await run(`printf "subjectAltName=DNS:${name}.lab\\n" > ${name}.ext`);
        await run(`openssl x509 -req -in ${name}.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out ${name}.crt -days 30 -extfile ${name}.ext`);
      }
      await run('chmod 644 *.key');
      await web.executeCommand(`mkdir -p ${PKI}`);
      for (const file of ['ca.crt', 'web.crt', 'web.key']) await web.executeCommand(`cat > ${PKI}/${file} <<'EOF'\n${await logs.executeCommand(`cat ${PKI}/${file}`)}\nEOF`);
    });

    const collect = (peer: string): Promise<void> =>
      configure(logs, `module(load="imrelp")\ninput(type="imrelp" port="2514" ${tls('logs', peer)})\nif $inputname == "imrelp" then ${store}`);
    const send = (options: string): Promise<void> =>
      configure(web, `module(load="omrelp")\naction(type="omrelp" target="10.0.0.1" port="2514" action.resumeRetryCount="-1" ${options})`);

    it('two servers that know each other by name exchange the message', async () => {
      await collect('web.lab');
      await send(tls('web', 'logs.lab'));
      await web.executeCommand('logger -t app secret');
      clock.advance(2_000);
      expect(await logs.executeCommand('grep -c "app: secret" /var/log/remote.log')).toBe('1');
    });

    it('a collector that bears another name disables the action', async () => {
      await collect('web.lab');
      await send(tls('web', 'other.lab'));
      await web.executeCommand('logger -t app secret');
      clock.advance(5_000);
      expect(await web.executeCommand('cat /var/log/syslog')).toContain(
        "omrelp[10.0.0.1:2514]: authentication error 'no permited name found', peer is 'DNSname: logs.lab; DNSname: logs.lab; ' - DISABLING action",
      );
      expect(await logs.executeCommand('grep -c "app: secret" /var/log/remote.log')).not.toBe('1');
    });

    it('a sender the collector does not expect is refused by the collector', async () => {
      await collect('printer.lab');
      await send(tls('web', 'logs.lab'));
      await web.executeCommand('logger -t app secret');
      clock.advance(5_000);
      expect(await logs.executeCommand('cat /var/log/syslog')).toContain("imrelp[2514]: authentication error 'no permited name found', peer is 'DNSname: web.lab; DNSname: web.lab; '");
      expect(await logs.executeCommand('grep -c "app: secret" /var/log/remote.log')).not.toBe('1');
    });

    it('a refused sender whose action has its own queue keeps writing its local log, then sends all once it is accepted', async () => {
      const spooled = `*.* action(type="omrelp" target="10.0.0.1" port="2514" action.resumeRetryCount="-1" queue.type="LinkedList" queue.filename="spool" queue.saveOnShutdown="on" ${tls('web', 'logs.lab')})`;
      await collect('printer.lab');
      await configure(web, `module(load="omrelp")\n${spooled}`);
      await web.executeCommand('systemctl restart rsyslog');
      clock.advance(60_000);
      for (const text of ['first', 'second']) {
        await web.executeCommand(`logger -t app ${text}`);
        clock.advance(2_000);
      }
      expect(await web.executeCommand('grep -c "app: first\\|app: second" /var/log/syslog')).toBe('2');
      await collect('web.lab');
      clock.advance(120_000);
      expect(await logs.executeCommand('grep -c "app: second" /var/log/remote.log')).toBe('1');
    });

    it('a sender without TLS is not understood', async () => {
      await collect('web.lab');
      await send('');
      await web.executeCommand('logger -t app clear');
      clock.advance(5_000);
      expect(await logs.executeCommand('cat /var/log/syslog')).toContain('TLS handshake failed');
      expect(await logs.executeCommand('grep -c "app: clear" /var/log/remote.log')).not.toBe('1');
    });
  });

  it('witness: the same burst over plain TCP loses what was written on the dead connection', async () => {
    await configure(logs, `module(load="imtcp")\ninput(type="imtcp" port="2514")\nif $inputname == "imtcp" then ${store}`);
    await configure(web, '*.* action(type="omfwd" target="10.0.0.1" port="2514" protocol="tcp" action.resumeRetryCount="-1" queue.type="LinkedList")');
    await web.executeCommand('logger -t app before');
    clock.advance(2_000);
    expect(await logs.executeCommand('grep -c "app: before" /var/log/remote.log')).toBe('1');
    logs.powerOff();
    for (const text of ['dark1', 'dark2', 'dark3']) await web.executeCommand(`logger -t app ${text}`);
    clock.advance(5_000);
    logs.powerOn();
    clock.advance(120_000);
    await web.executeCommand('logger -t app after');
    clock.advance(120_000);
    expect(await logs.executeCommand('grep -c "app: after" /var/log/remote.log')).not.toBe('0');
    expect(await logs.executeCommand('grep -c "app: dark1" /var/log/remote.log')).toBe('0');
  });
});
