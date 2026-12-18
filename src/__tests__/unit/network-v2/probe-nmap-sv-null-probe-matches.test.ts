/**
 * `nmap -sV` identifies a service from its greeting with the NULL probe's `match` lines, and summarises the host in a `Service Info:` line.
 * Measured on the simulator: an Ubuntu sshd (`SSH-2.0-OpenSSH_8.9p1 Ubuntu-3ubuntu0.6`) printed `OpenSSH_8.9p1 (protocol 2.0)`, a hand-made
 * guess that kept the underscore and dropped the distribution; vsftpd's `220 (vsFTPd 3.0.5)` printed nothing in the VERSION column; no
 * `Service Info:` line was ever written. Authority: nmap's nmap-service-probes and output.cc (printserviceinfooutput), read at tag v7.992 of
 * github.com/nmap/nmap, the only tags that mirror carries (the simulator announces 7.94; the lines ported here are the OpenSSH Ubuntu and
 * Debian-Ubuntu lines, the generic OpenSSH line, Cisco SSH, Huawei VRP and WAP sshd, the vsftpd greetings and the `SSH-` softmatch).
 * printserviceinfooutput lists the OS types and device types of the open ports, then their CPEs except the application ("a") ones.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall; the witness (nginx, whose HTTP match lines were already ported) passes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

async function scanned(): Promise<string> {
  const { a, b } = linuxPair();
  await b.executeCommand('sudo apt install -y vsftpd nginx');
  return a.executeCommand('sudo nmap -sV -p 21,22,80 10.0.0.2');
}

describe('nmap -sV with the NULL probe match lines', () => {
  it('WITNESS: nginx is named from its Server header', async () => {
    expect(await scanned()).toMatch(/^80\/tcp open {2}http {4}nginx [\d.]+$/m);
  });

  it('names Ubuntu OpenSSH as the OpenSSH Ubuntu match line does', async () => {
    expect(await scanned()).toMatch(/^22\/tcp open {2}ssh {5}OpenSSH 8\.9p1 Ubuntu 3ubuntu0\.\d+ \(Ubuntu Linux; protocol 2\.0\)$/m);
  });

  it('names vsftpd from its greeting', async () => {
    expect(await scanned()).toMatch(/^21\/tcp open {2}ftp {5}vsftpd 3\.0\.5$/m);
  });

  it('summarises the OS types and the OS CPEs in a Service Info line', async () => {
    expect(await scanned()).toMatch(/^Service Info: OSs: Unix, Linux; CPE: cpe:\/o:canonical:ubuntu_linux, cpe:\/o:linux:linux_kernel$/m);
  });
});
