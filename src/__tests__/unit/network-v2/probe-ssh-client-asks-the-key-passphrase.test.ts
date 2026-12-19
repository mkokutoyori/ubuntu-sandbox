/**
 * The ssh client loads a passphrase-protected identity the way OpenSSH 8.9p1 sshconnect2.c load_identity_file does. Measured before the
 * fix: once the server accepted an encrypted key, the client printed `Load key "<path>": invalid format` and moved on, although the key
 * was one ssh-keygen had just written. load_identity_file first tries an empty passphrase, then asks "Enter passphrase for key '%s': "
 * up to NumberOfPasswordPrompts times; an empty answer moves on to the next identity, BatchMode stops at the first wrong passphrase,
 * and only a real decoding error prints "Load key \"%s\": <ssherr text>" (ssherr.c: "invalid format", "key encrypted using unsupported
 * cipher"). Without a terminal read_passphrase answers empty, which moves on.
 * Discriminated with git stash on src/network: 2 of the 4 cases fall. Two pass either way: the witness (an unencrypted key logs in) and
 * BatchMode, which moved on before the fix as well (through the invalid-format branch, now through the passphrase one).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const withKey = async (passphrase: string): Promise<(options: string, typed?: string) => Promise<string>> => {
  const { a, b } = linuxPair();
  await a.executeCommand(`ssh-keygen -q -t ed25519 -N '${passphrase}' -f ~/.ssh/id_ed25519`);
  const publicKey = (await a.executeCommand('cat ~/.ssh/id_ed25519.pub')).trim();
  await b.executeCommand(`mkdir -p ~/.ssh && echo '${publicKey}' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`);
  return (options, typed) => a.executeCommand(`ssh -o StrictHostKeyChecking=no ${options} user@10.0.0.2 hostname`, typed);
};

describe('the ssh client asks for the passphrase of an encrypted identity', () => {
  it('WITNESS: an unencrypted key logs in', async () => {
    const ssh = await withKey('');
    expect(await ssh('-o PasswordAuthentication=no')).toMatch(/^B$/m);
  });

  it('an encrypted key logs in with the typed passphrase, after the prompt', async () => {
    const ssh = await withKey('une phrase de passe');
    const out = await ssh('-o PasswordAuthentication=no', 'une phrase de passe');
    expect(out).toMatch(/^Enter passphrase for key '\/home\/user\/\.ssh\/id_ed25519': $/m);
    expect(out).toMatch(/^B$/m);
    expect(out).not.toMatch(/invalid format/);
  });

  it('with nothing typed the key is skipped without an invalid-format warning', async () => {
    const ssh = await withKey('une phrase de passe');
    const out = await ssh('-o PasswordAuthentication=no');
    expect(out).not.toMatch(/invalid format/);
    expect(out).toMatch(/Permission denied \(publickey/);
  });

  it('BatchMode skips the encrypted key without asking', async () => {
    const ssh = await withKey('une phrase de passe');
    const out = await ssh('-o BatchMode=yes', 'une phrase de passe');
    expect(out).not.toMatch(/Enter passphrase/);
    expect(out).toMatch(/Permission denied/);
  });
});
