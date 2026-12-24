/*
 * An action with its own queue that finds its collector gone resumes and goes on at once; it does not sleep
 * action.resumeInterval (30 s) after the resumption, and it does not keep the messages of a suspended action for later.
 * Source: rsyslog v8.2610.0. omfwd's beginTransaction() returns RS_RET_SUSPENDED when the collector closed the socket, so
 * processMsgMain() (runtime/action.c) returns RS_RET_SUSPENDED after the message was already collected; processBatchMain()
 * leaves that element in BATCH_STATE_RDY and goes on; actionCommit() resumes and sends the collected message; and
 * DeleteProcessedBatch() (runtime/queue.c) puts the READY element back in the queue, so that one message is sent twice.
 * No srSleep() lies on that path: the sleeps of actionDoRetryInternal() only follow a resumption that fails. When the
 * retries are exhausted getReturnCode() is RS_RET_ACTION_FAILED, which processBatchMain() marks COMM: the message is gone.
 * Seen in the Syslog book: after `systemctl restart rsyslog` on the collector the first message arrived, and the ones
 * logged in the next 30 seconds stayed on the sender.
 * Measured on the parent commit: 3 of the 4 cases fall. The one that passes either way is the WITNESS (the same exchange
 * without a restart), which proves the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

const COLLECTOR_INPUTS = [
  's/^#module(load="imtcp")/module(load="imtcp")/', 's/^#input(type="imtcp" port="514")/input(type="imtcp" port="514")/',
];

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

async function lab(retries: string): Promise<{ sender: LinuxServer; collector: LinuxServer }> {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const sender = new LinuxServer('linux-server', 'sender', 0, 0);
  const collector = new LinuxServer('linux-server', 'collector', 0, 0);
  [sender, collector].forEach((device, index) => { new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]); });
  sender.getPorts()[0].configureIP(new IPAddress('192.168.100.10'), new SubnetMask('255.255.255.0'));
  collector.getPorts()[0].configureIP(new IPAddress('192.168.100.50'), new SubnetMask('255.255.255.0'));
  [sender, collector, sw].forEach((device) => device.powerOn());
  for (const expression of COLLECTOR_INPUTS) await collector.executeCommand(`sed -i '${expression}' /etc/rsyslog.conf`);
  await collector.executeCommand('systemctl restart rsyslog');
  await sender.executeCommand(
    `echo 'user.* action(type="omfwd" target="192.168.100.50" port="514" protocol="tcp" queue.type="LinkedList" ${retries})' > /etc/rsyslog.d/90-forward.conf`,
  );
  await sender.executeCommand('systemctl restart rsyslog');
  return { sender, collector };
}

async function say(sender: LinuxServer, text: string): Promise<void> {
  await sender.executeCommand(`logger -t probe "${text}"`);
  clock.advance(2_000);
}

const received = async (collector: LinuxServer): Promise<string[]> =>
  (await collector.executeCommand("grep -o 'sender probe: .*' /var/log/syslog")).split('\n').filter(Boolean).map((line) => line.slice('sender probe: '.length));

describe('a queued forwarding action after its collector restarted', () => {
  it('WITNESS: without a restart every message is filed once, in order', async () => {
    const { sender, collector } = await lab('action.resumeRetryCount="-1"');
    for (const text of ['one', 'two', 'three']) await say(sender, text);
    expect(await received(collector)).toEqual(['one', 'two', 'three']);
  }, 30_000);

  it('the messages logged just after the restart arrive at once', async () => {
    const { sender, collector } = await lab('action.resumeRetryCount="-1"');
    await say(sender, 'one');
    await collector.executeCommand('systemctl restart rsyslog');
    for (const text of ['two', 'three', 'four']) await say(sender, text);
    expect([...new Set(await received(collector))]).toEqual(['one', 'two', 'three', 'four']);
  }, 30_000);

  it('the message that met the closed connection is put back in the queue and sent a second time, straight away', async () => {
    const { sender, collector } = await lab('action.resumeRetryCount="-1"');
    await say(sender, 'one');
    await collector.executeCommand('systemctl restart rsyslog');
    for (const text of ['two', 'three']) await say(sender, text);
    expect(await received(collector)).toEqual(['one', 'two', 'two', 'three']);
  }, 30_000);

  it('once the retries are exhausted the message is gone: it is not delivered when the collector comes back', async () => {
    const { sender, collector } = await lab('action.resumeRetryCount="0" action.resumeInterval="5"');
    await say(sender, 'one');
    await collector.executeCommand('systemctl stop rsyslog');
    await say(sender, 'lost');
    await say(sender, 'lost too');
    await collector.executeCommand('systemctl start rsyslog');
    clock.advance(60_000);
    await say(sender, 'after');
    expect(await received(collector)).toEqual(['one', 'after']);
  }, 30_000);
});
