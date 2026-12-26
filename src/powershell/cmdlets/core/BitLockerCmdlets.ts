import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import { psValueToString, registerPSDisplayFormatter, withTypeName } from '@/powershell/runtime/PSExpansion';
import type { IBitLockerProvider } from '@/powershell/providers/PSProviders';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import {
  ENCRYPTION_METHODS, type BitLockerOutcome, type BitLockerVolumes, type BitLockerVolumeView, type EncryptionMethod,
  type KeyProtector, type KeyProtectorRequest,
} from '@/network/devices/windows/bitlocker/BitLockerVolumes';
import { BITLOCKER_ERRORS, type BitLockerError } from '@/network/devices/windows/bitlocker/BitLockerErrors';
import { BITLOCKER_VOLUME_TYPE } from '@/network/devices/windows/bitlocker/BitLockerView';
import { recoveryPasswordNotice } from '@/network/devices/windows/bitlocker/ManageBde';
import { securePasswordOf } from './SecurePassword';

const KEY_PROTECTOR_TYPE = 'Microsoft.BitLocker.Structures.BitLockerVolumeKeyProtector';

registerPSDisplayFormatter(KEY_PROTECTOR_TYPE, record => psValueToString(record.KeyProtectorType));

const PROTECTOR_PARAMETERS = [
  'TpmProtector', 'TpmAndPinProtector', 'Pin', 'PasswordProtector', 'Password', 'RecoveryPasswordProtector', 'RecoveryPassword',
] as const;

function keyProtectorObject(protector: KeyProtector): PSValue {
  return withTypeName({
    KeyProtectorId: protector.id,
    AutoUnlockProtector: protector.type === 'ExternalKey' ? true : null,
    KeyProtectorType: protector.type,
    KeyFileName: protector.type === 'ExternalKey' ? `${protector.id.slice(1, -1)}.BEK` : '',
    RecoveryPassword: protector.recoveryPassword ?? '',
    KeyCertificateType: null,
    Thumbprint: '',
  }, KEY_PROTECTOR_TYPE);
}

function volumeObject(provider: IBitLockerProvider, volume: BitLockerVolumeView): PSValue {
  return withTypeName({
    ComputerName: provider.computerName,
    MountPoint: `${volume.letter}:`,
    EncryptionMethod: volume.method,
    AutoUnlockEnabled: volume.autoUnlock,
    AutoUnlockKeyStored: volume.operatingSystem ? volume.autoUnlockKeyStored : null,
    MetadataVersion: volume.method === 'None' ? 0 : 2,
    VolumeStatus: volume.locked ? null : volume.status,
    ProtectionStatus: volume.protection,
    LockStatus: volume.locked ? 'Locked' : 'Unlocked',
    EncryptionPercentage: volume.locked ? null : volume.percentage,
    WipePercentage: volume.locked ? null : 0,
    VolumeType: volume.operatingSystem ? 'OperatingSystem' : 'Data',
    CapacityGB: volume.locked ? 0 : Math.round(volume.capacityBytes / 1024 ** 3 * 10_000) / 10_000,
    KeyProtector: volume.protectors.map(keyProtectorObject),
  }, BITLOCKER_VOLUME_TYPE);
}

function described(error: BitLockerError): string { return `${error.text} (Exception from HRESULT: ${error.code})`; }

function mountPointsOf(ctx: CmdletContext): string[] {
  const raw = ctx.named['mountpoint'] ?? ctx.positional[0] ?? ctx.pipeInput;
  if (raw === undefined || raw === null) return [];
  return (Array.isArray(raw) ? raw : [raw]).map(entry => {
    const record = entry !== null && typeof entry === 'object' && !Array.isArray(entry) ? entry as Record<string, PSValue> : null;
    return psValueToString(record?.MountPoint ?? entry);
  });
}

function requestedProtector(ctx: CmdletContext): KeyProtectorRequest | null {
  if (ctx.named['tpmandpinprotector'] === true) return { type: 'TpmPin', pin: securePasswordOf(ctx, 'pin') ?? '' };
  if (ctx.named['tpmprotector'] === true) return { type: 'Tpm' };
  if (ctx.named['passwordprotector'] === true) return { type: 'Password', password: securePasswordOf(ctx, 'password') ?? '' };
  if (ctx.named['recoverypasswordprotector'] === true) {
    const chosen = ctx.named['recoverypassword'];
    return { type: 'RecoveryPassword', recoveryPassword: chosen === undefined ? undefined : psValueToString(chosen) };
  }
  return null;
}

abstract class BitLockerCmdlet implements ICmdlet {
  abstract readonly name: string;
  abstract readonly displayName: string;
  readonly aliases = [] as const;
  readonly parameters: readonly string[] = ['MountPoint', 'Confirm', 'WhatIf'];
  protected readonly mountPointRequired: boolean = true;

