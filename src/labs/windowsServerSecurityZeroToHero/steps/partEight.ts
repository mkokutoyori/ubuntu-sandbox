import type { TutorialStep } from '@/labs/tutorial/engine';
import { server } from './builders';

const MINUTE = 60_000;
const SILENT = /^\s*$/;
const FAILURE = /not recognized|does not exist|HRESULT|Cannot /;
const DATA_PASSWORD = 'Dix-ans-de-dossiers-clos-12';

const bitlocker = (id: string, input: string, expects: readonly RegExp[], extra: Parameters<typeof server>[3] = {}): TutorialStep =>
  server(id, input, expects, { forbids: [FAILURE], ...extra });

const SECOURS = "$secours = ((Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'RecoveryPassword').RecoveryPassword";

export const PART_EIGHT_CHAPTER_THIRTY_TWO: readonly TutorialStep[] = [
  server('ch32-absente', 'Get-WindowsFeature BitLocker\nGet-BitLockerVolume', [/^\[ \] BitLocker Drive Encryption\s+BitLocker\s+Available$/m, /'Get-BitLockerVolume' is not recognized/]),
  bitlocker('ch32-installer', 'Install-WindowsFeature BitLocker -IncludeManagementTools\nGet-WindowsFeature BitLocker', [/^True\s+Yes\s+SuccessRest/m, /InstallPending$/m]),
  bitlocker('ch32-redemarrer', 'Restart-Computer', [SILENT]),
  bitlocker('ch32-volumes', 'Get-BitLockerVolume', [/^OperatingSystem C:\s+100\.00 FullyDecrypted\s+0\s+\{\}\s+Off$/m, /^Data\s+D:\s+50\.00 FullyDecrypted\s+0\s+\{\}\s+Off$/m]),
  bitlocker('ch32-archives', 'New-Item -ItemType Directory D:\\Archives | Out-Null\nCopy-Item C:\\Compta\\clients.csv D:\\Archives\\clients-2015.csv\nGet-Content D:\\Archives\\clients-2015.csv', [/;/]),
  bitlocker('ch32-chiffrer-donnees', '$mdp = Read-Host "Mot de passe du disque D:" -AsSecureString\nEnable-BitLocker -MountPoint D: -PasswordProtector -Password $mdp', [/^Data\s+D:\s+50\.00 EncryptionInProgress\s+0\s+\{Password\}\s+(False\s+)?Off$/m], { typed: DATA_PASSWORD }),
  bitlocker('ch32-progression', 'Get-BitLockerVolume D:', [/EncryptionInProgress\s+40\s/], { advanceMs: 10 * MINUTE }),
  bitlocker('ch32-secours', 'Add-BitLockerKeyProtector -MountPoint D: -RecoveryPasswordProtector', [/Save this numerical recovery password/, /(\d{6}-){7}\d{6}/, /\{Password, RecoveryPassword\}/]),
  bitlocker('ch32-fini', 'Get-BitLockerVolume D: | Format-List', [/^VolumeStatus\s+: FullyEncrypted$/m, /^ProtectionStatus\s+: On$/m, /^KeyProtector\s+: \{Password, RecoveryPassword\}$/m], { advanceMs: 15 * MINUTE }),
  server('ch32-verrouiller', 'Lock-BitLocker D: -ForceDismount\nGet-Content D:\\Archives\\clients-2015.csv\nGet-PSDrive -PSProvider FileSystem', [/Cannot find drive\. A drive with the name 'D' does not exist\./]),
  server('ch32-verrou-cmd', 'cmd /c dir D:\\', [/This drive is locked by BitLocker Drive Encryption/]),
  bitlocker('ch32-verrou-etat', 'manage-bde -status D:', [/^Volume D: \[Label Unknown\]$/m, /^ {4}Lock Status: {10}Locked$/m, /^ {4}Size: {17}Unknown GB$/m]),
  server('ch32-voleur', 'Unlock-BitLocker D: -Password (ConvertTo-SecureString "cabinet2024" -AsPlainText -Force)\nUnlock-BitLocker D: -RecoveryPassword 123456-123456-123456-123456-123456-123456-123456-123456', [/0x80310027/, /0x80310035/]),
  bitlocker('ch32-ouvrir', '$mdp = Read-Host "Mot de passe du disque D:" -AsSecureString\nUnlock-BitLocker D: -Password $mdp | Out-Null\nGet-Content D:\\Archives\\clients-2015.csv', [/;/], { typed: DATA_PASSWORD }),
  bitlocker('ch32-essai-secours', `${SECOURS}\nLock-BitLocker D: -ForceDismount | Out-Null\nmanage-bde -unlock D: -RecoveryPassword $secours\n(Get-BitLockerVolume D:).LockStatus`, [/The password successfully unlocked volume D:\./, /^Unlocked$/m]),
  bitlocker('ch32-chiffrer-systeme', 'Add-BitLockerKeyProtector C: -RecoveryPasswordProtector | Out-Null\nEnable-BitLocker C: -TpmProtector -SkipHardwareTest', [/EncryptionInProgress/, /\{RecoveryPassword, Tpm\}/]),
  server('ch32-auto-trop-tot', 'Enable-BitLockerAutoUnlock D:', [/0x80310020/]),
  bitlocker('ch32-auto', '(Get-BitLockerVolume C:).VolumeStatus\nEnable-BitLockerAutoUnlock D:', [/^FullyEncrypted$/m, /True\s+On$/m], { advanceMs: 55 * MINUTE }),
  bitlocker('ch32-second-redemarrage', 'Restart-Computer', [SILENT]),
  bitlocker('ch32-apres', 'Get-BitLockerVolume\nTest-Path D:\\Archives\\clients-2015.csv', [/^OperatingSystem .* On$/m, /^Data .* True\s+On$/m, /^True$/m]),
  bitlocker('ch32-suspendre', "Suspend-BitLocker -MountPoint C: -RebootCount 1 | Format-List MountPoint,VolumeStatus,ProtectionStatus\nmanage-bde -status C: | Select-String 'Status'", [/^ProtectionStatus : Off$/m, /Protection Off \(1 reboots left\)/]),
  bitlocker('ch32-reprise-redemarrage', 'Restart-Computer', [SILENT]),
  bitlocker('ch32-reprise', '(Get-BitLockerVolume C:).ProtectionStatus', [/^On$/m]),
  bitlocker('ch32-journal', "Get-WinEvent -LogName 'Microsoft-Windows-BitLocker/BitLocker Management' | Format-Table Id,TimeCreated", [/^775\s/m]),
  bitlocker('ch32-bilan', 'Get-BitLockerVolume | Format-Table MountPoint,VolumeStatus,ProtectionStatus', [/^C:\s+FullyEncrypted\s+On/m, /^D:\s+FullyEncrypted\s+On/m]),
];
