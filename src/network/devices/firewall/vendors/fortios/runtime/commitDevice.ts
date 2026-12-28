import { IPv6Address } from '@/network/core/types';
import { Nat64Prefix } from '@/network/nat/nat64/Nat64Prefix';
import { fortiLogStamp } from '../diag/timeCommands';
import type { SearchEngineMode } from '../../../inspection/SearchEngines';
import { resolveFortiTimezone } from '../schema/timezones';
import { isSessionDirtyMode } from '../../../session/SessionDirty';
import { FortiMessages } from '../FortiMessages';
import type { Firewall } from '../../../Firewall';
import type { AntivirusFailopen } from '../../../health/SystemLoad';
import type { FortiCommitDevice, FortiSchemaEnvironment } from '../schema/types';
import {
  makeSchedule, makeOnetimeSchedule, makeScheduleGroup,
} from '../../../model/ScheduleObject';
import { vipAddress } from '../../../model/AddressObject';
import { identityCommitHandlers } from '../commit/identityCommits';
import { vpnCommitHandlers } from '../commit/vpnCommits';
import {
  applyBalancedVipToFirewall, applyCentralSnatToFirewall, applyFqdnVipToFirewall,
  applyVipToFirewall, applyVip6ToFirewall, applyNat64VipToFirewall, applyNat46VipToFirewall, applyIpPool6ToFirewall, categoryEntry,
  centralSnatRuleId,
  filterTable, untrustedCertAction, urlEntry, utmAction, vipRuleId,
} from '../commit/objectCommits';
import type { PolicyRoutePrefix } from '../../../l3/PolicyRouteTable';
import { makeIpPool, type IpPoolType } from '../../../nat/IpPool';
import { proxyOwnerKey } from '../../../Firewall';
import { passwordHistoryRefusal, passwordHistoryThreshold } from '../schema/passwordPolicy';

const DNS64_PREFIX_LENGTH = 96;

function applyComposedProxies(fw: Firewall, vipName: string): string | void {
  for (const proxy of fw.getAccessProxies().proxiesOfVip(vipName)) {
    const patch = fw.getAccessProxies().compose(proxy.name);
    if (patch !== undefined) return applyBalancedVipToFirewall(fw, patch);
  }
}

