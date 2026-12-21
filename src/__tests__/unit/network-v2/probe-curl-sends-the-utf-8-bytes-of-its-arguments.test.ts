/*
 * Probe: curl sends the bytes of its argument vector. A UTF-8 shell hands curl `-d 'é=café'` as the bytes c3 a9 3d 63 61 66 c3 a9 (an argument is a
 * byte string to the kernel), and the request body and its Content-Length are those eight bytes.
 *
 * Measured before the fix (git stash push -- src/network): `curl -v -d 'é=café'` announced `Content-Length: 6` and put e9 3d 63 61 66 e9 on the wire,
 * one Latin-1 byte per character; the literal value of a `-F` part was sent the same way. The listener is `nc -l > file`, whose own conversion is
 * fixed in the same change: it stored each received byte as one character, so c3 a9 came back as c3 83 c2 a9.
 *
 * 4 cases, 3 fall before the fix. Passes either way: the WITNESS (an ASCII body, where characters and bytes coincide). The literal `-F` value read back
 * c3 a9 on the base too, the two defects cancelling (curl sent e9, nc stored it as the character U+00E9); its Content-Length (one byte short of the body
 * that arrives) is what makes it fall. The `-F name=<file` part fell through nc alone: curl already read the file as its bytes.
 */
import { fileTextByteLength } from '@/crypto/encoding';
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

let client: LinuxServer;
let server: LinuxServer;

beforeEach(() => {
  resetCounters(); MACAddress.resetCounter(); resetDeviceCounters(); Logger.reset(); EquipmentRegistry.resetInstance();
  client = new LinuxServer('linux-server', 'client', 0, 0);
  server = new LinuxServer('linux-server', 'server', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  [client, server].forEach((device, index) => new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]));
  const mask = new SubnetMask('255.255.255.0');
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
});

const hexOf = (dump: string): string => dump.split('\n').map((line) => line.slice(10, 49).replace(/ /g, '')).join('');

const capture = async (curlArguments: string): Promise<string> => {
  server.executeCommand('sh -c "nc -l -p 8080 > /tmp/request &"');
  await client.executeCommand(`curl -s -m 1 ${curlArguments} http://10.0.0.2:8080/`);
  return server.executeCommand('cat /tmp/request');
};

describe('curl sends the bytes of its arguments', () => {
  it('WITNESS: an ASCII body goes out as it is typed', async () => {
    const request = await capture("-d 'a=b'");
    expect(request).toContain('Content-Length: 3\r\n');
    expect(request.endsWith('\r\n\r\na=b')).toBe(true);
  });

  it("-d 'é=café' sends the eight UTF-8 bytes, and Content-Length counts them", async () => {
    expect(await capture("-d 'é=café'")).toContain('Content-Length: 8\r\n');
    expect(hexOf(await server.executeCommand('tail -c 8 /tmp/request | xxd'))).toBe('c3a93d636166c3a9');
  });

  it('a literal -F value is sent as its UTF-8 bytes, and Content-Length counts the body that arrives', async () => {
    const request = await capture("-F 'note=é'");
    const head = request.slice(0, request.indexOf('\r\n\r\n') + 4);
    const announced = Number(/Content-Length: (\d+)/.exec(head)?.[1]);
    expect(Number(await server.executeCommand('stat -c %s /tmp/request'))).toBe(fileTextByteLength(head) + announced);
    expect(hexOf(await server.executeCommand('grep -a -A2 \'name="note"\' /tmp/request | tail -1 | xxd'))).toBe('c3a90d0a');
  });

  it('a -F part read from a file keeps the bytes of the file', async () => {
    await client.executeCommand("sh -c \"printf 'café' > /tmp/value\"");
    await capture("-F 'note=</tmp/value'");
    expect(hexOf(await server.executeCommand('grep -a -A2 \'name="note"\' /tmp/request | tail -1 | xxd'))).toBe('636166c3a90d0a');
  });
});
