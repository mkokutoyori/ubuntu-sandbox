/**
 * Probe — which inputs collapse repeated messages, and what becomes of the count at the end.
 *
 * Authority: rsyslog v8.2610.0. `runtime/ratelimit.c` (ratelimitGenRepMsg, doLastMessageRepeatedNTimes, ratelimitDestruct),
 * `plugins/imrelp/imrelp.c` (onSyslogRcv: submitMsg2 when the input has no ratelimit.* parameter), `plugins/imfile/imfile.c`
 * (one ratelimiter per file, destroyed with it), `plugins/imuxsock/imuxsock.c` (discardLogSockets).
 *
 * Measured on the parent commit: 3 of the 6 cases fall. The two named "witness:" pass either way: they prove that the
 * reduction itself is on in the lab, on a RELP input with a limit and on a followed file. "a daemon killed on the spot"
 * passes either way too: it pins that a sudden death writes nothing more.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LabHost, LabNetwork, lines, startRsyslog, submitLocal } from './_helpers/rsyslogLab';

const REMOTE = `
$RepeatedMsgReduction on
module(load="imrelp")
template(name="onlyMsg" type="string" string="%msg%\\n")
if $inputname == "imrelp" then action(type="omfile" file="/var/log/remote.log" template="onlyMsg")
`;
const SENDER = 'module(load="omrelp")\naction(type="omrelp" target="10.0.0.2" port="2514" action.resumeRetryCount="-1")';

function relay(input: string): string[] {
  const net = new LabNetwork();
  const client = new LabHost('10.0.0.1', net);
  const server = new LabHost('10.0.0.2', net);
  startRsyslog(server, `${REMOTE}${input}`);
  const sender = startRsyslog(client, SENDER);
  for (const text of ['same', 'same', 'same', 'other']) {
    submitLocal(sender, `<13>Oct 19 12:00:01 ubuntu app: ${text}`);
    client.advance(1000);
  }
  return lines(server.fileSystem.get('/var/log/remote.log') ?? null).map((line) => line.trim());
}

describe('a collector fed by RELP', () => {
  it('writes every message, although $RepeatedMsgReduction is on', () => {
    expect(relay('input(type="imrelp" port="2514")')).toEqual(['same', 'same', 'same', 'other']);
  });

  it('witness: collapses them once the input has a rate limit of its own', () => {
    expect(relay('input(type="imrelp" port="2514" ratelimit.interval="600" ratelimit.burst="100")'))
      .toEqual(['same', 'message repeated 2 times: [ same]', 'other']);
  });
});

describe('a machine with the Ubuntu configuration', () => {
  let machine: LinuxServer;
  let clock: VirtualTimeScheduler;

  beforeEach(() => {
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    machine = new LinuxServer('linux-server', 'web');
    machine.powerOn();
  });

  const run = async (command: string): Promise<string> => {
    const output = await machine.executeCommand(command);
    clock.advance(2000);
    return output;
  };
  const written = async (tag: string): Promise<string[]> =>
    (await run(`grep ' ${tag}' /var/log/syslog`)).split('\n').filter(Boolean).map((line) => line.slice(line.indexOf(`${tag}:`)));
  const follow = async (...names: string[]): Promise<void> => {
    await run(`printf '%s\\n' 'module(load="imfile")' ${names.map((name) => `'input(type="imfile" file="/var/log/${name}.txt" tag="${name}:")'`).join(' ')} > /etc/rsyslog.d/60-suivi.conf`);
    for (const name of names) await run(`touch /var/log/${name}.txt`);
    await run('systemctl restart rsyslog');
  };

  it('witness: three equal lines of a followed file become one line and a count when the fourth differs', async () => {
    await follow('alpha');
    await run('echo same >> /var/log/alpha.txt; echo same >> /var/log/alpha.txt; echo same >> /var/log/alpha.txt; echo other >> /var/log/alpha.txt');
    expect(await written('alpha')).toEqual(['alpha: same', 'alpha: message repeated 2 times: [same]', 'alpha: other']);
  });

  it('the count held back is written when the daemon stops', async () => {
    await follow('alpha');
    await run('echo same >> /var/log/alpha.txt; echo same >> /var/log/alpha.txt; echo same >> /var/log/alpha.txt');
    expect(await written('alpha')).toEqual(['alpha: same']);
    await run('systemctl stop rsyslog');
    expect(await written('alpha')).toEqual(['alpha: same', 'alpha: message repeated 2 times: [same]']);
  });

  it('a daemon killed on the spot takes the count with it: restarted by systemd, it reads the file again from the start', async () => {
    await follow('alpha');
    await run('echo same >> /var/log/alpha.txt; echo same >> /var/log/alpha.txt; echo same >> /var/log/alpha.txt');
    await run('pkill -KILL rsyslogd');
    expect(await written('alpha')).toEqual(['alpha: same', 'alpha: same']);
  });

  it('each followed file counts for itself: a line of one does not close the series of the other', async () => {
    await follow('alpha', 'beta');
    await run('echo same >> /var/log/alpha.txt; echo same >> /var/log/alpha.txt; echo between >> /var/log/beta.txt; echo same >> /var/log/alpha.txt; echo other >> /var/log/alpha.txt');
    expect(await written('alpha')).toEqual(['alpha: same', 'alpha: message repeated 2 times: [same]', 'alpha: other']);
  });
});
