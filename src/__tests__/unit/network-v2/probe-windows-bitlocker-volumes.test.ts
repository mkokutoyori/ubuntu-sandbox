/**
 * Probe — BitLocker: the feature, the cmdlets of the BitLocker module, manage-bde, and what a locked volume answers.
 *
 * Measured before the change: Get-BitLockerVolume and manage-bde did not exist, Install-WindowsFeature never asked for a restart,
 * a topology export kept no file of D:, and Get-Content on an absent drive named the path instead of the drive.
 *
 * Authority: Microsoft Learn, BitLocker module (Enable-, Disable-, Get-, Lock-, Unlock-, Suspend-, Resume-BitLocker, key protector
 * cmdlets: parameters, default method, table and list views), "BitLocker operations guide", "COM Error Codes (FVE)" for the
 * 0x8031nnnn texts, manage-bde reference; for the manage-bde layouts, the captures of Windows 11 24H2 in
 * computingforgeeks.com/bitlocker-windows-11-recovery-key (status, protectors, unlock, locked volume, events 775 and 776, and
 * "PowerShell could not even find a drive"). The conversion speed is the one that article measured: 8 GB in four minutes.
 *
 * Discrimination: all 11 cases fail before the change.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const FILE = 'D:\\Archives\\bilan.txt';
const SECRET = '$secret = ConvertTo-SecureString "Un-coffre-solide-3" -AsPlainText -Force';
const RECOVERY = "$key = ((Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'RecoveryPassword').RecoveryPassword";
const MINUTE = 60_000;

let clock: VirtualTimeScheduler;

function consoleOf(server: WindowsServer) {
  const shell = PowerShellSubShell.create(server as never).subShell;
  return async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
}

async function lab() {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  await consoleOf(server)('Install-WindowsFeature BitLocker | Out-Null');
  await consoleOf(server)('Restart-Computer');
  const ps = consoleOf(server);
  await ps('New-Item -ItemType Directory D:\\Archives | Out-Null');
  await ps(`Set-Content ${FILE} "dossier clos"`);
  await ps(SECRET);
  return { server, ps };
}

async function encryptedData() {
  const built = await lab();
  await built.ps('Enable-BitLocker D: -PasswordProtector -Password $secret -UsedSpaceOnly | Out-Null');
  await built.ps('Add-BitLockerKeyProtector D: -RecoveryPasswordProtector | Out-Null');
  clock.advance(MINUTE);
  return built;
}

async function encryptSystem(ps: (line: string) => Promise<string>): Promise<void> {
  await ps('Enable-BitLocker C: -TpmProtector -UsedSpaceOnly -SkipHardwareTest | Out-Null');
  clock.advance(MINUTE);
}

describe('BitLocker volumes', () => {
  beforeEach(() => {
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    restoreProductionDefaults(); EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  });

  it('is a server feature that waits for a restart', async () => {
    const server = new WindowsServer('SRV');
    server.setCurrentUser('Administrator');
    const before = consoleOf(server);
    expect(await before('Get-BitLockerVolume')).toMatch(/not recognized/);
    expect(await before('Install-WindowsFeature BitLocker')).toMatch(/^True\s+Yes\s+SuccessRest/m);
    expect(await before('Get-WindowsFeature BitLocker')).toMatch(/InstallPending$/m);
    expect(await before('Get-BitLockerVolume')).toMatch(/not recognized/);
    await before('Restart-Computer');
    const after = consoleOf(server);
    expect(await after('Get-BitLockerVolume')).toMatch(/^OperatingSystem C:\s+100\.00 FullyDecrypted\s+0\s+\{\}\s+Off$/m);
    expect(await after('manage-bde -status D:')).toMatch(/^ {4}Conversion Status: {4}Fully Decrypted$/m);
  });

  it('converts the whole volume at a measurable pace and is protected only at the end', async () => {
    const { ps } = await lab();
    expect(await ps('Enable-BitLocker D: -PasswordProtector -Password $secret')).toMatch(/EncryptionInProgress\s+0\s+\{Password\}.*Off$/m);
    clock.advance(10 * MINUTE);
    expect(await ps('Get-BitLockerVolume D:')).toMatch(/EncryptionInProgress\s+40\s.*Off$/m);
    clock.advance(16 * MINUTE);
    expect(await ps('Get-BitLockerVolume D:')).toMatch(/FullyEncrypted\s+100\s.*On$/m);
  });

  it('a locked volume is no drive for PowerShell and names BitLocker in cmd', async () => {
    const { ps } = await encryptedData();
    await ps('Lock-BitLocker D: -ForceDismount | Out-Null');
    expect(await ps(`Get-Content ${FILE}`)).toBe("Get-Content: Cannot find drive. A drive with the name 'D' does not exist.");
    expect(await ps('(Get-PSDrive -PSProvider FileSystem).Name')).toBe('C');
    for (const command of ['dir D:\\', `type ${FILE}`, 'mkdir D:\\x', 'copy C:\\Windows\\win.ini D:\\x']) {
      expect(await ps(`cmd /c ${command}`), command).toMatch(/This drive is locked by BitLocker Drive Encryption/);
    }
    const status = await ps('manage-bde -status D:');
    expect(status).toMatch(/^Volume D: \[Label Unknown\]\n\[Data Volume\]$/m);
    expect(status).toMatch(/^ {4}Lock Status: {10}Locked$/m);
  });

  it('opens with the password or the recovery password, and with nothing else', async () => {
    const { ps } = await encryptedData();
    await ps(RECOVERY);
    await ps('Lock-BitLocker D: -ForceDismount | Out-Null');
    expect(await ps('Unlock-BitLocker D: -Password (ConvertTo-SecureString "mauvais mot" -AsPlainText -Force)')).toMatch(/0x80310027/);
    expect(await ps('Unlock-BitLocker D: -RecoveryPassword 123456-123456-123456-123456-123456-123456-123456-123456')).toMatch(/0x80310035/);
    expect(await ps('manage-bde -unlock D: -RecoveryPassword 000011-000011-000011-000011-000011-000011-000011-000011')).toMatch(/The password failed to unlock volume D:\./);
    expect(await ps('Test-Path D:\\')).toBe('False');
    expect(await ps('manage-bde -unlock D: -RecoveryPassword $key')).toMatch(/The password successfully unlocked volume D:\./);
    expect(await ps(`Get-Content ${FILE}`)).toBe('dossier clos');
    await ps('Lock-BitLocker D: -ForceDismount | Out-Null');
    await ps('Unlock-BitLocker D: -Password $secret | Out-Null');
    expect(await ps(`Get-Content ${FILE}`)).toBe('dossier clos');
  });

  it('a data volume locks at every restart until the protected system volume keeps its key', async () => {
    const { server, ps } = await encryptedData();
    expect(await ps('Enable-BitLockerAutoUnlock D:')).toMatch(/0x80310020/);
    await ps('Restart-Computer');
    const second = consoleOf(server);
    expect(await second('(Get-BitLockerVolume D:).LockStatus')).toBe('Locked');
    await second(SECRET);
    await second('Unlock-BitLocker D: -Password $secret | Out-Null');
    await encryptSystem(second);
    expect(await second('Enable-BitLockerAutoUnlock D:')).toMatch(/True\s+On$/m);
    expect(await second('Disable-BitLocker C:')).toMatch(/0x80310029/);
    await second('Restart-Computer');
    expect(await consoleOf(server)(`Get-Content ${FILE}`)).toBe('dossier clos');
    await consoleOf(server)('Suspend-BitLocker C: -RebootCount 1 | Out-Null');
    await consoleOf(server)('Restart-Computer');
    expect(await consoleOf(server)(`Get-Content ${FILE}`)).toBe('dossier clos');
  });

  it('suspension is counted in restarts', async () => {
    const { server, ps } = await lab();
    await encryptSystem(ps);
    expect(await ps('Suspend-BitLocker C: -RebootCount 2')).toMatch(/FullyEncrypted.*Off$/m);
    expect(await ps('manage-bde -status C:')).toMatch(/Protection Off \(2 reboots left\)/);
    await ps('Restart-Computer');
    expect(await consoleOf(server)('(Get-BitLockerVolume C:).ProtectionStatus')).toBe('Off');
    await consoleOf(server)('Restart-Computer');
    expect(await consoleOf(server)('(Get-BitLockerVolume C:).ProtectionStatus')).toBe('On');
  });

  it('without -SkipHardwareTest the system volume waits for the restart that tests the TPM', async () => {
    const { server, ps } = await lab();
    expect(await ps('Enable-BitLocker C: -TpmProtector')).toMatch(/FullyDecrypted\s+0\s+\{Tpm\}/);
    clock.advance(MINUTE);
    expect(await ps('Get-BitLockerVolume C:')).toMatch(/FullyDecrypted/);
    await ps('Restart-Computer');
    expect(await consoleOf(server)('Get-BitLockerVolume C:')).toMatch(/EncryptionInProgress/);
  });

  it('refuses a protector the volume cannot have, in the words of the FVE error codes', async () => {
    const { ps } = await lab();
    expect(await ps('Enable-BitLocker D: -TpmProtector')).toMatch(/0x80310023/);
    expect(await ps('Add-BitLockerKeyProtector C: -PasswordProtector -Password $secret')).toMatch(/0x8031006D/);
    expect(await ps('Enable-BitLocker D: -PasswordProtector -Password (ConvertTo-SecureString "court" -AsPlainText -Force)')).toMatch(/0x80310080/);
    expect(await ps('Add-BitLockerKeyProtector C: -TpmAndPinProtector -Pin (ConvertTo-SecureString "1234" -AsPlainText -Force)')).toMatch(/0x80310068/);
    expect(await ps('Get-BitLockerVolume')).toMatch(/^Data\s+D:\s+50\.00 FullyDecrypted\s+0\s+\{\}/m);
    await ps('Add-BitLockerKeyProtector C: -TpmProtector | Out-Null');
    expect(await ps('Add-BitLockerKeyProtector C: -TpmProtector')).toMatch(/0x80310031/);
    expect(await ps('Lock-BitLocker C:')).toMatch(/0x80310019/);
  });

  it('every key protector created or removed is written to the BitLocker log', async () => {
    const { ps } = await encryptedData();
    await ps("$old = (Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'Password'");
    await ps('Remove-BitLockerKeyProtector D: -KeyProtectorId $old.KeyProtectorId | Out-Null');
    const log = "Get-WinEvent -LogName 'Microsoft-Windows-BitLocker/BitLocker Management'";
    expect(await ps(`(${log}).Id -join ' '`)).toBe('776 775 775');
    expect(await ps(`(${log})[0].Message`)).toMatch(/^A BitLocker key protector was removed\./);
  });

  it('protects against the thief, not against whoever reads through the running server', async () => {
    const { server, ps } = await encryptedData();
    const linux = new LinuxPC('linux-pc', 'CLI', 0, 0);
    new Cable('c').connect(server.getPorts()[0], linux.getPorts()[0]);
    server.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    linux.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    await ps('net user alice Bureau-2024!');
    await ps('New-SmbShare -Name Archives -Path D:\\Archives -FullAccess Everyone | Out-Null');
    const read = (): Promise<string> => linux.executeCommand("smbclient //10.0.0.1/Archives -U 'alice%Bureau-2024!' -c 'ls'");
    expect(await read()).toMatch(/bilan\.txt/);
    await ps('Lock-BitLocker D: -ForceDismount | Out-Null');
    expect(await read()).not.toMatch(/bilan\.txt/);
  });

  it('a saved topology keeps the files of D:, the protectors and the lock', async () => {
    const { server, ps } = await encryptedData();
    await ps('Lock-BitLocker D: -ForceDismount | Out-Null');
    const saved = JSON.parse(JSON.stringify(exportTopology('t', new Map([[server.getId(), server]]), [])));
    const { deviceInstances } = await importTopology(saved);
    const again = consoleOf([...deviceInstances.values()][0] as WindowsServer);
    expect(await again('Test-Path D:\\')).toBe('False');
    await again(SECRET);
    await again('Unlock-BitLocker D: -Password $secret | Out-Null');
    expect(await again(`Get-Content ${FILE}`)).toBe('dossier clos');
    expect(await again('(Get-BitLockerVolume D:).ProtectionStatus')).toBe('On');
  });
});
