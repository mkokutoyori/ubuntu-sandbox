interface Shell {
  executeCommand(command: string): Promise<string>;
}

type ResolvedKey = 'LLMNR' | 'MulticastDNS' | 'Cache';

export async function configureResolved(host: Shell, settings: Partial<Record<ResolvedKey, string>>): Promise<void> {
  const body = Object.entries(settings).map(([key, value]) => `${key}=${value}\\n`).join('');
  await host.executeCommand('sudo mkdir -p /etc/systemd/resolved.conf.d');
  await host.executeCommand(`sudo sh -c 'printf "[Resolve]\\n${body}" > /etc/systemd/resolved.conf.d/lab.conf'`);
  await host.executeCommand('sudo systemctl restart systemd-resolved');
}

export async function enableLinkLocalNames(host: Shell, link = 'eth0'): Promise<void> {
  await configureResolved(host, { LLMNR: 'yes', MulticastDNS: 'yes' });
  await host.executeCommand(`sudo resolvectl mdns ${link} yes`);
}
