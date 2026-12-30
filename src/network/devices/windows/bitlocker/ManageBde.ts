import {
  BitLockerVolumes, type BitLockerOutcome, type BitLockerVolumeView, type EncryptionMethod, type KeyProtector,
  type KeyProtectorRequest, type KeyProtectorType,
} from './BitLockerVolumes';
import { BITLOCKER_ERRORS, type BitLockerError } from './BitLockerErrors';

export interface ManageBdeRun {
  readonly output: string;
  readonly exitCode: number;
}

export interface ManageBdeMachine {
  readonly build: string;
  readonly elevated: boolean;
}

const METHOD_NAMES: Readonly<Record<EncryptionMethod | 'None', string>> = {
  None: 'None', Aes128: 'AES 128', Aes256: 'AES 256', XtsAes128: 'XTS-AES 128', XtsAes256: 'XTS-AES 256',
};

const TYPED_METHODS: Readonly<Record<string, EncryptionMethod>> = {
  aes128: 'Aes128', aes256: 'Aes256', xts_aes128: 'XtsAes128', xts_aes256: 'XtsAes256',
};

const PROTECTOR_NAMES: Readonly<Record<KeyProtectorType, string>> = {
  Tpm: 'TPM', TpmPin: 'TPM And PIN', Password: 'Password', RecoveryPassword: 'Numerical Password', ExternalKey: 'External Key',
};

const TYPED_PROTECTORS: Readonly<Record<string, KeyProtectorType>> = {
  tpm: 'Tpm', tpmandpin: 'TpmPin', password: 'Password', recoverypassword: 'RecoveryPassword', externalkey: 'ExternalKey',
};

const PCR_PROFILE = ['      PCR Validation Profile:', '        7, 11', '        (Uses Secure Boot for integrity validation)'];
const FAILED = -1;

class Refusal extends Error {}

export function runManageBde(volumes: BitLockerVolumes, args: readonly string[], machine: ManageBdeMachine): ManageBdeRun {
  const banner = `BitLocker Drive Encryption: Configuration Tool version ${machine.build}\nCopyright (C) 2013 Microsoft Corporation. All rights reserved.\n\n`;
  try {
    if (!machine.elevated) throw new Refusal(failure(BITLOCKER_ERRORS.ACCESS_DENIED));
    return { output: banner + new ManageBde(volumes).run(args), exitCode: 0 };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { output: banner + error.message, exitCode: FAILED };
  }
}

function failure(error: BitLockerError): string {
  return `ERROR: An error occurred (code ${error.code}):\n${error.text}`;
}

function valueOf<T>(outcome: BitLockerOutcome<T>): T {
  if ('error' in outcome) throw new Refusal(failure(outcome.error));
  return outcome.value;
}

class ManageBde {
  constructor(private readonly volumes: BitLockerVolumes) {}

  run(args: readonly string[]): string {
    const [verb = '', ...rest] = args;
    switch (optionName(verb)) {
      case 'status': return this.status(rest);
      case 'on': return this.turnOn(rest);
      case 'off': return this.act(rest, volume => this.volumes.disable(volume.letter));
      case 'lock': return this.act(rest, volume => this.volumes.lock(volume.letter, hasOption(rest, 'forcedismount', 'fd')));
      case 'unlock': return this.unlock(rest);
      case 'autounlock': return this.autoUnlock(rest);
      case 'protectors': return this.protectors(rest);
      default: throw notUnderstood(verb);
    }
  }

  private status(args: readonly string[]): string {
    const named = args.find(isVolume);
    if (named !== undefined) return statusBlock(this.volumeOf(args));
    const blocks = this.volumes.list().map(statusBlock).join('\n\n');
    return `Disk volumes that can be protected with\nBitLocker Drive Encryption:\n${blocks}`;
  }

  private act(args: readonly string[], work: (volume: BitLockerVolumeView) => BitLockerOutcome<unknown>): string {
    const volume = this.volumeOf(args);
    valueOf(work(volume));
    return heading(volume);
  }

  private turnOn(args: readonly string[]): string {
    const volume = this.volumeOf(args);
    const typed = optionValue(args, 'encryptionmethod', 'em');
    const method = typed === undefined ? undefined : TYPED_METHODS[typed.toLowerCase()];
    if (typed !== undefined && method === undefined) throw notUnderstood(typed);
    const requested = requestedProtector(args);
    const existing = volume.protectors.length > 0;
    if (requested === null && !existing && !volume.operatingSystem) throw new Refusal(failure(BITLOCKER_ERRORS.KEY_REQUIRED));
    const added = requested === null ? [] : [valueOf(this.volumes.addProtector(volume.letter, requested)).added];
    const needsTpm = volume.operatingSystem && !volume.protectors.some(entry => entry.type === 'Tpm' || entry.type === 'TpmPin');
    if (needsTpm) added.push(valueOf(this.volumes.addProtector(volume.letter, { type: 'Tpm' })).added);
    valueOf(this.volumes.start(volume.letter, {
      method, usedSpaceOnly: hasOption(args, 'usedspaceonly', 'used'), skipHardwareTest: hasOption(args, 'skiphardwaretest', 's'),
    }));
    const reused = 'NOTE: This command did not create any new key protectors. Type\n"manage-bde -protectors -add -?" for information on adding more key protectors.';
    const lines = [heading(volume), added.length > 0 ? addedProtectors(added, []) : reused];
    if (volume.status === 'FullyEncrypted') lines.push('NOTE: Encryption is already complete.', 'Turned on BitLocker protection by enabling key protectors.');
    return lines.join('\n\n');
  }

