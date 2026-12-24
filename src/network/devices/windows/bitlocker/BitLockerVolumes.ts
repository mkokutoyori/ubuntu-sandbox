import { pbkdf2 } from '@/crypto/kdf';
import { SHA256 } from '@/crypto/hash';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { newGuid } from '@/powershell/runtime/newGuid';
import { BITLOCKER_ERRORS, type BitLockerError } from './BitLockerErrors';
import { RecoveryPassword } from './RecoveryPassword';

export const BITLOCKER_LOG = 'Microsoft-Windows-BitLocker/BitLocker Management';
export const BITLOCKER_PROVIDER = 'Microsoft-Windows-BitLocker-API';

export const ENCRYPTION_METHODS = ['Aes128', 'Aes256', 'XtsAes128', 'XtsAes256'] as const;
export type EncryptionMethod = typeof ENCRYPTION_METHODS[number];

export type KeyProtectorType = 'Tpm' | 'TpmPin' | 'Password' | 'RecoveryPassword' | 'ExternalKey';
export type VolumeStatus = 'FullyDecrypted' | 'FullyEncrypted' | 'EncryptionInProgress' | 'DecryptionInProgress';

export type KeyProtectorRequest =
  | { readonly type: 'Tpm' }
  | { readonly type: 'TpmPin'; readonly pin: string }
  | { readonly type: 'Password'; readonly password: string }
  | { readonly type: 'RecoveryPassword'; readonly recoveryPassword?: string };

export interface KeyProtector {
  readonly id: string;
  readonly type: KeyProtectorType;
  readonly recoveryPassword?: string;
  readonly salt?: string;
  readonly verifier?: string;
}

interface Conversion {
  readonly direction: 'encrypting' | 'decrypting';
  readonly startedAtMs: number;
  readonly durationMs: number;
}

export interface EncryptedVolumeState {
  readonly letter: string;
  readonly identification: string;
  method: EncryptionMethod;
  usedSpaceOnly: boolean;
  protectors: KeyProtector[];
  conversion?: Conversion;
  awaitingHardwareTest?: boolean;
  suspendedRestarts?: number;
  locked?: boolean;
  autoUnlock?: boolean;
}

export interface BitLockerVolumeView {
  readonly letter: string;
  readonly label: string;
  readonly operatingSystem: boolean;
  readonly capacityBytes: number;
  readonly method: EncryptionMethod | 'None';
  readonly status: VolumeStatus;
  readonly percentage: number;
  readonly usedSpaceOnly: boolean;
  readonly protectors: readonly KeyProtector[];
  readonly protection: 'On' | 'Off' | 'Unknown';
  readonly suspendedRestarts: number;
  readonly locked: boolean;
  readonly autoUnlock: boolean | null;
  readonly autoUnlockKeyStored: boolean;
}

export interface BitLockerHost {
  letters(): readonly string[];
  label(letter: string): string;
  capacityBytes(letter: string): number;
  usedBytes(letter: string): number;
  inUse(letter: string): boolean;
  nowMs(): number;
  log(eventId: number, message: string): void;
}

export type BitLockerOutcome<T> = { readonly value: T } | { readonly error: BitLockerError };

export interface EncryptionRequest {
  readonly method?: EncryptionMethod;
  readonly usedSpaceOnly: boolean;
  readonly skipHardwareTest: boolean;
}

export interface EnableRequest extends EncryptionRequest {
  readonly protector: KeyProtectorRequest;
}

const SYSTEM_LETTER = 'C';
const DEFAULT_METHOD: EncryptionMethod = 'XtsAes128';
const BYTES_PER_MS = (8 * 1024 ** 3) / 240_000;
const VERIFIER_ROUNDS = 1000;
const TPM_BASED: ReadonlySet<KeyProtectorType> = new Set(['Tpm', 'TpmPin']);
const PIN_FORMAT = /^\d{6,20}$/;
const MINIMUM_PASSPHRASE = 8;

const DONE = { value: undefined } as const;

function verifierOf(password: string, salt: string): string {
  return bytesToHex(pbkdf2(SHA256, utf8ToBytes(password), hexToBytes(salt), VERIFIER_ROUNDS, 32));
}

export class BitLockerVolumes {
  private readonly volumes = new Map<string, EncryptedVolumeState>();

  constructor(private readonly host: BitLockerHost) {}

  isLocked(letter: string): boolean { return this.volumes.get(letter.toUpperCase())?.locked === true; }

  list(): BitLockerVolumeView[] {
    return this.host.letters().map(letter => this.view(letter));
  }

  find(letter: string): BitLockerVolumeView | null {
    const wanted = letter.toUpperCase();
    return this.host.letters().includes(wanted) ? this.view(wanted) : null;
  }

