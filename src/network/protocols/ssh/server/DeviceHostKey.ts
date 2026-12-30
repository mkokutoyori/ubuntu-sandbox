import { SshHostKey, type SshKeyAlgorithm } from '../SshHostKey';

export interface DeviceHostKeySpec {
  readonly algorithm: SshKeyAlgorithm;
  readonly bits?: number;
  readonly origin?: string;
  readonly privateKeyFile?: { readonly tag: string; read(): SshHostKey | null };
}

export class DeviceHostKey {
  private cached: { readonly tag: string; readonly key: SshHostKey } | null = null;

  keyFor(hostname: string, spec: DeviceHostKeySpec): SshHostKey {
    const origin = spec.origin ?? hostname;
    const tag = JSON.stringify([spec.algorithm, spec.bits, origin, spec.privateKeyFile?.tag]);
    if (this.cached?.tag !== tag) {
      this.cached = { tag, key: spec.privateKeyFile?.read() ?? SshHostKey.generate(origin, spec.algorithm, spec.bits) };
    }
    return this.cached.key;
  }
}
