import type { Firewall } from '../../../Firewall';
import {
  ACCESS_GROUPS, emptyRights, type AccessGroup, type AccessRight,
} from '../../../authz/AccessMatrix';
import type { FortiCommitDevice } from '../schema/types';

type IdentityHandlers = Pick<FortiCommitDevice,
  | 'applyLocalUser' | 'removeLocalUser' | 'applyFortiToken' | 'removeFortiToken' | 'applyEmailServer' | 'automation' | 'setBanPersistency'
  | 'applyUserGroup' | 'removeUserGroup'
  | 'applyRemoteAuthServer' | 'applyLdapServer' | 'removeRemoteAuthServer'
  | 'applyAuthSetting'
  | 'applyAccessProfile' | 'removeAccessProfile'
  | 'applyAdminAccount' | 'removeAdminAccount'
  | 'applyApiUser' | 'removeApiUser'>;

export function identityCommitHandlers(fw: Firewall): IdentityHandlers {
  return {
  applyLocalUser(user) {
    fw.getUserDirectory().setUser({
      name: user.name,
      type: user.type === 'radius' || user.type === 'tacacs+' || user.type === 'ldap' ? user.type : 'password',
      server: user.server,
      enabled: user.enabled,
      emailTo: user.emailTo,
      twoFactor: user.twoFactor === 'fortitoken' || user.twoFactor === 'fortitoken-cloud' || user.twoFactor === 'email' || user.twoFactor === 'sms' ? user.twoFactor : undefined,
      fortitoken: user.fortitoken,
    }, user.password);
  },
  applyFortiToken(serial, token) {
    fw.getUserDirectory().setToken({ serial, seed: token.seed, active: token.active });
  },
  removeFortiToken(serial) {
    fw.getUserDirectory().removeToken(serial);
  },
  applyEmailServer(settings) {
    fw.applyEmailServer(settings);
  },
  automation() {
    return fw.getAutomation();
  },
  setBanPersistency(persistency) {
    fw.setBanPersistency(persistency);
  },
  removeLocalUser(name) {
    fw.getUserDirectory().removeUser(name);
    fw.getIdentityTable().releaseUser(name);
  },
  applyUserGroup(group) {
    fw.getUserDirectory().setGroup({
      name: group.name,
      groupType: group.groupType === 'guest' ? 'guest' : 'firewall',
      members: [...group.members],
      matches: group.matches.map(match => ({
        id: match.id, serverName: match.serverName, groupName: match.groupName,
      })),
      authTimeoutMin: group.authTimeoutMin,
    });
  },
  removeUserGroup(name) {
    fw.getUserDirectory().removeGroup(name);
  },
  applyRemoteAuthServer(server) {
    fw.getUserDirectory().setServer({
      name: server.name,
      kind: server.kind,
      address: server.address,
      secret: server.secret,
      port: server.port,
      authType: server.authType,
      secondaryAddress: server.secondaryAddress,
      secondarySecret: server.secondarySecret,
      tertiaryAddress: server.tertiaryAddress,
      tertiarySecret: server.tertiarySecret,
    });
    if (server.kind === 'radius') fw.registerRadiusServer(server);
  },
  applyLdapServer(server) {
    fw.getUserDirectory().setServer({
      name: server.name,
      kind: 'ldap',
      address: server.address,
      secret: server.password ?? '',
      secondaryAddress: server.secondaryAddress,
      tertiaryAddress: server.tertiaryAddress,
      ldap: {
        port: server.port,
        baseDn: server.baseDn,
        cnid: server.cnid,
        bindType: server.bindType === 'regular' || server.bindType === 'anonymous' ? server.bindType : 'simple',
        username: server.username ?? '',
        password: server.password ?? '',
        security: server.security === 'ldaps' || server.security === 'starttls' ? server.security : 'disable',
        identityCheck: server.identityCheck,
        caCertificate: server.caCertificate,
        memberAttribute: server.memberAttribute,
        groupMemberCheck: server.groupMemberCheck === 'group-object' || server.groupMemberCheck === 'posix-group-object'
          ? server.groupMemberCheck : 'user-attr',
        groupSearchBase: server.groupSearchBase,
        groupObjectFilter: server.groupObjectFilter,
        recursive: server.recursive,
      },
    });
  },
  removeRemoteAuthServer(name) {
    const declared = fw.getUserDirectory().getServer(name);
    fw.getUserDirectory().removeServer(name);
    if (declared?.kind === 'radius') fw.forgetRadiusServer(declared);
  },
  applyAuthSetting(setting) {
    const seconds = setting.timeoutMinutes * 60;
    fw.getAuthPortal().setTimeoutSeconds(seconds);
    fw.getIdentityTable().setTimeoutPolicy(
      setting.timeoutType === 'hard-timeout' || setting.timeoutType === 'new-session'
        ? setting.timeoutType
        : 'idle-timeout',
      seconds);
    fw.setAuthPortalSecureHttp(setting.secureHttp === true);
  },
  applyAccessProfile(profile) {
    fw.getAccessMatrix().setProfile({
      name: profile.name,
      rights: accessRights(profile.rights),
      customGroups: ACCESS_GROUPS.filter(group => profile.rights[group] === 'custom'),
      permissions: Object.fromEntries(Object.entries(profile.permissions ?? {}).map(
        ([key, value]) => [key, value === 'read' || value === 'read-write' ? value : 'none'])) as Record<string, AccessRight>,
      comments: profile.comments,
      idleTimeoutMin: profile.idleTimeoutMin,
    });
  },
  removeAccessProfile(name) {
    fw.getAccessMatrix().removeProfile(name);
  },
  applyAdminAccount(admin) {
    fw.applyAdminAccount(admin);
  },
  removeAdminAccount(name) {
    fw.getAccessMatrix().removeAdmin(name);
  },
  applyApiUser(user) {
    fw.applyApiUser(user);
  },
  removeApiUser(name) {
    fw.removeApiUser(name);
  },
  };
}

export function accessRights(
  declared: Readonly<Record<string, string>>,
): Record<AccessGroup, AccessRight> {
  const out = emptyRights();
  for (const group of ACCESS_GROUPS) {
    const value = declared[group];
    out[group] = value === 'read' || value === 'read-write' ? value : 'none';
  }
  return out;
}
