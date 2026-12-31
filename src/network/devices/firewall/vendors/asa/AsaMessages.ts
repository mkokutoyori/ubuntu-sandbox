export const ASA_INVALID_INPUT = 'ERROR: % Invalid input detected at \'^\' marker.';
export const ASA_STUB_WITH_PIM = '%Error: PIM-SM/Bidir and IGMP forwarding are not supported concurrently';
export const ASA_INVALID_PASSWORD = 'Invalid password';
export const ASA_ACCESS_DENIED = 'Access denied.';
export const ASA_UNAUTHORIZED = 'Command authorization failed';
export const ASA_ENABLE_PASSWORD_UNSET = 'The enable password is not set.  Please set it now.';
export const ASA_LOCAL_DATABASE_EMPTY = 'Warning:local database is empty! Use \'username\' command to define local users.';
export const ASA_LOCAL_DATABASE_EMPTIED = 'Warning:Local user database is empty and there are still commands using \'LOCAL\' for authentication.';
export const ASA_LOGIN_NEEDS_DIALOGUE = 'Username: ';
export const ASA_INCOMPLETE = 'ERROR: % Incomplete command';
export const ASA_ACCESS_LIST_ABSENT = 'Specified access-list does not exist';

export function asaRouterIdInUse(id: string, pid: number): string { return `ERROR: router-id ${id} in use by ospf process ${pid}`; }

export function asaAccessListMissing(name: string): string { return `ERROR: access-list <${name}> does not exist`; }

export function asaObjectMissing(name: string): string { return `ERROR: Specified object (${name}) does not exist`; }

export function asaObjectInUse(name: string): string { return `ERROR: unable to delete object (${name}). Object is being used.`; }

export function asaGroupMissing(name: string): string { return `Specified group object (${name}) does not exist`; }

export function asaGroupInUse(name: string): string { return `Removing object-group (${name}) not allowed, it is being used.`; }

export function asaMemberMissing(group: string): string { return `Removing obj from object-group (${group}) failed; obj does not exist in this group`; }

export function asaSecurityLevelNotice(zoneName: string, level: number): string {
  return `INFO: Security level for "${zoneName}" set to ${level} by default.`;
}

export function asaClassMapInUse(name: string): string { return `ERROR: % class-map ${name} is being used`; }

export function asaPolicyAlreadyApplied(name: string): string { return `ERROR: Policy map ${name} is already configured as a service policy`; }

export function asaSingleInspection(): string { return ASA_INVALID_INPUT; }

export function asaNotImplemented(command: string, missing: string): string {
  return `% Feature '${command}' is not implemented in this simulator (${missing})`;
}

export const ASA_UNIMPLEMENTED_REASONS: Readonly<Record<string, string>> = Object.freeze({
  'show module': 'the simulated chassis is fixed-configuration',
  'packet-capture': 'no capture buffer model exists yet',
});

export function asaAmbiguous(typed: string): string {
  return `ERROR: % Ambiguous command:  "${typed}"`;
}

export const ASA_FAILOVER_DISABLED = 'ERROR: Cannot execute command on mate because failover is disabled';

export const ASA_STANDBY_WARNING = [
  '  **** WARNING ****',
  '        Configuration Replication is NOT performed from Standby unit to Active unit.',
  '        Configurations are no longer synchronized.',
].join('\n');

export const ASA_NO_RELAY_SERVER = [
  'DHCPRA: Warning - There are no DHCP servers configured!',
  'No relaying can be done without a server!',
  "Use the 'dhcprelay server <server_ip> <server_interface>' command",
].join('\n');
export const ASA_PASSWORD_AGAINST_POLICY = 'ERROR: Password must contain:\nERROR: a value that complies with the password policy';
export const ASA_USERNAME_FAILED = 'ERROR: Username addition failed.';
export const ASA_OWN_PASSWORD = 'ERROR: Changing your own password is prohibited';
export const ASA_OWN_ACCOUNT = 'ERROR: You cannot delete all usernames because you are not allowed to delete yourself';
export const ASA_NO_RELOAD = 'No reload is scheduled.';