  private unlock(args: readonly string[]): string {
    const volume = this.volumeOf(args);
    const password = optionValue(args, 'recoverypassword', 'rp');
    if (password === undefined) throw notUnderstood(args.find(arg => !isVolume(arg)) ?? volume.letter);
    if ('error' in this.volumes.unlockWithRecoveryPassword(volume.letter, password)) {
      throw new Refusal(`ERROR: The password failed to unlock volume ${volume.letter}:.`);
    }
    return `The password successfully unlocked volume ${volume.letter}:.`;
  }

  private autoUnlock(args: readonly string[]): string {
    const [action = ''] = args;
    switch (optionName(action)) {
      case 'enable': return this.act(args, volume => this.volumes.enableAutoUnlock(volume.letter));
      case 'disable': return this.act(args, volume => this.volumes.disableAutoUnlock(volume.letter));
      case 'clearallkeys': return this.act(args, () => { this.volumes.clearAutoUnlock(); return { value: undefined }; });
      default: throw notUnderstood(action);
    }
  }

  private protectors(args: readonly string[]): string {
    const [action = ''] = args;
    switch (optionName(action)) {
      case 'get': return this.listProtectors(args);
      case 'add': return this.addProtector(args);
      case 'delete': return this.deleteProtectors(args);
      case 'disable': return this.act(args, volume => this.volumes.suspend(volume.letter, Number(optionValue(args, 'rebootcount', 'rc') ?? 1)));
      case 'enable': return this.act(args, volume => this.volumes.resume(volume.letter));
      default: throw notUnderstood(action);
    }
  }

  private listProtectors(args: readonly string[]): string {
    const volume = this.volumeOf(args);
    const typed = optionValue(args, 'type', 't');
    const wanted = typed === undefined ? null : protectorType(typed);
    const kept = volume.protectors.filter(entry => wanted === null || entry.type === wanted);
    if (kept.length === 0) throw new Refusal('ERROR: No key protectors found.');
    const title = wanted === null ? 'All Key Protectors' : `Key Protectors of Type ${PROTECTOR_NAMES[wanted]}`;
    return [`Volume ${volume.letter}: [${volume.locked ? 'Label Unknown' : volume.label}]\n${title}`, ...kept.map(protectorBlock)].join('\n\n');
  }

  private addProtector(args: readonly string[]): string {
    const volume = this.volumeOf(args);
    const requested = requestedProtector(args);
    if (requested === null) throw notUnderstood(args[2] ?? '-add');
    const { added, replaced } = valueOf(this.volumes.addProtector(volume.letter, requested));
    return addedProtectors([added], replaced);
  }

  private deleteProtectors(args: readonly string[]): string {
    const volume = this.volumeOf(args);
    const id = optionValue(args, 'id');
    const typed = optionValue(args, 'type', 't');
    const wanted = typed === undefined ? null : protectorType(typed);
    const removed = volume.protectors.filter(entry => (id === undefined || entry.id.toLowerCase() === id.toLowerCase()) && (wanted === null || entry.type === wanted));
    if (removed.length === 0) throw new Refusal(failure(BITLOCKER_ERRORS.PROTECTOR_NOT_FOUND));
    for (const entry of removed) valueOf(this.volumes.removeProtector(volume.letter, entry.id));
    return removed.map(deletedNotice).join('\n');
  }

  private volumeOf(args: readonly string[]): BitLockerVolumeView {
    const typed = args.find(isVolume);
    const volume = typed === undefined ? null : this.volumes.find(typed.charAt(0));
    if (volume === null) throw notUnderstood(typed ?? args[0] ?? '');
    return volume;
  }
}

function isVolume(arg: string): boolean { return /^[a-z]:\\?$/i.test(arg); }

function optionName(arg: string): string { return /^[-/]/.test(arg) ? arg.slice(1).toLowerCase() : ''; }

function hasOption(args: readonly string[], ...names: string[]): boolean { return args.some(arg => names.includes(optionName(arg))); }

function optionValue(args: readonly string[], ...names: string[]): string | undefined {
  const at = args.findIndex(arg => names.includes(optionName(arg)));
  const value = at < 0 ? undefined : args[at + 1];
  return value === undefined || /^[-/]/.test(value) || isVolume(value) ? undefined : value;
}