  execute(ctx: CmdletContext): PSValue {
    const provider = ctx.providers.bitlocker;
    if (!provider || !provider.available()) throw new PSRuntimeError(commandNotFoundMessage(this.displayName));
    if (!provider.elevated()) {
      ctx.emitError(`${this.displayName}: ${BITLOCKER_ERRORS.ACCESS_DENIED.text}`);
      return null;
    }
    const mountPoints = mountPointsOf(ctx);
    if (mountPoints.length === 0 && this.mountPointRequired) {
      throw new PSRuntimeError(`${this.displayName}: Cannot process command because of one or more missing mandatory parameters: MountPoint.`);
    }
    const letters = mountPoints.length === 0 ? provider.volumes().list().map(volume => volume.letter) : mountPoints;
    return letters.flatMap(mountPoint => this.onMountPoint(ctx, provider, mountPoint)) as PSValue;
  }

  private onMountPoint(ctx: CmdletContext, provider: IBitLockerProvider, mountPoint: string): PSValue[] {
    const letter = /^([a-z]):?\\?$/i.exec(mountPoint)?.[1].toUpperCase();
    if (letter === undefined || provider.volumes().find(letter) === null) {
      ctx.emitError(`${this.displayName}: ${mountPoint} does not have an associated BitLocker volume.`);
      return [];
    }
    if (ctx.named['whatif'] !== true) {
      const outcome = this.apply(ctx, provider.volumes(), letter);
      if ('error' in outcome) {
        ctx.emitError(`${this.displayName}: ${described(outcome.error)}`);
        return [];
      }
    }
    const volume = provider.volumes().find(letter);
    return volume === null ? [] : [volumeObject(provider, volume)];
  }

  protected abstract apply(ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown>;

  protected announceRecoveryPassword(ctx: CmdletContext, protector: KeyProtector): void {
    if (protector.recoveryPassword !== undefined && ctx.named['recoverypassword'] === undefined) {
      ctx.emitWarning(recoveryPasswordNotice(protector.recoveryPassword));
    }
  }

  protected missingProtector(): never {
    throw new PSRuntimeError(`${this.displayName}: Parameter set cannot be resolved using the specified named parameters. One or more parameters issued cannot be used together or an insufficient number of parameters were provided.`);
  }
}

export class GetBitLockerVolumeCmdlet extends BitLockerCmdlet {
  readonly name = 'get-bitlockervolume';
  readonly displayName = 'Get-BitLockerVolume';
  override readonly parameters = ['MountPoint'];
  protected override readonly mountPointRequired = false;

  protected apply(): BitLockerOutcome<unknown> { return { value: undefined }; }
}

export class EnableBitLockerCmdlet extends BitLockerCmdlet {
  readonly name = 'enable-bitlocker';
  readonly displayName = 'Enable-BitLocker';
  override readonly parameters = ['MountPoint', ...PROTECTOR_PARAMETERS, 'EncryptionMethod', 'UsedSpaceOnly', 'SkipHardwareTest', 'Confirm', 'WhatIf'];

  protected apply(ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> {
    const protector = requestedProtector(ctx) ?? this.missingProtector();
    const outcome = volumes.enable(letter, {
      protector, method: this.methodOf(ctx),
      usedSpaceOnly: ctx.named['usedspaceonly'] === true, skipHardwareTest: ctx.named['skiphardwaretest'] === true,
    });
    if ('value' in outcome) this.announceRecoveryPassword(ctx, outcome.value);
    return outcome;
  }

  private methodOf(ctx: CmdletContext): EncryptionMethod | undefined {
    const typed = ctx.named['encryptionmethod'];
    if (typed === undefined) return undefined;
    const wanted = psValueToString(typed);
    const method = ENCRYPTION_METHODS.find(entry => entry.toLowerCase() === wanted.toLowerCase());
    if (method === undefined) {
      throw new PSRuntimeError(`${this.displayName}: Cannot validate argument on parameter 'EncryptionMethod'. The argument "${wanted}" does not belong to the set "${ENCRYPTION_METHODS.join(',')}" specified by the ValidateSet attribute. Supply an argument that is in the set and then try the command again.`);
    }
    return method;
  }
}

export class DisableBitLockerCmdlet extends BitLockerCmdlet {
  readonly name = 'disable-bitlocker';
  readonly displayName = 'Disable-BitLocker';

  protected apply(_ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> { return volumes.disable(letter); }
}

export class LockBitLockerCmdlet extends BitLockerCmdlet {
  readonly name = 'lock-bitlocker';
  readonly displayName = 'Lock-BitLocker';
  override readonly parameters = ['MountPoint', 'ForceDismount', 'Confirm', 'WhatIf'];

