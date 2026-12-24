/*
 * Probe: the simulator against a REAL FortiOS. `fixtures/fortios-syntax-corpus.txt` holds 303 commands made of syntax errors, malformed
 * lines, values out of range, wrong contexts and a few valid forms; `fixtures/fortios-7.6.2-syntax-capture.json` is the transcript the
 * same lines produced on a FortiGate-VM64-KVM v7.6.2 build3462 (the vrnetlab image, QEMU, over SSH), prompt included. The corpus is
 * replayed in order on a FortiGate (hints off: the NOTE lines are the simulator's own teaching layer) and every answer must equal the
 * capture, the prompt too. The captured transcript is the authority (rule 8), not the vendor documentation.
 *
 * Measured before the change: 225 of 298 aligned answers differed. Fixed: the whole error taxonomy (`Unknown action 0` alone for a command
 * outside its context, `command parse error before '<word>'` with the right word and return code -61 or 1 for `config`, `no object in the
 * end` / `incomplete command in the end` with -160, integer, range, enum, ip, netmask and length errors with their own texts and codes
 * -651, -61, -8, -9, -1, `new entry '<key>' added`, `entry is not found in table`, `delete table entry <key> unset oper error ret=-3`,
 * `Attribute '<name>' MUST be set.` with a discarded entry, `node_check_object fail!` for interface references, CIDR and non-contiguous
 * masks on an address, case-sensitive verbs, `get <table> <key>` refused). What is left (11 answers) is listed with its reason in
 * `fixtures/fortios-7.6.2-syntax-known-divergences.json` and is a ratchet: an answer that starts to match must leave the list.
 *
 * The first corpus was captured a second time on a box cleaned beforehand (the entries it creates were deleted first), which removed the
 * answers that only reflected leftovers of an earlier run (`DIFF_SVC`, `DIFF_VIP`). Nineteen captured answers of it are excluded
 * (`output: null`, each with its `excluded` reason in the capture file): twelve were typed while the real session still stood inside a
 * configuration context four read the wall clock or the lab and three print the lab addressing of the real box, so they cannot be compared; the same commands are compared cleanly in
 * the second corpus.
 * The second corpus (`fortios-syntax2-corpus.txt`, 325 lines, captured on the same image) adds the `execute`, `diagnose`, pipe and per-table
 * attribute error paths; the answers it still gets wrong (67, value-dependent runtime output, session-state cascades and tables a
 * single-vdom FortiGate refuses) are listed with their real and simulated first line in its known-divergences file and ratcheted the same way.
 *
 * The third corpus (`fortios-families-corpus.txt`, 287 lines) targets the VPN (IPsec, SSL), SD-WAN, log and user/authentication families:
 * value rejections, `get`/`diagnose`/`execute` trees and configuration tables; it caught the pre-shared key minimum length, the required
 * `phase1name`, the free-form `server` of RADIUS and LDAP, and 98 answers still open, each listed with its real and simulated first line.
 *
 * The system objects corpus (`fortios-sysobj-corpus.txt`, 212 lines) targets `config system` accprofile (with its custom permission sub-tables),
 * dhcp server, api-user, link-monitor, session-helper, zone, automation-trigger/action/stitch and admin. Measured on its first replay: 85 of 212
 * answers differed; fixed (the three automation tables, `edit 0` resolved at `show`, duplicate session helper -15, key label of `get` listings): the lease-time range text, the netmask and MAC address errors, the datasource error of a link-monitor interface, the
 * link-monitor `interval` minimum (20), `ha-priority` (1-50), `port` hidden under `ping` (1-65535), the session-helper port minimum, the SSH key
 * error lines, the zone attribute order. 23 stay listed with their reason (`custom` access rights are now real: the authorisation engine evaluates the per-area permission objects), and a share of the
 * rest reflects the state of the real box (a pre-existing fortilink DHCP server, an interface held by another object).
 *
 * The system settings corpus (`fortios-sysglobal-corpus.txt`, 200 lines) targets `config system` global, ntp (with ntpserver), snmp sysinfo,
 * community and user, fortiguard, central-management, auto-update, replacemsg-group and ha. Measured on its first replay: 159 of 199 answers
 * differed, most of them because a hostname with a space was accepted and changed the prompt of every later answer; fixed: the hostname
 * grammar (-56, -651), the timezone datasource error, the console timeout range, nine global settings that were unknown, the ntpserver gate on
 * `type custom`, the empty SNMP community name, node-checked source addresses, the HA group-id range. 77 stay listed: the tables
 * `snmp user`, `fortiguard`, `central-management` and `replacemsg-group` do not exist here (each needs the engine behind it first).
 *
 * The users corpus (`fortios-users-corpus.txt`, 207 lines) targets `config user` local, group, ldap, radius, peer, peergrp, password-policy and
 * setting. Measured on its first replay: 62 of 207 answers differed; fixed: the certificate references (`Invalid certificate name`, -651, the
 * default `Fortinet_Factory`), the RADIUS accounting interval range, the node-checked source addresses of RADIUS and LDAP, the RADIUS server and
 * secondary secret requirements at `next`, the peer CA requirement, the peer `cn-type` and `mandatory-ca-verify`. then the `password-policy` table (evaluated by the local user `passwd-policy`) and the RADIUS `accounting-server` table; 26 stay listed: the
 * predefined `guest` user and groups are not seeded, LDAP and group vocabulary gaps, and the FortiToken existence check.
 *
 * The firewall objects corpus (`fortios-fwobj2-corpus.txt`, 246 lines) targets the firewall tables this simulator does not have:
 * multicast-policy, interface-policy, proxy-address (since built: the explicit web proxy decides on the real request), wildcard-fqdn custom, internet-service-custom, ip-translation, ippool6, vip6,
 * sniffer (built since: an enabled sniffer inspects the IPv4 frames of its interface with the named profiles and logs the security events; ipmacbinding setting and table have since been built, with an engine that checks real frames; ssl setting and auth-portal are declared with the real vocabulary, stored and not yet read by an engine) (policy6 and addrgrp6 are refused by both, IPv6 being off). Measured on its
 * first replay: 190 of 245 answers differed (102 after ipmacbinding, ssl setting, auth-portal, proxy-address, internet-service-custom and sniffer), all of them for one reason, the table is absent; the ratchet pins that state so that adding a
 * table moves its answers out of the list.
 *
 * The uncovered-families corpus (`fortios-uncovered-corpus.txt`, 271 lines) targets the 24 schema paths no other corpus reached (system vdom-property,
 * replacemsg admin, dns-server, dns-database, geoip-override, dhcp6 server, session-ttl, wildcard-fqdn group, profile-protocol-options, ips custom and
 * global, dlp sensor, user fortitoken and saml, vpn ssl web portal and settings, vpn certificate ca, local, ocsp-server and setting, ipsec phase1 and
 * concentrator, router static6, vdom). Measured on its first replay: 227 of 271 answers differed; fixed: `config vdom` and `system vdom-property` do not
 * exist outside multi-vdom mode (and are no longer exported then), a context label over 20 characters is cut, `config <keyed branch>` without its key
 * answers `incomplete command`, a datasource-keyed table refuses an unknown key (`dns-server`), an `end` that fails a commit discards the entry, returns to
 * the root with the check's own code, and the mandatory attributes of dns-database, dhcp6 server, ca, local, ocsp-server, phase1, static6 and ips custom. 50 stay
 * listed (the `get` layouts, the predefined VPN portals and the FortiToken serial check, the SAML vocabulary).
 *
 * The absent-branches corpus (`fortios-absent1-corpus.txt`, 473 lines) targets 46 paths of 17 top-level branches the simulator does not have at all
 * (alertemail, authentication, ftp-proxy, icap, ssh-filter, sctp-filter, voip, videofilter, emailfilter, dpdk, automation, casb, ztna, wanopt, waf, report,
 * endpoint-control). Measured on its first replay: 467 of 473 answers differed, all for the one reason, the branch is absent; the ratchet pins that
 * state so that building a table moves its answers out of the list.
 *
 * The routers corpus (`fortios-routers-corpus.txt`, 201 lines) targets `config router`: static, prefix-list, access-list, route-map, rip, ospf,
 * bgp, policy, bfd, multicast, key-chain, community-list, aspath-list. Measured on its first replay: 86 of 201 answers differed from the real
 * image; the cause of most was an address-keyed `edit` (ospf area, bgp neighbor) accepting a key that is not an address, which left the session
 * inside a table and shifted every later answer, plus missing rip/ospf/bgp attributes and a bgp `end` the real image accepts. 16 remain. They are listed with real and simulated first line in
 * `fixtures/fortios-7.6.2-routers-known-divergences.json` and ratcheted like the other sets.
 * The utm corpus (`fortios-utm-corpus.txt`, 125 lines of the 216 typed; the real session ended early) targets webfilter profile and urlfilter, antivirus,
 * ips sensor, application list, dnsfilter, ssl-ssh-profile, and (first lines) the prefix-list rule range. 27 answers differed at the first replay, 15 remain
 * (webfilter/antivirus/dnsfilter/application attribute vocabulary was absent, `ips sensor` entry `severity` unchecked, the real box refuses a second
 * ssl-ssh-profile with -4). The prefix-list lines settled `len < ge <= le`: the real image refuses `ge 8` and `ge 8 le 16` on a /8 and `le 7`.
 * The schedules, shapers and objects corpus (`fortios-utm2-corpus.txt`, 95 lines) targets the ssl-ssh-profile branch, firewall schedule onetime/recurring,
 * traffic-shaper, per-ip-shaper, ippool, vip, service group, addrgrp and address6: 28 answers differ at the first replay (a second ssl-ssh-profile
 * refused with -4, uuid not shown for several tables, schedule time and expiration-days checks, ip6 and commit-time checks such as `startip is not set`,
 * `Attribute 'extintf' MUST be set.`, `Service groups cannot be empty.`).
 * Four corpora generated from the schema are replayed too (`fortios-tables1`, `fortios-tables4`: for every table, the value errors of its first
 * attributes; `fortios-resync0`, `fortios-resync1`: the same for the tables the real box lets you edit, resynchronised with two `end` before
 * every `config` so that a refused `edit` cannot shift the following answers). Their ratchets list what is still different.
 *
 * Witness: the first 20 answers (all error taxonomy) are asserted equal outright, so an empty replay cannot pass.
 *
 * The book corpus (`fortios-book-corpus.txt`, 1575 lines) is every configuration line the FortiGate book makes its reader type, in the order of the
 * chapters, on the VLAN interfaces bk1-bk6 and bkw1-bkw2 because the image has a single port. The real box accepts it. Measured on its first replay: 72 of
 * 1572 answers differed; fixed: `show` leaves out a value typed at its default, the attribute order of a policy, of an address group and of a schedule,
 * the notices printed on `next` (a route to everything, a profile without SSL inspection), the policy name already used, the interface held by a zone or
 * by the SD-WAN, the 34 category filters of a new web filter profile, the factory schedules, SD-WAN zone and health checks, the redistribution blocks of
 * OSPF. No divergence is left: 33 answers that show the evaluation licence of the image (3 policies, 1 profile, DES only) or its state are excluded.
 * The web and DNS filtering corpus (`fortios-webcat-corpus.txt`, 165 lines) types the category filters, the URL and domain filter lists and the FortiGuard
 * ports: 15 answers differed at the first replay, all closed (`get` and `show` inside a nested table, the empty entry and the unnamed list, `warning-duration-type`).
 * The NAT64 corpus (`fortios-nat64-corpus.txt`, 210 lines) types `system dns64`, the nat64 pools, the nat64 virtual IPs and the nat64 policies of
 * FortiOS 7.6: the 13 answers that differed on the first replay are closed but one (`iprope6 list`), two show the state of the box.
 * The NAT46 corpus (`fortios-nat46-corpus.txt`, 376 lines) types the nat46 pools, virtual IPs, policies and central rules: 330 answers matched on the
 * first replay, one is left (`set type load-balance`). The policy `get` corpus (`fortios-policyget-corpus.txt`) reads a policy in 13 states: which
 * fields `get` lists, in which order, and the refusals of central NAT facing a virtual IP. Lines marked `typed on the simulator only` create the
 * objects the reference box already held.
 *
 * Triage of 2026-12-23: 268 answers were still listed as known divergences over the 33 corpora. 143 were closed in the simulator, 109 describe the
 * state of the reference box and not the syntax (evaluation licence, single port, counters, clock, entries left by an earlier session, the next line
 * of the corpus eaten by a confirmation question) and are excluded: `output: null`, the reason in `excluded`, the real answer kept in `captured`.
 * 12 stay listed with the reason that blocks them, repeated in TODO.md (`config system nat64` left the simulator too). A secret is compared as `ENC <secret>` and a password date as `<time>`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';
import '../../new_firewall/fortigateBatteryHarness';

interface CapturedAnswer { index: number; command: string; prompt: string; output: string | null }
type KnownDivergences = Record<string, { command: string; reason: string }>;
interface FixtureSet { name: string; corpus: string[]; capture: CapturedAnswer[]; known: KnownDivergences; accepted?: boolean }

const FIXTURES = join(__dirname, 'fixtures');
const readLines = (file: string): string[] => readFileSync(join(FIXTURES, file), 'utf8').split('\n').filter((line) => line !== '');
const readJson = <T>(file: string): T => JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')) as T;

const SETS: FixtureSet[] = [
  {
    name: 'first corpus',
    corpus: readLines('fortios-syntax-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-syntax-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-syntax-known-divergences.json'),
  },
  {
    name: 'second corpus',
    corpus: readLines('fortios-syntax2-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-syntax2-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-syntax2-known-divergences.json'),
  },
  {
    name: 'families corpus',
    corpus: readLines('fortios-families-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-families-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-families-known-divergences.json'),
  },  {
    name: 'tables corpus 1',
    corpus: readLines('fortios-tables1-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-tables1-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-tables1-known-divergences.json'),
  },
  {
    name: 'tables corpus 4',
    corpus: readLines('fortios-tables4-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-tables4-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-tables4-known-divergences.json'),
  },  {
    name: 'resynchronised tables corpus 0',
    corpus: readLines('fortios-resync0-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-resync0-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-resync0-known-divergences.json'),
  },
  {
    name: 'resynchronised tables corpus 1',
    corpus: readLines('fortios-resync1-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-resync1-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-resync1-known-divergences.json'),
  },
  {
    name: 'routers corpus',
    corpus: readLines('fortios-routers-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-routers-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-routers-known-divergences.json'),
  },
  {
    name: 'utm corpus',
    corpus: readLines('fortios-utm-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-utm-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-utm-known-divergences.json'),
  },
  {
    name: 'schedules, shapers and objects corpus',
    corpus: readLines('fortios-utm2-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-utm2-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-utm2-known-divergences.json'),
  },
  {
    name: 'system objects corpus',
    corpus: readLines('fortios-sysobj-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-sysobj-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-sysobj-known-divergences.json'),
  },
  {
    name: 'system settings corpus',
    corpus: readLines('fortios-sysglobal-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-sysglobal-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-sysglobal-known-divergences.json'),
  },
  {
    name: 'users corpus',
    corpus: readLines('fortios-users-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-users-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-users-known-divergences.json'),
  },
  {
    name: 'firewall objects corpus',
    corpus: readLines('fortios-fwobj2-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-fwobj2-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-fwobj2-known-divergences.json'),
  },
  {
    name: 'uncovered families corpus',
    corpus: readLines('fortios-uncovered-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-uncovered-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-uncovered-known-divergences.json'),
  },
  {
    name: 'absent branches corpus',
    corpus: readLines('fortios-absent1-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-absent1-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-absent1-known-divergences.json'),
  },
  {
    name: 'absent branches corpus 2',
    corpus: readLines('fortios-absent2-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-absent2-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-absent2-known-divergences.json'),
  },
  {
    name: 'switch-controller acl, auto-config, initial-config, ptp, qos, security-policy corpus',
    corpus: readLines('fortios-swctl-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-swctl-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-swctl-known-divergences.json'),
  },
  {
    name: 'diagnose and get branch vocabulary corpus',
    corpus: readLines('fortios-diagverbs-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-diagverbs-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-diagverbs-known-divergences.json'),
  },
  {
    name: 'execute branch vocabulary corpus',
    corpus: readLines('fortios-execverbs-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-execverbs-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-execverbs-known-divergences.json'),
  },
  {
    name: 'get on every table of system, router, firewall, log, user, vpn and the UTM branches',
    corpus: readLines('fortios-getbranch-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-getbranch-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-getbranch-known-divergences.json'),
  },
  {
    name: 'nat6 corpus',
    corpus: readLines('fortios-nat6-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-nat6-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-nat6-known-divergences.json'),
  },
  {
    name: 'interfaces, zones, dhcp and sdn corpus',
    corpus: readLines('fortios-ifaces-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-ifaces-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-ifaces-known-divergences.json'),
  },
  {
    name: 'sflow, tunnels, probes and misc system corpus',
    corpus: readLines('fortios-mgmt-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-mgmt-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-mgmt-known-divergences.json'),
  },
  {
    name: 'application control, ips, replacement messages, policy routes and user directory corpus',
    corpus: readLines('fortios-app-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-app-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-app-known-divergences.json'),
  },
  {
    name: 'log, system tunnels, probes, link monitor and routing corpus',
    corpus: readLines('fortios-misc-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-misc-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-misc-known-divergences.json'),
  },
  {
    name: 'autoupdate, password policy, session ttl, ntp and session helper corpus',
    corpus: readLines('fortios-sysmisc-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-sysmisc-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-sysmisc-known-divergences.json'),
  },
  {
    name: 'SSL VPN settings and web portal corpus',
    corpus: readLines('fortios-vpnssl-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-vpnssl-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-vpnssl-known-divergences.json'),
  },
  {
    name: 'ddns, sit-tunnel, security fabric, lldp, auto-install and ips corpus',
    corpus: readLines('fortios-sysmisc2-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-sysmisc2-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-sysmisc2-known-divergences.json'),
  },
  {
    name: 'dlp, file-filter, emailfilter, icap, videofilter, voip, authentication and fctems corpus',
    corpus: readLines('fortios-utm3-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-utm3-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-utm3-known-divergences.json'),
  },
  {
    name: 'l2tp, pptp, ocvpn, certificate settings, ftp proxy, wanopt, waf and report corpus',
    corpus: readLines('fortios-vpn2-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-vpn2-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-vpn2-known-divergences.json'),
  },
  {
    name: 'web and dns filtering corpus',
    corpus: readLines('fortios-webcat-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-webcat-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-webcat-known-divergences.json'),
  },
  {
    name: 'policy get corpus',
    corpus: readLines('fortios-policyget-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-policyget-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-policyget-known-divergences.json'),
  },
  {
    name: 'nat46 corpus',
    corpus: readLines('fortios-nat46-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-nat46-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-nat46-known-divergences.json'),
  },
  {
    name: 'nat64 corpus',
    corpus: readLines('fortios-nat64-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-nat64-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-nat64-known-divergences.json'),
  },
  {
    name: 'fortigate book corpus',
    accepted: true,
    corpus: readLines('fortios-book-corpus.txt'),
    capture: readJson<{ entries: CapturedAnswer[] }>('fortios-7.6.2-book-capture.json').entries,
    known: readJson<KnownDivergences>('fortios-7.6.2-book-known-divergences.json'),
  },
];

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const SECRET = /\bENC [A-Za-z0-9+/=-]+/g;
const PASSWORD_TIME = /set passwd-time \d{4}-\d\d-\d\d \d\d:\d\d:\d\d/g;
const normalise = (text: string): string => text.trim().split('\n').map((line) => line.trimEnd()).join('\n').replace(UUID, '<uuid>')
  .replace(SECRET, 'ENC <secret>').replace(PASSWORD_TIME, 'set passwd-time <time>');

beforeEach(() => { setHintsEnabled(false); });

async function replay(corpus: string[]): Promise<Map<number, { prompt: string; output: string }>> {
  const fortigate = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  for (const line of ['config system global', 'set hostname vr-fortinet', 'end']) await fortigate.executeCommand(line);
  const answers = new Map<number, { prompt: string; output: string }>();
  for (const [index, command] of corpus.entries()) {
    const prompt = fortigate.getPrompt().trim();
    answers.set(index, { prompt, output: normalise(await fortigate.executeCommand(command)) });
  }
  return answers;
}

describe.each(SETS)('the simulator answers like a real FortiOS 7.6.2 to malformed and misplaced commands ($name)', ({ corpus, capture, known, accepted }) => {
  const matches = (answer: CapturedAnswer, mine: { prompt: string; output: string }): boolean =>
    mine.output === normalise(answer.output ?? '') && mine.prompt === answer.prompt;

  it('the corpus and the capture line up', () => {
    expect(corpus.length).toBeGreaterThan(90);
    expect(capture.length).toBeGreaterThan(90);
    expect(capture.every((answer) => corpus[answer.index] === answer.command)).toBe(true);
  });

  it('every answer outside the known divergences equals the capture, prompt included', async () => {
    const answers = await replay(corpus);
    const wrong = capture
      .filter((answer) => answer.output !== null && known[String(answer.index)] === undefined)
      .filter((answer) => !matches(answer, answers.get(answer.index)!))
      .map((answer) => `${answer.index}: ${answer.command}`);
    expect(wrong).toEqual([]);
  }, 120_000);

  it('a known divergence that now matches must leave the list', async () => {
    const answers = await replay(corpus);
    const stale = capture
      .filter((answer) => answer.output !== null && known[String(answer.index)] !== undefined)
      .filter((answer) => matches(answer, answers.get(answer.index)!))
      .map((answer) => `${answer.index}: ${answer.command}`);
    expect(stale).toEqual([]);
  }, 120_000);

  it('witness: the first twenty answers with a captured output are asserted equal outright', async () => {
    const answers = await replay(corpus);
    const firstTwenty = capture.filter((answer) => answer.output !== null && answer.index < 60).slice(0, 20);
    expect(firstTwenty.length).toBe(20);
    for (const answer of firstTwenty) {
      if (known[String(answer.index)] !== undefined) continue;
      expect(answers.get(answer.index)!.output, answer.command).toBe(normalise(answer.output ?? ''));
    }
    const refusals = (answers: readonly CapturedAnswer[]): number => answers.filter((answer) => /Command fail|Unknown action/.test(answer.output ?? '')).length;
    expect(accepted === true ? refusals(firstTwenty) === 0 : refusals(capture) > 2).toBe(true);
  }, 120_000);
});
