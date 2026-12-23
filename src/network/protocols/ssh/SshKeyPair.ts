/**
 * SshKeyPair — immutable value object describing a user's SSH key pair.
 *
 * Reference: DESIGN-SSH-SFTP.md section 3.
 */

import type { ISshLocalFs } from './ISshLocalFs';
import { type Result, ok, err } from './Result';
import { keygenPublicBlobOfFile, sshPublicKeyFromBlob } from '@/network/devices/linux/network/SshKeygenMaterial';
import { bytesToBase64 } from '@/crypto/encoding';
import { SshFingerprint } from './SshFingerprint';

export class SshKeyPair {
  constructor(
    public readonly privateKeyPath: string,
    public readonly publicKeyPath: string,
    public readonly publicKeyContent: string,
    public readonly comment: string,
    public readonly algorithm: string,
  ) {}

  get fingerprint(): SshFingerprint {
    return SshFingerprint.fromPublicKey(this.publicKeyContent);
  }

  /**
   * Load a key pair from the user's VFS given the private key path.
   * The public key comes from `${privateKeyPath}.pub`, else from the private file itself (authfile.c, sshkey_load_public).
   */
  static fromVfs(
    vfs: ISshLocalFs,
    privateKeyPath: string,
  ): Result<SshKeyPair> {
    const pubPath = `${privateKeyPath}.pub`;
    const pubContent = vfs.readFile(pubPath);
    const privateContent = vfs.readFile(privateKeyPath);
    if (privateContent === null) {
      return err({
        kind: 'IO_ERROR',
        message: `cannot read private key at ${privateKeyPath}`,
      });
    }
    const publicLine = pubContent ?? publicLineOfPrivateFile(privateContent);
    if (publicLine === null) {
      return err({
        kind: 'IO_ERROR',
        message: `cannot read public key at ${pubPath}`,
      });
    }
    const parsed = parsePublicKeyLine(publicLine.trim());
    return ok(
      new SshKeyPair(
        privateKeyPath,
        pubPath,
        parsed.material,
        parsed.comment,
        parsed.algorithm,
      ),
    );
  }
}

function publicLineOfPrivateFile(material: string): string | null {
  const blob = keygenPublicBlobOfFile(material);
  const publicKey = blob === null ? null : sshPublicKeyFromBlob(blob);
  return blob === null || publicKey === null ? null : `${publicKey.algorithm} ${bytesToBase64(blob)}`;
}

function parsePublicKeyLine(line: string): {
  algorithm: string;
  material: string;
  comment: string;
} {
  const parts = line.split(/\s+/);
  return {
    algorithm: parts[0] ?? 'ssh-ed25519',
    material: parts[1] ?? line,
    comment: parts.slice(2).join(' '),
  };
}