  enable(letter: string, request: EnableRequest): BitLockerOutcome<KeyProtector> {
    const outcome = this.addProtector(letter, request.protector);
    if ('error' in outcome) return outcome;
    this.start(letter, request);
    return { value: outcome.value.added };
  }

  start(letter: string, request: EncryptionRequest): BitLockerOutcome<void> {
    const state = this.settled(letter);
    if (state === null || state.protectors.length === 0) return { error: BITLOCKER_ERRORS.KEY_REQUIRED };
    if (state.locked) return { error: BITLOCKER_ERRORS.LOCKED_VOLUME };
    if (this.holdsCiphertext(state) && state.conversion?.direction !== 'decrypting') {
      delete state.suspendedRestarts;
      return DONE;
    }
    state.method = request.method ?? DEFAULT_METHOD;
    state.usedSpaceOnly = request.usedSpaceOnly;
    if (letter === SYSTEM_LETTER && !request.skipHardwareTest) state.awaitingHardwareTest = true;
    else this.startEncrypting(state);
    return DONE;
  }

  disable(letter: string): BitLockerOutcome<void> {
    const state = this.settled(letter);
    if (state === null) return DONE;
    if (state.locked) return { error: BITLOCKER_ERRORS.LOCKED_VOLUME };
    if (letter === SYSTEM_LETTER && this.anyAutoUnlock()) return { error: BITLOCKER_ERRORS.AUTOUNLOCK_ENABLED };
    const percentage = this.percentageOf(state);
    for (const protector of state.protectors) this.logRemoval(state, protector);
    state.protectors = [];
    delete state.autoUnlock;
    delete state.suspendedRestarts;
    if (state.awaitingHardwareTest || percentage === 0) {
      this.volumes.delete(letter);
      return DONE;
    }
    state.conversion = { direction: 'decrypting', startedAtMs: this.host.nowMs(), durationMs: this.conversionMs(state) * percentage / 100 };
    return DONE;
  }

  addProtector(letter: string, request: KeyProtectorRequest): BitLockerOutcome<{ added: KeyProtector; replaced: readonly KeyProtector[] }> {
    const existing = this.settled(letter);
    if (existing?.locked) return { error: BITLOCKER_ERRORS.LOCKED_VOLUME };
    const added = this.protectorFor(letter, request, existing?.protectors ?? []);
    if ('error' in added) return added;
    const state: EncryptedVolumeState = existing ?? {
      letter, identification: newGuid(), method: DEFAULT_METHOD, usedSpaceOnly: false, protectors: [], awaitingHardwareTest: false,
    };
    this.volumes.set(letter, state);
    return { value: { added: added.value, replaced: this.attach(state, added.value) } };
  }

  removeProtector(letter: string, id: string): BitLockerOutcome<void> {
    const state = this.settled(letter);
    const protector = state?.protectors.find(entry => entry.id.toLowerCase() === id.toLowerCase());
    if (state === null || protector === undefined) return { error: BITLOCKER_ERRORS.PROTECTOR_NOT_FOUND };
    if (state.locked) return { error: BITLOCKER_ERRORS.LOCKED_VOLUME };
    state.protectors = state.protectors.filter(entry => entry !== protector);
    if (protector.type === 'ExternalKey') delete state.autoUnlock;
    if (state.protectors.length === 0 && !this.holdsCiphertext(state)) this.volumes.delete(letter);
    this.logRemoval(state, protector);
    return DONE;
  }

  lock(letter: string, force: boolean): BitLockerOutcome<void> {
    if (letter === SYSTEM_LETTER) return { error: BITLOCKER_ERRORS.NOT_DATA_VOLUME };
    const state = this.settled(letter);
    if (state === null || state.protectors.length === 0 || !this.holdsCiphertext(state)) return { error: BITLOCKER_ERRORS.NOT_ENCRYPTED };
    if (!force && this.host.inUse(letter)) return { error: BITLOCKER_ERRORS.ACCESS_DENIED };
    state.locked = true;
    return DONE;
  }

  unlockWithPassword(letter: string, password: string): BitLockerOutcome<void> {
    return this.unlock(letter, protector => protector.type === 'Password'
      && protector.salt !== undefined && verifierOf(password, protector.salt) === protector.verifier);
  }

  unlockWithRecoveryPassword(letter: string, text: string): BitLockerOutcome<void> {
    const typed = RecoveryPassword.tryParse(text);
    if (typed === null) return { error: BITLOCKER_ERRORS.INVALID_PASSWORD_FORMAT };
    return this.unlock(letter, protector => protector.type === 'RecoveryPassword' && protector.recoveryPassword === typed.toString());
  }

  suspend(letter: string, restarts: number): BitLockerOutcome<void> {
    const state = this.settled(letter);
    if (state === null) return { error: BITLOCKER_ERRORS.NOT_ENCRYPTED };
    if (state.locked) return { error: BITLOCKER_ERRORS.LOCKED_VOLUME };
    state.suspendedRestarts = restarts;
    return DONE;
  }

