import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

export type PoshShell = ReturnType<typeof PowerShellSubShell.create>['subShell'];

export const runPosh = async (shell: PoshShell, line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');

const ENABLE_UDP_AND_TCP_INPUTS = "sed -i 's/^#module(load=\"imudp\")/module(load=\"imudp\")/;s/^#input(type=\"imudp\" port=\"514\")/input(type=\"imudp\" port=\"514\")/;s/^#module(load=\"imtcp\")/module(load=\"imtcp\")/;s/^#input(type=\"imtcp\" port=\"514\")/input(type=\"imtcp\" port=\"514\")/' /etc/rsyslog.conf";

export async function poshSyslogLab(): Promise<{ windows: WindowsPC; collector: LinuxServer; shell: PoshShell }> {
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  const windows = new WindowsPC('windows-pc', 'WIN-LAB', 0, 0);
  const collector = new LinuxServer('linux-server', 'collector', 0, 0);
  [windows, collector].forEach((device, index) => new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]));
  windows.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), new SubnetMask('255.255.255.0'));
  collector.getPorts()[0].configureIP(new IPAddress('10.0.0.50'), new SubnetMask('255.255.255.0'));
  [windows, collector, sw].forEach((device) => device.powerOn());
  await collector.executeCommand(ENABLE_UDP_AND_TCP_INPUTS);
  await collector.executeCommand('sudo systemctl restart rsyslog');
  windows.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(windows).subShell;
  return { windows, collector, shell };
}
