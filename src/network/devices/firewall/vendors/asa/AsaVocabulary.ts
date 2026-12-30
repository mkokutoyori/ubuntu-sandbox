import type { AsaMode } from './AsaShell';

export const ASA_VOCABULARY: Readonly<Record<AsaMode, readonly string[]>> = Object.freeze({
  exec: Object.freeze(['enable', 'exit', 'login', 'logout', 'quit']),
  privileged: Object.freeze([
    'clear', 'configure terminal', 'disable', 'enable', 'exit', 'login', 'logout', 'quit',
    'show nameif',
    'show logging', 'show version',
  ]),
  config: Object.freeze([
    'crypto key generate', 'end', 'exit', 'logout', 'quit', 'hostname', 'logging',
    'same-security-traffic', 'ssh', 'telnet',
  ]),
  'config-if': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-subif': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-object': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-group': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-service-object': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-service-group': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-protocol-group': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-icmp-group': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-time-range': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-dns-server-group': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-cmap': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-pmap': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-pmap-c': Object.freeze(['end', 'exit', 'logout', 'quit']),
  'config-pmap-p': Object.freeze(['end', 'exit', 'logout', 'quit']),
});

export const ASA_COMMAND_HELP: Readonly<Record<string, string>> = Object.freeze({
  clear: 'Reset connection, translation or counter tables',
  logging: 'Configure syslog',
  'show logging': 'Display the syslog buffer and settings',
  'configure terminal': 'Enter configuration mode',
  disable: 'Return to user EXEC mode',
  enable: 'Enter privileged EXEC mode',
  end: 'Return to privileged EXEC mode',
  exit: 'Leave the current mode',
  login: 'Log in as a particular user',
  logout: 'Logout from the current user profile',
  quit: 'Exit from the current mode',
  hostname: 'Set the device name',
  'same-security-traffic': 'Permit traffic between same-security interfaces',
  'crypto key generate': 'Generate the RSA key pair used by the SSH server',
  ssh: 'Permit SSH from a network on an interface, or set its options',
  telnet: 'Permit Telnet from a network on an interface, or set its timeout',
  'show nameif': 'Display interface names and security levels',
  'show version': 'Display software version',
});