export function buildCommitDevice(
  fw: Firewall, environment: FortiSchemaEnvironment,
): FortiCommitDevice {
  return {
      applyInterface(name, patch) {
        if (patch.type === 'vlan' && patch.parent && patch.vlanId) fw.declareVlanInterface(name, patch.parent, patch.vlanId);
        if (patch.vdom) fw.assignInterfaceToVdom(name, patch.vdom);
        if (patch.addressingMode) fw.getDhcp().setClientMode(name, patch.leasePolicy ?? null);
        if (patch.dhcpClient) fw.getDhcp().setClientOptions(name, patch.dhcpClient);
        if (patch.ip && patch.mask) fw.configureInterface(name, { ip: patch.ip, mask: patch.mask });
        if (patch.remoteIp !== undefined) fw.configureInterface(name, { remoteIp: patch.remoteIp, loopback: patch.loopback });
        if (patch.up !== undefined) fw.setInterfaceUp(name, patch.up);
        if (patch.allowAccess) fw.setAllowedAccess(name, patch.allowAccess);
        fw.setInterfaceMtu(name, patch.mtu);
        if (patch.vrf !== undefined) fw.configureInterface(name, { vrf: patch.vrf });
        if (patch.explicitWebProxy !== undefined) fw.setExplicitProxyInterface(name, patch.explicitWebProxy);
        if (patch.macOverride !== undefined) fw.setInterfaceMacOverride(name, patch.macOverride);
        if (patch.netflowSampler !== undefined) fw.setNetflowSampler(name, patch.netflowSampler);
        if (patch.lldp) fw.setInterfaceLldp(name, patch.lldp.transmission, patch.lldp.reception);
        if (patch.deviceIdentification !== undefined) {
          fw.getDeviceInventory().setIdentification(name, patch.deviceIdentification);
        }
        if (patch.aggregate) {
          fw.declareAggregate(name, {
            members: [...patch.aggregate.members],
            lacpMode: patch.aggregate.lacpMode,
            lacpSpeed: patch.aggregate.lacpSpeed,
            algorithm: patch.aggregate.algorithm,
            minLinks: patch.aggregate.minLinks,
            minLinksDown: patch.aggregate.minLinksDown,
            lacpHaSecondary: patch.aggregate.lacpHaSecondary,
          });
        }
      },
      removeInterface(name) {
        fw.removeVlanInterface(name);
      },
      applyZone(name, members, intrazone) {
        const zones = fw.getZoneTable();
        if (!zones.getZone(name)) zones.createZone(name);
        zones.setIntraZoneAction(name, intrazone === 'allow' ? 'allow' : 'deny');
        zones.setInterfaces(name, members);
      },
      removeZone(name) {
        fw.getZoneTable().deleteZone(name);
      },
      isSdwanZone(name) {
        return fw.getSdwanTable().zoneNames().includes(name);
      },
      applyStaticRoute(route) {
        fw.applySdwanStaticRoute(route);
      },
      applySdwan(patch) {
        return fw.applySdwan(patch);
      },
      applyHa(patch) {
        return fw.applyHa(patch);
      },
      hasInterface(name) {
        return fw.getPort(name) !== undefined;
      },
      applyRip(patch) {
        return fw.getRouting().applyRip(patch);
      },
      applyOspf(patch) {
        return fw.getRouting().applyOspf(patch);
      },
      applyOspf6(patch) {
        fw.getRouting().applyOspf6(patch);
      },
      applyPrefixList6(list) {
        fw.getRouting().applyPrefixList6(list);
      },
      removePrefixList6(name) {
        fw.getRouting().removePrefixList6(name);
      },
      applyVrfLeaks(leaks) {
        fw.applyVrfLeaks(leaks);
      },
      applyBgp(patch) {
        return fw.applyBgpWithBfd(patch);
      },
      applyDhcpScope(scope) {
        return fw.getDhcp().upsertScope(scope) ?? undefined;
      },
      interfaceIsDhcpClient(name) {
        return fw.getDhcp().isClientInterface(name);
      },
      removeDhcpScope(id) {
        fw.getDhcp().removeScope(id);
      },
      applyIpv6RouterAdvertisement(iface, options) {
        fw.applyIpv6RouterAdvertisement(iface, options);
      },
      applyDhcp6Scope(scope) {
        fw.applyDhcp6Scope(scope);
      },
      removeDhcp6Scope(id) {
        fw.removeDhcp6Scope(id);
      },
      acquireDhcpLease(iface) {
        fw.getDhcp().startClient(iface);
      },
      removeStaticRoute(id) {
        fw.forgetSdwanStaticRoute(id);
        fw.getRouteTable().removeStaticsBySource(id);
        fw.getRouteTable().removeStaticById(id);
      },
      applySchedule(schedule) {
        const built = makeSchedule(schedule.name, schedule.days, schedule.start, schedule.end);
        if (built) fw.setSchedule(built);
      },
      removeSchedule(name) {
        fw.getScheduleStore().remove(name);
      },
      applyTrafficShaper(shaper) {
        fw.getShaperStore().upsert(shaper);
      },
      applyPerIpShaper(shaper) {
        fw.getShaperStore().upsertPerIp(shaper);
      },
      removePerIpShaper(name) {
        fw.getShaperStore().removePerIp(name);
      },
      applyIpsCustom(signature) {
        const profiles = fw.getUtmProfiles();
        const known = profiles.ipsCustomSignatures().find(existing => existing.tag === signature.tag);
        const ruleId = known?.ruleId ?? 1 + profiles.ipsCustomSignatures()
          .reduce((highest, existing) => Math.max(highest, existing.ruleId), 0);
        profiles.setIpsCustom({ ...signature, ruleId });
      },
      removeIpsCustom(tag) {
        fw.getUtmProfiles().removeIpsCustom(tag);
      },
      applyIpsSensor(sensor) {
        fw.getUtmProfiles().setIpsSensor(sensor);
      },
      removeIpsSensor(name) {
        fw.getUtmProfiles().removeIpsSensor(name);
      },
      removeTrafficShaper(name) {
        fw.getShaperStore().remove(name);
      },
      applyOnetimeSchedule(schedule) {
        const built = makeOnetimeSchedule(schedule.name, schedule.start, schedule.end);
        if (!built) return 'start and end must read hh:mm yyyy/mm/dd, end after start.';
        fw.setSchedule(built);
      },
      applyScheduleGroup(group) {
        const store = fw.getScheduleStore();
        const unknown = group.members.filter(member => store.get(member) === undefined);
        if (unknown.length > 0) return `unknown schedule ${unknown[0]}.`;
        fw.setSchedule(makeScheduleGroup(group.name, group.members));
      },
      applyNtp(settings) {
        return fw.getNtp().apply(settings);
      },
      applySnmpSysinfo(settings) {
        fw.getSnmp().applySysinfo(settings);
      },
      applySnmpCommunity(settings) {
        fw.getSnmp().applyCommunity(settings);
      },
      removeSnmpCommunity(id) {
        fw.getSnmp().removeCommunity(id);
      },
      applySnmpUser(settings) {
        fw.getSnmp().applyUser(settings);
      },
      removeSnmpUser(name) {
        fw.getSnmp().removeUser(name);
      },
      applySnmpMibView(view) {
        fw.getSnmp().applyMibView(view);
      },
      removeSnmpMibView(name) {
        fw.getSnmp().removeMibView(name);
      },
      applyVdomSettings(settings) {
        fw.setCentralNat(settings.centralNat);
        fw.setTcpSessionWithoutSyn(settings.tcpSessionWithoutSyn);
        fw.setRecordsDeniedSessions(settings.recordsDeniedSessions);
        fw.setStrictSourceCheck(settings.strictSourceCheck);
        fw.setAsymmetricRouting(settings.asymmetricRouting);
        fw.setOperationMode(settings.opmode);
        if (settings.manageIP && settings.manageIP !== '0.0.0.0') {
          fw.setManagementAddress(settings.manageIP,
            settings.manageMask ?? '255.255.255.0', settings.gateway);
        }
      },
      setVdomLldp(transmission, reception) {
        fw.setVdomLldp(transmission, reception);
      },
      setSessionDirtyMode(mode) {
        if (isSessionDirtyMode(mode)) fw.setSessionDirtyMode(mode);
      },
      onPolicyChanged(policyId, policyMode) {
        fw.onPolicyChanged(policyId,
          isSessionDirtyMode(policyMode) ? policyMode : 'check-all');
      },
      applyDnsSettings(settings) {
        fw.getDnsClient().applySettings(settings);
      },
      resolveFqdnNow(fqdn) {
        fw.getDnsClient().forget(fqdn);
        fw.getDnsClient().query(fqdn);
        fw.refreshFqdnVips();
      },
      applyDns64(settings) {
        fw.setDns64(settings && {
          prefix: Nat64Prefix.embeddingAnyIpv4(new IPv6Address(settings.prefix.split('/')[0]), DNS64_PREFIX_LENGTH), alwaysSynthesize: settings.alwaysSynthesize,
        });
      },
      applyDnsServerInterface(entry) {
        fw.getDnsServer().applyInterface(entry);
      },
      removeDnsServerInterface(iface) {
        fw.getDnsServer().removeInterface(iface);
      },
      applyDnsZone(zone) {
        fw.getDnsServer().applyZone(zone);
      },
      removeDnsZone(name) {
        fw.getDnsServer().removeZone(name);
      },
      applyConsoleSettings(settings) {
        fw.getConsoleSettings().apply(settings);
      },
      applyGlobalSettings(settings) {
        if (settings.hostname !== undefined && settings.hostname.length > 0) {
          fw.applyDeviceName(settings.hostname);
        }
        const zone = settings.timezone === undefined
          ? null : resolveFortiTimezone(settings.timezone);
        if (zone) fw.setTimezone(zone.name);
        fw.setMultiVdom(settings.multiVdom);
        if (settings.cfgSaveMode !== undefined) {
          fw.getSavedConfiguration().setMode(
            settings.cfgSaveMode, () => fw.getRunningConfig());
        }
        if (settings.authHttpPort !== undefined && settings.authHttpsPort !== undefined) {
          fw.setAuthPortalPorts(settings.authHttpPort, settings.authHttpsPort);
        }
        if (settings.authKeepAlive !== undefined) {
          fw.getIdentityTable().setKeepAlive(settings.authKeepAlive);
        }
        if (settings.fragmentMemoryMb !== undefined) {
          fw.getFragmentReassembly().setThresholdMegabytes(settings.fragmentMemoryMb);
        }
        if (settings.ipConflictDetection !== undefined) {
          fw.getIpConflictDetection().setEnabled(settings.ipConflictDetection);
        }
        if (settings.sshAlgorithms !== undefined) fw.setSshAlgorithms(settings.sshAlgorithms);
        fw.setManagementPorts({
          ssh: settings.adminSshPort,
          telnet: settings.adminTelnetPort,
          http: settings.adminHttpPort,
          https: settings.adminHttpsPort,
        });
        if (settings.adminTimeoutMin !== undefined) {
          fw.setAdminIdleTimeout(settings.adminTimeoutMin);
        }
        if (settings.adminSshPassword !== undefined) fw.setSshPasswordAllowed(settings.adminSshPassword);
        if (settings.adminLoginMax !== undefined) fw.setAdminLoginMax(settings.adminLoginMax);
        if (settings.adminConcurrent !== undefined) fw.setAdminConcurrent(settings.adminConcurrent);
        if (settings.adminLockoutThreshold !== undefined
          && settings.adminLockoutDurationSec !== undefined) {
          fw.setAdminLockout(
            settings.adminLockoutThreshold, settings.adminLockoutDurationSec);
        }
        fw.getLoginBanners().enable('pre', settings.preLoginBanner === true);
        fw.getLoginBanners().enable('post', settings.postLoginBanner === true);
        fw.setGlobalLldp(
          settings.lldpTransmission === true, settings.lldpReception === true);
        if (settings.conserveThresholds !== undefined) {
          fw.getSystemLoad().setThresholds(settings.conserveThresholds);
        }
        if (settings.revisionOnLogout !== undefined) {
          fw.setRevisionOnLogout(settings.revisionOnLogout);
        }
        if (settings.avFailopen !== undefined) {
          fw.getSystemLoad().setAntivirusFailopen(
            settings.avFailopen as AntivirusFailopen);
        }
        if (settings.adminHttpsRedirect !== undefined) {
          fw.setAdminHttpsRedirect(settings.adminHttpsRedirect);
        }
        if (settings.adminServerCertificate !== undefined) {
          fw.setAdminServerCertificate(settings.adminServerCertificate);
        }
        if (settings.sessionTimers !== undefined) {
          fw.setDeniedSessionTimeout(settings.sessionTimers.blockedSec);
          fw.setSessionTimers({
            tcpHandshake: settings.sessionTimers.tcpHalfOpenSec,
            tcpHalfClose: settings.sessionTimers.tcpHalfCloseSec,
            tcpTimeWait: settings.sessionTimers.tcpTimeWaitSec,
            tcpReset: settings.sessionTimers.tcpResetSec,
            udp: settings.sessionTimers.udpIdleSec,
          });
        }
      },
      applySessionTtlDefault(seconds) {
        fw.getSessionTtl().setDefault(seconds);
      },
      applySessionTtlPort(entry) {
        fw.getSessionTtl().upsertPort(entry);
      },
      removeSessionTtlPort(id) {
        fw.getSessionTtl().removePort(id);
      },
      applySessionHelper(entry) {
        fw.getSessionHelpers().upsert(entry);
      },
      removeSessionHelper(id) {
        fw.getSessionHelpers().remove(id);
      },
      applyIpMacBindingSetting(setting) {
        fw.getIpMacBindings().configure(setting);
      },
      applyMulticastPolicy(policy) {
        fw.getMulticastPolicies().upsert(policy);
      },
      removeMulticastPolicy(id) {
        fw.getMulticastPolicies().remove(id);
      },
      ipTranslations() {
        return [...fw.getIpTranslations().values()];
      },
      applyIpTranslation(entry) {
        fw.getIpTranslations().set(entry.id, entry);
      },
      removeIpTranslation(id) {
        fw.getIpTranslations().delete(id);
      },
      applyInterfacePolicy(policy) {
        fw.getInterfacePolicies().upsert(policy);
      },
      removeInterfacePolicy(id) {
        fw.getInterfacePolicies().remove(id);
      },
      applyMulticastAddress(name, start, end) {
        fw.getMulticastPolicies().upsertAddress(name, start, end);
      },
      removeMulticastAddress(name) {
        fw.getMulticastPolicies().removeAddress(name);
      },
      applyMulticastRouting(enabled) {
        fw.getMulticastPolicies().setRouting(enabled);
      },
      applyIpMacBinding(entry) {
        fw.getIpMacBindings().upsert(entry);
      },
      removeIpMacBinding(id) {
        fw.getIpMacBindings().remove(id);
      },
      hasSessionHelperTwin(entry) {
        return fw.getSessionHelpers().hasTwin(entry);
      },
      applyLdbMonitor(monitor) {
        fw.getLdbMonitors().set(monitor);
      },
      applyLinkMonitor(monitor) {
        fw.getLinkMonitors().set(monitor);
      },
      removeLinkMonitor(name) {
        fw.getLinkMonitors().remove(name);
      },
      applyFragmentMemoryThreshold(megabytes) {
        fw.getFragmentReassembly().setThresholdMegabytes(megabytes);
      },
      refusePasswordReuse(admin, secret) {
        return passwordHistoryRefusal(
          admin, secret, environment, fw.getPasswordHistory());
      },
      applyIpv6Address(iface, address, prefixLength) {
        return fw.configureIpv6Interface(iface, address, prefixLength);
      },
      applyIpv6AllowAccess(iface, services) {
        fw.setIpv6AllowAccess(iface, services);
      },
      applyIpv6StaticRoute(route) {
        fw.applyIpv6StaticRoute(route);
      },
      removeIpv6StaticRoute(id) {
        fw.removeIpv6StaticRoute(id);
      },
      localStamp() {
        return fortiLogStamp(fw, fw.now()).split(' ');
      },
      refuseBoundInterface(iface, excludingTables) {
        if (iface.length === 0) return null;
        const holders = (environment.referenceHolders?.(['system', 'interface'], iface)
          ?? []).filter(line => ![...excludingTables, 'firewall.address'].some(table => line.includes(` ${table}`)));
        if (holders.length === 0) return null;
        return FortiMessages.notInDatasource(iface,
          `"${iface}" is still referenced — `
          + `\`diagnose sys cmdb refcnt show system.interface.name ${iface}\` `
          + `lists ${holders.length === 1 ? 'it' : `all ${holders.length}`}; `
          + 'remove the reference before adding the interface here.');
      },
      refuseReuseLimit(limit) {
        const kept = passwordHistoryThreshold(environment);
        if (limit <= kept) return null;
        return `reuse-password-limit cannot exceed user-history-password-threshold `
          + `(${kept}).`;
      },
      removeLdbMonitor(name) {
        fw.getLdbMonitors().remove(name);
      },
      applyBalancedVip(vip) {
        return applyBalancedVipToFirewall(fw, vip);
      },
      applyAccessProxyVip(vip) {
        fw.getAccessProxies().setVip(vip);
        return applyComposedProxies(fw, vip.name);
      },
      removeAccessProxyVip(name) {
        fw.getAccessProxies().removeVip(name);
      },
      applyAccessProxy(proxy) {
        fw.getAccessProxies().setProxy(proxy);
        return applyComposedProxies(fw, proxy.vip);
      },
      removeAccessProxy(name) {
        fw.getAccessProxies().removeProxy(name);
      },
      applyAccessProxyVirtualHost(host) {
        fw.getAccessProxies().setVirtualHost(host);
        for (const proxy of fw.getAccessProxies().proxyNames()) applyComposedProxies(fw, fw.getAccessProxies().vipNameOf(proxy));
      },
      removeAccessProxyVirtualHost(name) {
        fw.getAccessProxies().removeVirtualHost(name);
      },
      applyIpsGlobal(settings) {
        fw.getSystemLoad().setIpsFailOpen(settings.failOpen);
      },
      applyReplacementMessage(message, buffer) {
        fw.getLoginBanners().setBuffer(message, buffer);
      },
      setDhcpRelayOption(iface, on) {
        fw.getDhcp().setRelayAgentOption(iface, on);
      },
      setDhcpRelay(iface, servers) {
        fw.getDhcp().setRelay(iface, servers);
      },
      setCaptivePortalInterface(iface, on) {
        fw.setCaptivePortalInterface(iface, on);
      },
      refreshCaptivePortal() {
        fw.refreshCaptivePortal();
      },
      applySyslogCollector(settings) {
        fw.getSyslogCollectors().applySettings(settings);
      },
      applyAccessList(list) {
        fw.getRouting().applyAccessList(list);
      },
      removeAccessList(name) {
        fw.getRouting().removeAccessList(name);
      },
      applyPrefixList(list) {
        fw.getRouting().applyPrefixList(list);
      },
      applyRouteMap(patch) {
        fw.getRouting().applyRouteMap(patch);
      },
      applyAsPathList(patch) {
        fw.getRouting().applyAsPathList(patch);
      },
      applyCommunityList(patch) {
        fw.getRouting().applyCommunityList(patch);
      },
      removeCommunityList(name) {
        fw.getRouting().removeCommunityList(name);
      },
      applyGreTunnel(name, tunnel) {
        return fw.applyGreTunnel(name, tunnel);
      },
      removeGreTunnel(name) {
        fw.removeGreTunnel(name);
      },
      applyExplicitProxy(settings) {
        fw.applyExplicitProxy(settings);
      },
      applyProxyPolicy(id, policy) {
        fw.applyProxyPolicy(id, policy);
      },
      removeProxyPolicy(id) {
        fw.removeProxyPolicy(id);
      },
      applySniffer(profile) {
        fw.getSniffers().upsert(profile);
      },
      removeSniffer(id) {
        fw.getSniffers().remove(id);
      },
      applyInternetServiceCustom(service) {
        fw.getVdom().objects.internetServices.upsert(service);
      },
      removeInternetServiceCustom(name) {
        fw.getVdom().objects.internetServices.remove(name);
      },
      applyProxyAddress(entry) {
        fw.getProxyAddresses().upsert(entry);
      },
      removeProxyAddress(name) {
        fw.getProxyAddresses().remove(name);
      },
      applyVxlan(name, device) {
        return fw.applyVxlan(name, device);
      },
      removeVxlan(name) {
        fw.removeVxlan(name);
      },
      applyIpsecConcentrator(id, concentrator) {
        return fw.applyIpsecConcentrator(id, concentrator);
      },
      removeIpsecConcentrator(id) {
        fw.removeIpsecConcentrator(id);
      },
      applyPkiPeer(peer) {
        fw.getPkiPeers().setPeer(peer);
        fw.syncIpsecTunnels();
      },
      applyOcspServer(entry) {
        fw.getOcspPolicy().setServer(entry);
      },
      removeOcspServer(name) {
        fw.getOcspPolicy().removeServer(name);
      },
      applyCrlSource(source) {
        fw.getCrlPolicy().setSource(source);
      },
      removeCrlSource(name) {
        fw.getCrlPolicy().removeSource(name);
      },
      applyCrlVerification(verification) {
        fw.getCrlPolicy().setVerification(verification);
      },
      applyCertificateSettings(settings) {
        fw.getOcspPolicy().setSettings(settings);
      },
      removePkiPeer(name) {
        fw.getPkiPeers().removePeer(name);
      },
      applyPkiPeerGroup(name, members) {
        fw.getPkiPeers().setGroup(name, members);
      },
      removePkiPeerGroup(name) {
        fw.getPkiPeers().removeGroup(name);
      },
      applyNetflow(settings) {
        fw.applyNetflow(settings);
      },
      applyBfdNeighbors(neighbours) {
        return fw.applyBfdNeighbors(neighbours);
      },
      applyKeyChain(patch) {
        fw.getRouting().applyKeyChain(patch);
      },
      removeKeyChain(name) {
        fw.getRouting().removeKeyChain(name);
      },
      removeAsPathList(name) {
        fw.getRouting().removeAsPathList(name);
      },
      removeRouteMap(name) {
        fw.getRouting().removeRouteMap(name);
      },
      removePrefixList(name) {
        fw.getRouting().removePrefixList(name);
      },
      applyPasswordExpiry(policy) {
        fw.applyPasswordExpiry(policy);
      },
      applyPolicyCaptureSize(megabytes) {
        fw.getPolicyCaptures().setMaxSizeMb(megabytes);
      },
      applyLogRolling(policy) {
        fw.getLogRoller().apply(policy);
      },
      silenceLogEvents(subtypes) {
        fw.getLogStore().silenceEvents(subtypes);
      },
      applyLogSettings(patch) {
        fw.getLogSettings().apply(patch);
      },
      applySyslogFilter(settings) {
        fw.getSyslogCollectors().applyFilter(settings);
      },
      maxVirtualDomains() {
        return fw.maxVdoms();
      },
      applyVdomProperty(vdom, limits) {
        return fw.applyVdomProperty(vdom, limits);
      },
      vdomCeiling(resource) {
        return fw.vdomCeiling(resource);
      },
      applyVdom(name) {
        fw.getVdomRegistry().create(name);
      },
      removeVdom(name) {
        fw.getVdomRegistry().remove(name);
      },
      applyVdomLink(name) {
        fw.createVdomLink(name);
      },
      removeVdomLink(name) {
        fw.removeVdomLink(name);
      },
      applyGeoIpOverride(override) {
        fw.applyGeoIpOverride(override);
      },
      removeGeoIpOverride(name) {
        return fw.removeGeoIpOverride(name);
      },
      applySwitchInterface(name, patch) {
        fw.setSwitchInterface(name, patch);
      },
      removeSwitchInterface(name) {
        fw.removeSwitchInterface(name);
      },
      applyAntivirusProfile(profile) {
        fw.getUtmProfiles().setAntivirus({
          name: profile.name,
          httpScan: utmAction(profile.http),
          ftpScan: utmAction(profile.ftp),
          smtpScan: utmAction(profile.smtp),
          quarantineSec: profile.quarantineSec,
          comment: profile.comment,
        });
      },
      removeAntivirusProfile(name) {
        fw.getUtmProfiles().removeAntivirus(name);
      },
      applyApplicationList(list) {
        fw.getUtmProfiles().setApplicationList({
          name: list.name,
          entries: list.entries.map(entry => ({
            id: entry.id,
            application: entry.application,
            action: entry.action === 'allow' ? 'allow' : 'block',
            log: entry.log,
            quarantineSec: entry.quarantineSec,
          })),
          otherApplicationAction: list.otherApplicationAction === 'block' ? 'block' : 'allow',
          comment: list.comment,
        });
      },
      removeApplicationList(name) {
        fw.getUtmProfiles().removeApplicationList(name);
      },
      applyWebFilterProfile(profile) {
        fw.getUtmProfiles().setWebFilter({
          name: profile.name,
          urlFilterTable: profile.urlFilterTable,
          categoryFilters: profile.categoryFilters.map(categoryEntry),
          logAllUrl: profile.logAllUrl,
          featureSet: profile.featureSet,
          safeSearch: profile.safeSearch.filter((option): option is 'url' | 'header' => option === 'url' || option === 'header'),
          youtubeRestrict: profile.youtubeRestrict === 'strict' || profile.youtubeRestrict === 'moderate' ? profile.youtubeRestrict : 'none',
          vimeoRestrict: profile.vimeoRestrict,
          comment: profile.comment,
        });
      },
      applyWebFilterOverrides(settings) { fw.setWebFilterOverrides(settings); },
      applySearchEngine(engine) {
        fw.getUtmProfiles().setSearchEngine({ ...engine, safesearch: engine.safesearch as SearchEngineMode });
      },
      removeSearchEngine(name) {
        fw.getUtmProfiles().removeSearchEngine(name);
      },
      webFilterFeatureSet(name) {
        return fw.getUtmProfiles().getWebFilter(name)?.featureSet;
      },
      removeWebFilterProfile(name) {
        fw.getUtmProfiles().removeWebFilter(name);
      },
      applyDnsFilterProfile(profile) {
        fw.getUtmProfiles().setDnsFilter({
          name: profile.name,
          domainFilterTable: profile.domainFilterTable,
          blockAction: profile.blockAction,
          redirectPortal: profile.redirectPortal,
          redirectPortal6: profile.redirectPortal6,
          categoryFilters: profile.categoryFilters.map(categoryEntry),
          comment: profile.comment,
        });
      },
      removeDnsFilterProfile(name) {
        fw.getUtmProfiles().removeDnsFilter(name);
      },
      applyFileFilterProfile(profile) {
        fw.getUtmProfiles().setFileFilter(profile);
      },
      removeFileFilterProfile(name) {
        fw.getUtmProfiles().removeFileFilter(name);
      },
      applySslSshProfile(profile) {
        fw.getUtmProfiles().setSslSsh({
          name: profile.name,
          httpsMode: profile.httpsMode === 'certificate-inspection'
            || profile.httpsMode === 'deep-inspection'
            ? profile.httpsMode
            : 'disable',
          httpsPorts: [...profile.httpsPorts],
          caName: profile.caName,
          untrustedCaName: profile.untrustedCaName,
          serverCertMode: profile.serverCertMode,
          untrustedCert: untrustedCertAction(profile.untrustedCert),
          sniServerCertCheck: profile.sniServerCertCheck === 'strict' || profile.sniServerCertCheck === 'disable' ? profile.sniServerCertCheck : 'enable',
          minSslVersion: profile.minSslVersion,
          clientCertificate: profile.clientCertificate === 'inspect' || profile.clientCertificate === 'block' ? profile.clientCertificate : 'bypass',
          exemptions: profile.exemptions?.map(entry => ({ ...entry })),
          comment: profile.comment,
        });
      },
      removeSslSshProfile(name) {
        fw.getUtmProfiles().removeSslSsh(name);
      },
      applyProtocolOptions(options) {
        fw.getUtmProfiles().setProtocolOptions({
          name: options.name,
          httpPorts: [...options.httpPorts],
          httpsPorts: [...options.httpsPorts],
          ftpPorts: [...options.ftpPorts],
          dnsPorts: [...options.dnsPorts],
          oversizeLimitMb: options.oversizeLimitMb,
          blockOversize: options.blockOversize,
          comment: options.comment,
        });
      },
      removeProtocolOptions(name) {
        fw.getUtmProfiles().removeProtocolOptions(name);
      },
      ...identityCommitHandlers(fw),
      ...vpnCommitHandlers(fw),
      applyUrlFilterTable(table) {
        fw.getUtmProfiles().setUrlFilterTable(filterTable(table));
      },
      removeUrlFilterTable(id) {
        fw.getUtmProfiles().removeUrlFilterTable(id);
      },
      applyDomainFilterTable(table) {
        fw.getUtmProfiles().setDomainFilterTable(filterTable(table));
      },
      removeDomainFilterTable(id) {
        fw.getUtmProfiles().removeDomainFilterTable(id);
      },
      applyIpPool(pool) {
        fw.setIpPool(makeIpPool({ ...pool, type: pool.type as IpPoolType }));
      },
      removeIpPool(name) {
        fw.removeIpPool(name);
      },
      applyIpPool6(pool) {
        applyIpPool6ToFirewall(fw, pool);
      },
      removeIpPool6(name) {
        fw.getNat66().removePool(name);
        fw.removeNat46Pool(name);
      },
      applyNat64Vip(vip) {
        applyNat64VipToFirewall(fw, vip);
      },
      applyVip6(vip) {
        applyVip6ToFirewall(fw, vip);
      },
      removeVip6(name) {
        fw.getNat66().removeMapping(name);
        fw.removeNat64Vip(name);
        fw.getObjectStore().removeAddress(name);
      },
      applyFqdnVip(vip) {
        return applyFqdnVipToFirewall(fw, vip);
      },
      applyStaticArp(id, entry) {
        fw.bindStaticArp(id, entry.ip, entry.mac, entry.interface);
      },
      removeStaticArp(id) {
        fw.unbindStaticArp(id);
      },
      applyProxyArp(id, entry) {
        fw.setProxyArpEntries(proxyOwnerKey('proxy-arp', id), [{
          from: entry.ip, to: entry.endIp === '0.0.0.0' ? entry.ip : entry.endIp, iface: entry.interface,
        }]);
      },
      removeProxyArp(id) {
        fw.clearProxyArpEntries(proxyOwnerKey('proxy-arp', id));
      },
      applyShapingPolicy(draft, position) {
        const store = fw.getVdom().shapers.shapingPolicies;
        store.remove(draft.id);
        store.insertAt(position < 0 ? Number.MAX_SAFE_INTEGER : position, { ...draft, action: 'allow' });
      },
      removeShapingPolicy(id) {
        fw.getVdom().shapers.shapingPolicies.remove(id);
      },
      applyVip(vip) {
        applyVipToFirewall(fw, vip);
      },
      applyNat46Vip(vip) {
        applyNat46VipToFirewall(fw, vip);
      },
      removeVip(name) {
        fw.removeNat46Vip(name);
        fw.getNatPolicy().remove(vipRuleId(name));
        fw.setSslOffload(vipRuleId(name), name, undefined);
        fw.getObjectStore().removeAddress(name);
        fw.clearProxyArpEntries(proxyOwnerKey('vip', name));
      },
      applyCentralSnat(entry) {
        applyCentralSnatToFirewall(fw, entry);
      },
      removeCentralSnat(id) {
        fw.getNatPolicy().remove(centralSnatRuleId(id));
      },
      applyCentralSnat6(entry) {
        fw.getNat66().setCentralRule(entry);
      },
      removeCentralSnat6(id) {
        fw.getNat66().removeCentralRule(id);
      },
      applyPolicyRoute(route) {
        fw.getPolicyRoutes().upsert({
          id: route.id,
          enabled: route.enabled,
          action: route.action,
          inputDevices: route.inputDevices,
          sourcePrefixes: route.sources.map(toPrefix).filter(isPrefix),
          destinationPrefixes: route.destinations.map(toPrefix).filter(isPrefix),
          protocol: route.protocol,
          startPort: route.startPort,
          endPort: route.endPort,
          startSourcePort: route.startSourcePort,
          endSourcePort: route.endSourcePort,
          tos: route.tos,
          tosMask: route.tosMask,
          inputDeviceNegate: route.inputDeviceNegate,
          sourceNegate: route.sourceNegate,
          destinationNegate: route.destinationNegate,
          outputDevice: route.outputDevice,
          gateway: route.gateway,
          comment: route.comment,
        }, route.position);
      },
      removePolicyRoute(id) {
        fw.getPolicyRoutes().remove(id);
      },
      applyMemoryLog(patch) {
        if (patch.capacity !== undefined) fw.getLogStore().setCapacity(patch.capacity);
        if (patch.maxBytes !== undefined) fw.getLogStore().setMaxBytes(patch.maxBytes);
        if (patch.fullThresholds) fw.getLogStore().setFullThresholds(patch.fullThresholds);
        if (patch.enabled === false) fw.getLogStore().clear();
        fw.getSystemLoad().reassess();
      },
  };
}

function toPrefix(raw: string): PolicyRoutePrefix | null {
  const [network, length] = raw.split('/');
  if (network === undefined) return null;
  if (length === undefined) return { network, mask: '255.255.255.255' };

  const bits = Number.parseInt(length, 10);
  if (!Number.isFinite(bits) || bits < 0 || bits > 32) return null;
  return { network, mask: maskOfLength(bits) };
}

function isPrefix(value: PolicyRoutePrefix | null): value is PolicyRoutePrefix {
  return value !== null;
}

function maskOfLength(bits: number): string {
  const value = bits === 0 ? 0 : ((0xffffffff << (32 - bits)) >>> 0);
  return [24, 16, 8, 0].map(shift => (value >>> shift) & 0xff).join('.');
}