  protected apply(ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> {
    return volumes.lock(letter, ctx.named['forcedismount'] === true);
  }
}

export class UnlockBitLockerCmdlet extends BitLockerCmdlet {
  readonly name = 'unlock-bitlocker';
  readonly displayName = 'Unlock-BitLocker';
  override readonly parameters = ['MountPoint', 'Password', 'RecoveryPassword', 'Confirm', 'WhatIf'];

  protected apply(ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> {
    const password = securePasswordOf(ctx, 'password');
    if (password !== undefined) return volumes.unlockWithPassword(letter, password);
    const recovery = ctx.named['recoverypassword'];
    return recovery === undefined ? this.missingProtector() : volumes.unlockWithRecoveryPassword(letter, psValueToString(recovery));
  }
}

export class SuspendBitLockerCmdlet extends BitLockerCmdlet {
  readonly name = 'suspend-bitlocker';
  readonly displayName = 'Suspend-BitLocker';
  override readonly parameters = ['MountPoint', 'RebootCount', 'Confirm', 'WhatIf'];

  protected apply(ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> {
    const typed = ctx.named['rebootcount'];
    const count = typed === undefined ? 1 : Number(psValueToString(typed));
    if (!Number.isInteger(count) || count < 0 || count > 15) {
      const bound = count < 0 ? 'less than the minimum allowed range of 0' : 'greater than the maximum allowed range of 15';
      throw new PSRuntimeError(`${this.displayName}: Cannot validate argument on parameter 'RebootCount'. The ${psValueToString(typed)} argument is ${bound}. Supply an argument that is ${count < 0 ? 'greater than or equal to 0' : 'less than or equal to 15'} and then try the command again.`);
    }
    return volumes.suspend(letter, count);
  }
}

export class ResumeBitLockerCmdlet extends BitLockerCmdlet {
  readonly name = 'resume-bitlocker';
  readonly displayName = 'Resume-BitLocker';

  protected apply(_ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> { return volumes.resume(letter); }
}

export class AddBitLockerKeyProtectorCmdlet extends BitLockerCmdlet {
  readonly name = 'add-bitlockerkeyprotector';
  readonly displayName = 'Add-BitLockerKeyProtector';
  override readonly parameters = ['MountPoint', ...PROTECTOR_PARAMETERS, 'Confirm', 'WhatIf'];

  protected apply(ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> {
    const outcome = volumes.addProtector(letter, requestedProtector(ctx) ?? this.missingProtector());
    if ('value' in outcome) this.announceRecoveryPassword(ctx, outcome.value.added);
    return outcome;
  }
}

export class RemoveBitLockerKeyProtectorCmdlet extends BitLockerCmdlet {
  readonly name = 'remove-bitlockerkeyprotector';
  readonly displayName = 'Remove-BitLockerKeyProtector';
  override readonly parameters = ['MountPoint', 'KeyProtectorId', 'Confirm', 'WhatIf'];

  protected apply(ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> {
    const id = ctx.named['keyprotectorid'] ?? ctx.positional[1];
    if (id === undefined) throw new PSRuntimeError(`${this.displayName}: Cannot process command because of one or more missing mandatory parameters: KeyProtectorId.`);
    return volumes.removeProtector(letter, psValueToString(id));
  }
}

export class EnableBitLockerAutoUnlockCmdlet extends BitLockerCmdlet {
  readonly name = 'enable-bitlockerautounlock';
  readonly displayName = 'Enable-BitLockerAutoUnlock';

  protected apply(_ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> { return volumes.enableAutoUnlock(letter); }
}

export class DisableBitLockerAutoUnlockCmdlet extends BitLockerCmdlet {
  readonly name = 'disable-bitlockerautounlock';
  readonly displayName = 'Disable-BitLockerAutoUnlock';

  protected apply(_ctx: CmdletContext, volumes: BitLockerVolumes, letter: string): BitLockerOutcome<unknown> { return volumes.disableAutoUnlock(letter); }
}

export function bitLockerCmdlets(): ICmdlet[] {
  return [
    new GetBitLockerVolumeCmdlet(), new EnableBitLockerCmdlet(), new DisableBitLockerCmdlet(), new LockBitLockerCmdlet(),
    new UnlockBitLockerCmdlet(), new SuspendBitLockerCmdlet(), new ResumeBitLockerCmdlet(), new AddBitLockerKeyProtectorCmdlet(),
    new RemoveBitLockerKeyProtectorCmdlet(), new EnableBitLockerAutoUnlockCmdlet(), new DisableBitLockerAutoUnlockCmdlet(),
  ];
}
