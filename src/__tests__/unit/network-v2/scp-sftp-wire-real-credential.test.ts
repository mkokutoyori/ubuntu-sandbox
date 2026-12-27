/**
 * scp/sftp shell commands — real-wire transfer when a real credential
 * is offered (audit 03, MAJEUR §4 / Top-10 #3).
 *
 * Before this, `scp`/`sftp` always resolved the remote endpoint straight
 * to the target device's own ISftpFileSystem object (VfsSftpFileSystem
 * wrapping the remote's VirtualFileSystem directly) — a VFS-to-VFS copy,
 * never a byte over TcpSocket.send()/Port/Cable, even though the native
 * SFTP channel (SshChannelManager.openSftp()) already speaks the real
 * SSH_FXP_* wire protocol for interactive `sftp` sessions.
 *
 * `sshpass -p <pw> scp|sftp ...` is the one place scp/sftp can offer a
 * REAL password. When one IS offered, this test proves the transfer
 * goes through a genuine authenticated SshSession + SshSftpChannel
 * (WireSftpFileSystem) — spying on SshSftpChannel.prototype.exchange,
 * the one method every real SSH_FXP_* wire op funnels through. When
 * none is offered and the wire session cannot authenticate, the
 * transfer is refused: the in-memory resolution no longer repairs a
 * failed authentication.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { Equipment } from '@/network';
import { SshSftpChannel } from '@/network/protocols/ssh/channels/SshSftpChannel';
import { SshSession } from '@/network/protocols/ssh/session/SshSession';
import { buildLan, assignIps, type SshLan, PC2_IP } from './ssh-lan-fixtures';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

describe('scp/sftp go over the real wire when sshpass offers a real password', () => {
  let lan: SshLan;

  beforeEach(async () => {
    lan = buildLan();
    await assignIps(lan);
  });

  it('sshpass -p <pw> scp: the transfer is the scp sink protocol on an exec channel, not a direct VFS copy', async () => {
    const spy = vi.spyOn(SshSession.prototype, 'openExecStream');
    await lan.pc1.executeCommand("echo 'hello real wire' > /home/user/payload.txt");

    const out = await lan.pc1.executeCommand(
      `sshpass -p admin scp -o StrictHostKeyChecking=no /home/user/payload.txt user@${PC2_IP}:/home/user/payload.txt`,
    );

    const sinks = spy.mock.calls.filter(([command]) => /^scp .*-t /.test(command));
    expect(sinks.length).toBeGreaterThanOrEqual(1);
    expect(out).not.toMatch(/no route to host/);

    const remoteContent = await lan.pc2.executeCommand('cat /home/user/payload.txt');
    expect(remoteContent.trim()).toBe('hello real wire');

    spy.mockRestore();
  });

  it('sshpass -p <pw> sftp -o StrictHostKeyChecking=no -o BatchMode=no -b <batchfile>: batch commands also go through the real wire channel (plain -b is BatchMode yes and refuses the password, as OpenSSH does)', async () => {
    const spy = vi.spyOn(SshSftpChannel.prototype, 'exchange');
    await lan.pc2.executeCommand("echo 'remote file' > /home/user/remote.txt");
    await lan.pc1.executeCommand(
      "printf 'get /home/user/remote.txt /home/user/fetched.txt\\nbye\\n' > /home/user/batch.sftp",
    );

    const out = await lan.pc1.executeCommand(
      `sshpass -p admin sftp -o StrictHostKeyChecking=no -o BatchMode=no -b /home/user/batch.sftp user@${PC2_IP}`,
    );

    const readCalls = spy.mock.calls.filter(([packet]) => packet.type === 'READ');
    expect(readCalls.length).toBeGreaterThanOrEqual(1);
    expect(out).toContain('sftp> get /home/user/remote.txt /home/user/fetched.txt');

    const localContent = await lan.pc1.executeCommand('cat /home/user/fetched.txt');
    expect(localContent.trim()).toBe('remote file');

    spy.mockRestore();
  });

  it('wrong sshpass password is rejected before any transfer (probe unchanged)', async () => {
    const spy = vi.spyOn(SshSftpChannel.prototype, 'exchange');
    await lan.pc1.executeCommand("echo 'should not land' > /home/user/payload2.txt");

    const out = await lan.pc1.executeCommand(
      `sshpass -p totally-wrong scp -o StrictHostKeyChecking=no /home/user/payload2.txt user@${PC2_IP}:/home/user/should-not-land.txt`,
    );

    expect(out).toMatch(/Permission denied/i);
    expect(spy).not.toHaveBeenCalled();
    const exists = await lan.pc2.executeCommand('test -f /home/user/should-not-land.txt && echo yes || echo no');
    expect(exists.trim()).toBe('no');

    spy.mockRestore();
  });

  it('plain scp (no credential offered) is refused — no in-memory fallback', async () => {
    const spy = vi.spyOn(SshSftpChannel.prototype, 'exchange');
    await lan.pc1.executeCommand("echo 'plain path' > /home/user/plain.txt");

    const out = await lan.pc1.executeCommand(
      `scp /home/user/plain.txt user@${PC2_IP}:/home/user/plain.txt`,
    );

    expect(out).toMatch(/Permission denied/);
    expect(spy).not.toHaveBeenCalled();
    const exists = await lan.pc2.executeCommand('test -f /home/user/plain.txt && echo yes || echo no');
    expect(exists.trim()).toBe('no');

    spy.mockRestore();
  });
});