  resume(letter: string): BitLockerOutcome<void> {
    const state = this.settled(letter);
    if (state === null) return { error: BITLOCKER_ERRORS.NOT_ENCRYPTED };
    if (state.locked) return { error: BITLOCKER_ERRORS.LOCKED_VOLUME };
    delete state.suspendedRestarts;
    return DONE;
  }

  enableAutoUnlock(letter: string): BitLockerOutcome<void> {
    if (letter === SYSTEM_LETTER) return { error: BITLOCKER_ERRORS.NOT_DATA_VOLUME };
    const state = this.settled(letter);
    if (state === null) return { error: BITLOCKER_ERRORS.NOT_ENCRYPTED };
    if (state.locked) return { error: BITLOCKER_ERRORS.LOCKED_VOLUME };
    if (!this.systemIsProtected()) return { error: BITLOCKER_ERRORS.OS_NOT_PROTECTED };
    if (state.autoUnlock) return { error: BITLOCKER_ERRORS.VOLUME_BOUND_ALREADY };
    state.autoUnlock = true;
    this.attach(state, { id: bracedGuid(), type: 'ExternalKey' });
    return DONE;
  }

  disableAutoUnlock(letter: string): BitLockerOutcome<void> {
    const state = this.settled(letter);
    const key = state?.protectors.find(protector => protector.type === 'ExternalKey');
    if (state === null || !state.autoUnlock || key === undefined) return { error: BITLOCKER_ERRORS.VOLUME_NOT_BOUND };
    return this.removeProtector(letter, key.id);
  }

  clearAutoUnlock(): void {
    for (const letter of [...this.volumes.keys()]) if (this.volumes.get(letter)?.autoUnlock) this.disableAutoUnlock(letter);
  }

  completeAtBoot(): void {
    for (const letter of [...this.volumes.keys()]) {
      const state = this.settled(letter);
      if (state === null) continue;
      if (state.awaitingHardwareTest && state.protectors.some(protector => TPM_BASED.has(protector.type))) this.startEncrypting(state);
      if (letter !== SYSTEM_LETTER && state.protectors.length > 0 && state.suspendedRestarts === undefined && this.holdsCiphertext(state)) {
        state.locked = !(state.autoUnlock && this.systemIsProtected());
      }
      if (state.suspendedRestarts !== undefined && state.suspendedRestarts > 0) {
        state.suspendedRestarts -= 1;
        if (state.suspendedRestarts === 0) delete state.suspendedRestarts;
      }
    }
  }

  export(): EncryptedVolumeState[] {
    return [...this.volumes.keys()].flatMap(letter => {
      const state = this.settled(letter);
      return state === null ? [] : [structuredClone(state)];
    });
  }

  restore(states: readonly EncryptedVolumeState[]): void {
    this.volumes.clear();
    for (const state of states) this.volumes.set(state.letter, structuredClone(state));
  }

  private view(letter: string): BitLockerVolumeView {
    const state = this.settled(letter);
    const operatingSystem = letter === SYSTEM_LETTER;
    const percentage = state === null ? 0 : this.percentageOf(state);
    const locked = state?.locked === true;
    return {
      letter, operatingSystem, locked, percentage,
      label: this.host.label(letter),
      capacityBytes: this.host.capacityBytes(letter),
      method: state === null || (percentage === 0 && state.conversion === undefined) ? 'None' : state.method,
      status: this.statusOf(state, percentage),
      usedSpaceOnly: state?.usedSpaceOnly === true,
      protectors: state?.protectors ?? [],
      protection: locked ? 'Unknown' : this.isProtected(state) ? 'On' : 'Off',
      suspendedRestarts: state?.suspendedRestarts ?? 0,
      autoUnlock: operatingSystem || state === null ? null : state.autoUnlock === true,
      autoUnlockKeyStored: operatingSystem && this.anyAutoUnlock(),
    };
  }

  private statusOf(state: EncryptedVolumeState | null, percentage: number): VolumeStatus {
    if (state?.conversion?.direction === 'encrypting') return 'EncryptionInProgress';
    if (state?.conversion?.direction === 'decrypting') return 'DecryptionInProgress';
    return percentage === 100 ? 'FullyEncrypted' : 'FullyDecrypted';
  }

  private settled(letter: string): EncryptedVolumeState | null {
    const state = this.volumes.get(letter);
    if (state === undefined) return null;
    const conversion = state.conversion;
    if (conversion !== undefined && this.host.nowMs() - conversion.startedAtMs >= conversion.durationMs) {
      if (conversion.direction === 'decrypting') {
        this.volumes.delete(letter);
        return null;
      }
      delete state.conversion;
      delete state.awaitingHardwareTest;
    }
    return state;
  }

