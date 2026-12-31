import { materialToEcPrivate } from '@/crypto/ecc';
import { materialToPrivateKey } from '@/crypto/rsa';
import { isEcdsaAlgorithm, keygenAlgorithmFor } from '@/network/devices/linux/network/SshKeygenMaterial';
import { ecKeySizeOf } from '@/network/devices/router/pki/EcKeyPairs';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { rawKeyOf } from '@/network/pki/rawKeys';
import { SshHostKey } from '@/network/protocols/ssh/SshHostKey';

function converted(key: PkiPrivateKey, comment: string): SshHostKey | null {
  const rsa = materialToPrivateKey(key.material);
  if (rsa !== null) return SshHostKey.ofRsa(rsa, comment);
  const elliptic = materialToEcPrivate(key.material);
  const algorithm = elliptic === null ? undefined : keygenAlgorithmFor('ecdsa', ecKeySizeOf(key) ?? undefined);
  if (elliptic !== null && algorithm !== undefined && isEcdsaAlgorithm(algorithm)) return SshHostKey.ofPrivateKey({ algorithm, q: elliptic.curve.encodePoint(elliptic.point), d: elliptic.scalar, comment });
  const raw = rawKeyOf(key.material);
  return raw?.algorithm === 'ed25519' && raw.secret !== null ? SshHostKey.ofPrivateKey({ algorithm: 'ssh-ed25519', seed: raw.secret, publicKey: raw.point, comment }) : null;
}

export class AsaSshHostKeys {
  private readonly made = new Map<string, SshHostKey | null>();

  of(key: PkiPrivateKey, comment: string): SshHostKey | null {
    if (!this.made.has(key.material)) this.made.set(key.material, converted(key, comment));
    return this.made.get(key.material)!;
  }
}