function requestedProtector(args: readonly string[]): KeyProtectorRequest | null {
  if (hasOption(args, 'recoverypassword', 'rp')) return { type: 'RecoveryPassword', recoveryPassword: optionValue(args, 'recoverypassword', 'rp') };
  if (hasOption(args, 'tpmandpin', 'tp')) return { type: 'TpmPin', pin: optionValue(args, 'tpmandpin', 'tp') ?? '' };
  if (hasOption(args, 'tpm')) return { type: 'Tpm' };
  return null;
}

function protectorType(typed: string): KeyProtectorType {
  const found = TYPED_PROTECTORS[typed.toLowerCase()];
  if (found === undefined) throw notUnderstood(typed);
  return found;
}

function notUnderstood(word: string): Refusal {
  return new Refusal(`ERROR: Invalid Syntax.\n"${word}" was not understood.`);
}

function heading(volume: BitLockerVolumeView): string {
  return `Volume ${volume.letter}: [${volume.locked ? 'Label Unknown' : volume.label}]\n[${volume.operatingSystem ? 'OS Volume' : 'Data Volume'}]`;
}

function conversionOf(volume: BitLockerVolumeView): string {
  switch (volume.status) {
    case 'FullyDecrypted': return 'Fully Decrypted';
    case 'EncryptionInProgress': return volume.usedSpaceOnly ? 'Used Space Only Encryption in Progress' : 'Encryption in Progress';
    case 'DecryptionInProgress': return 'Decryption in Progress';
    case 'FullyEncrypted': return volume.usedSpaceOnly ? 'Used Space Only Encrypted' : 'Fully Encrypted';
  }
}

function protectionOf(volume: BitLockerVolumeView): string {
  if (volume.protection === 'Unknown') return 'Unknown';
  const countdown = volume.suspendedRestarts > 0 ? ` (${volume.suspendedRestarts} reboots left)` : '';
  return `Protection ${volume.protection}${countdown}`;
}

function statusBlock(volume: BitLockerVolumeView): string {
  const unknown = volume.locked;
  const bare = volume.method === 'None';
  const names = volume.protectors.map(entry => `        ${PROTECTOR_NAMES[entry.type]}${entry.type === 'ExternalKey' ? ' (Required for automatic unlock)' : ''}`);
  const fields: Array<readonly [string, string]> = [
    ['Size:', unknown ? 'Unknown GB' : `${(volume.capacityBytes / 1024 ** 3).toFixed(2)} GB`],
    ['BitLocker Version:', bare ? 'None' : '2.0'],
    ['Conversion Status:', unknown ? 'Unknown' : conversionOf(volume)],
    ['Percentage Encrypted:', unknown ? 'Unknown%' : `${volume.percentage.toFixed(1)}%`],
    ['Encryption Method:', METHOD_NAMES[volume.method]],
    ['Protection Status:', protectionOf(volume)],
    ['Lock Status:', volume.locked ? 'Locked' : 'Unlocked'],
    ['Identification Field:', bare ? 'None' : 'Unknown'],
    ...(volume.operatingSystem || bare ? [] : [['Automatic Unlock:', volume.autoUnlock ? 'Enabled' : 'Disabled'] as const]),
    ['Key Protectors:', names.length > 0 ? '' : 'None Found'],
  ];
  const lines = fields.map(([name, value]) => `    ${name.padEnd(22)}${value}`.trimEnd());
  return [heading(volume), '', ...lines, ...names].join('\n');
}

function protectorBlock(protector: KeyProtector): string {
  const lines = [`    ${PROTECTOR_NAMES[protector.type]}:`, `      ID: ${protector.id}`];
  if (protector.recoveryPassword !== undefined) lines.push('      Password:', `        ${protector.recoveryPassword}`);
  if (protector.type === 'Tpm' || protector.type === 'TpmPin') lines.push(...PCR_PROFILE);
  return lines.join('\n');
}

function deletedNotice(protector: KeyProtector): string { return `Key protector with ID "${protector.id}" deleted.`; }

export function recoveryPasswordNotice(password: string): string {
  return `ACTIONS REQUIRED:\n\n    1. Save this numerical recovery password in a secure location away from\n    your computer:\n\n    ${password}\n\n`
    + '    To prevent data loss, save this password immediately. This password helps\n    ensure that you can unlock the encrypted volume.';
}

function addedProtectors(added: readonly KeyProtector[], replaced: readonly KeyProtector[]): string {
  const passwords = added.flatMap(entry => (entry.recoveryPassword === undefined ? [] : [recoveryPasswordNotice(entry.recoveryPassword)]));
  return [`Key Protectors Added:\n\n${added.map(protectorBlock).join('\n\n')}`, ...passwords, ...replaced.map(deletedNotice)].join('\n\n');
}