  private percentageOf(state: EncryptedVolumeState): number {
    if (state.awaitingHardwareTest !== undefined) return 0;
    const conversion = state.conversion;
    if (conversion === undefined) return 100;
    const done = Math.floor(100 * (this.host.nowMs() - conversion.startedAtMs) / conversion.durationMs);
    return conversion.direction === 'encrypting' ? Math.max(0, done) : 100 - done;
  }

  private holdsCiphertext(state: EncryptedVolumeState): boolean {
    return state.awaitingHardwareTest === undefined;
  }

  private isProtected(state: EncryptedVolumeState | null): boolean {
    return state !== null && state.protectors.length > 0 && state.suspendedRestarts === undefined
      && state.conversion === undefined && this.holdsCiphertext(state);
  }

  private systemIsProtected(): boolean { return this.isProtected(this.settled(SYSTEM_LETTER)); }

  private anyAutoUnlock(): boolean { return [...this.volumes.values()].some(state => state.autoUnlock === true); }

  private startEncrypting(state: EncryptedVolumeState): void {
    delete state.awaitingHardwareTest;
    state.conversion = { direction: 'encrypting', startedAtMs: this.host.nowMs(), durationMs: this.conversionMs(state) };
  }

  private conversionMs(state: EncryptedVolumeState): number {
    const bytes = state.usedSpaceOnly ? this.host.usedBytes(state.letter) : this.host.capacityBytes(state.letter);
    return Math.max(1, Math.ceil(bytes / BYTES_PER_MS));
  }

  private unlock(letter: string, opens: (protector: KeyProtector) => boolean): BitLockerOutcome<void> {
    const state = this.settled(letter);
    if (state === null) return { error: BITLOCKER_ERRORS.NOT_ENCRYPTED };
    if (!state.protectors.some(opens)) return { error: BITLOCKER_ERRORS.FAILED_AUTHENTICATION };
    delete state.locked;
    return DONE;
  }

  private protectorFor(letter: string, request: KeyProtectorRequest, present: readonly KeyProtector[]): BitLockerOutcome<KeyProtector> {
    const id = bracedGuid();
    const system = letter === SYSTEM_LETTER;
    if (TPM_BASED.has(request.type) && !system) return { error: BITLOCKER_ERRORS.TPM_ON_DATA_VOLUME };
    if (TPM_BASED.has(request.type) && present.some(entry => entry.type === request.type)) return { error: BITLOCKER_ERRORS.PROTECTOR_EXISTS };
    switch (request.type) {
      case 'Tpm': return { value: { id, type: 'Tpm' } };
      case 'TpmPin':
        return PIN_FORMAT.test(request.pin) ? { value: { id, type: 'TpmPin' } } : { error: BITLOCKER_ERRORS.PIN_LENGTH };
      case 'Password': {
        if (system) return { error: BITLOCKER_ERRORS.OS_VOLUME_PASSPHRASE };
        if (request.password.length < MINIMUM_PASSPHRASE) return { error: BITLOCKER_ERRORS.PASSPHRASE_TOO_SHORT };
        if (present.some(entry => entry.type === 'Password')) return { error: BITLOCKER_ERRORS.PROTECTOR_EXISTS };
        const salt = newGuid().replace(/-/g, '');
        return { value: { id, type: 'Password', salt, verifier: verifierOf(request.password, salt) } };
      }
      case 'RecoveryPassword': {
        const chosen = request.recoveryPassword === undefined ? RecoveryPassword.generate() : RecoveryPassword.tryParse(request.recoveryPassword);
        return chosen === null
          ? { error: BITLOCKER_ERRORS.INVALID_PASSWORD_FORMAT }
          : { value: { id, type: 'RecoveryPassword', recoveryPassword: chosen.toString() } };
      }
    }
  }

  private attach(state: EncryptedVolumeState, protector: KeyProtector): readonly KeyProtector[] {
    const replaced = TPM_BASED.has(protector.type) ? state.protectors.filter(entry => TPM_BASED.has(entry.type)) : [];
    state.protectors = [...state.protectors.filter(entry => !replaced.includes(entry)), protector];
    this.log(775, 'created', state, protector);
    for (const entry of replaced) this.logRemoval(state, entry);
    return replaced;
  }

  private logRemoval(state: EncryptedVolumeState, protector: KeyProtector): void { this.log(776, 'removed', state, protector); }

  private log(eventId: number, verb: string, state: EncryptedVolumeState, protector: KeyProtector): void {
    this.host.log(eventId, `A BitLocker key protector was ${verb}.\n\nProtector GUID: ${protector.id.toLowerCase()}\nIdentification GUID: {${state.identification}}`);
  }
}

function bracedGuid(): string { return `{${newGuid().toUpperCase()}}`; }
