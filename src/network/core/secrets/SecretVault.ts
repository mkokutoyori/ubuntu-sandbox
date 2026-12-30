import { decryptType6, decryptType7, encryptType6, encryptType7, hexToBytes, md5Hex } from '@/crypto';
import { isSealed, type SealedSecret, type SharedSecret } from './SharedSecret';

export interface SecretSlot {
  readonly owner: string;
  read(): SharedSecret | undefined;
  write(secret: SharedSecret): void;
  readonly obfuscable?: boolean;
}

export const MASTER_KEY_MIN_LENGTH = 8;

export function slotOf<K extends string>(owner: string, holder: { [P in K]?: SharedSecret }, field: K, obfuscable = false): SecretSlot {
  return { owner, obfuscable, read: () => holder[field], write: (secret) => { holder[field] = secret; } };
}

function openType7(cipher: string): string | null {
  try { return decryptType7(cipher); } catch { return null; }
}

export class SecretVault {
  logging = false;
  private aes = false;
  private masterKey: string | null = null;
  private readonly applications = new Map<string, () => Iterable<SecretSlot>>();

  constructor(private readonly obfuscates: () => boolean) {}

  register(application: string, slots: () => Iterable<SecretSlot>): void { this.applications.set(application, slots); }

  get encrypts(): boolean { return this.aes; }
  get hasMasterKey(): boolean { return this.masterKey !== null; }
  get storedMasterKey(): string | null { return this.masterKey; }
  get lacksMasterKey(): boolean { return this.aes && this.masterKey === null; }

  holds(key: string): boolean { return this.masterKey === key; }

  reveal(secret: SharedSecret): string | null {
    if (!isSealed(secret)) return secret;
    if (secret.type === 7) return openType7(secret.cipher);
    return this.masterKey === null ? null : decryptType6(secret.cipher, this.masterKey);
  }

  open(secret: SharedSecret | undefined): string { return secret === undefined ? '' : this.reveal(secret) ?? ''; }

  enableAes(enabled: boolean): void {
    this.settle();
    this.aes = enabled;
    this.settle();
  }

  changeMasterKey(key: string, reencrypt: boolean): void {
    this.settle();
    const opened = reencrypt ? this.openedType6() : [];
    this.masterKey = key;
    for (const { slot, text } of opened) slot.write(this.sealed(slot, text));
    this.settle();
  }

  forgetMasterKey(): void {
    this.settle();
    this.masterKey = null;
  }

  settle(): void {
    for (const slot of this.slots()) {
      const secret = slot.read();
      if (secret === undefined || secret === '' || isSealed(secret)) continue;
      if (this.aes && this.masterKey !== null) slot.write(this.sealed(slot, secret));
      else if (slot.obfuscable && this.obfuscates()) slot.write({ type: 7, cipher: encryptType7(secret, parseInt(md5Hex(`cisco-type7:${slot.owner}:${secret}`).slice(0, 1), 16)) });
    }
  }

  private openedType6(): Array<{ slot: SecretSlot; text: string }> {
    return [...this.slots()].flatMap((slot) => {
      const secret = slot.read();
      const text = secret !== undefined && isSealed(secret) && secret.type === 6 ? this.reveal(secret) : null;
      return text === null ? [] : [{ slot, text }];
    });
  }

  private sealed(slot: SecretSlot, text: string): SealedSecret {
    const salt = hexToBytes(md5Hex(`cisco-type6:${slot.owner}:${this.masterKey}:${text}`).slice(0, 16));
    return { type: 6, cipher: encryptType6(text, this.masterKey ?? '', salt) };
  }

  private *slots(): Iterable<SecretSlot> {
    for (const slots of this.applications.values()) yield* slots();
  }
}
