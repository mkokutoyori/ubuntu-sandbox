/**
 * Linux 6.x /proc/sys/net/ipv4/tcp_fastopen (Documentation/networking/ip-sysctl.rst: bit 0 client, bit 1 server, default 1 on Ubuntu) and tcp_syncookies
 * (0, 1 or 2, default 1): the files exist, `sysctl` reads and writes them within their range.
 *
 * Measured on the base: both files were absent ("cannot stat", 2 of 3 cases fall); the witness (tcp_timestamps, a sibling knob) passes either way.
 * Recorded limit: the TCP stack does not send data in the SYN and does not answer a flood with cookies; the values are kept and shown, nothing reads them.
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

describe('tcp_fastopen and tcp_syncookies', () => {
  it('witness: a sibling knob reads its default', async () => {
    const pc = new LinuxPC('linux-pc', 'C', 0, 0);
    expect(await pc.executeCommand('sysctl net.ipv4.tcp_timestamps')).toBe('net.ipv4.tcp_timestamps = 1');
  });

  it('reads the Ubuntu defaults', async () => {
    const pc = new LinuxPC('linux-pc', 'C', 0, 0);
    expect(await pc.executeCommand('sysctl net.ipv4.tcp_fastopen')).toBe('net.ipv4.tcp_fastopen = 1');
    expect(await pc.executeCommand('sysctl net.ipv4.tcp_syncookies')).toBe('net.ipv4.tcp_syncookies = 1');
  });

  it('writes within the range and refuses beyond it', async () => {
    const pc = new LinuxPC('linux-pc', 'C', 0, 0);
    await pc.executeCommand('sudo sysctl -w net.ipv4.tcp_fastopen=3');
    expect(await pc.executeCommand('cat /proc/sys/net/ipv4/tcp_fastopen')).toBe('3');
    expect(await pc.executeCommand('sudo sysctl -w net.ipv4.tcp_syncookies=7')).toContain('Invalid argument');
  });
});
