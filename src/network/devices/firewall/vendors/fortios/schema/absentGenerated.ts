import { isValidIPv4 } from '../../../../../core/ip';
import { choice, count, enable, refList, reference, text, word, type FortiAttributeSpec, type FortiTableSpec } from './types';

function multiChoice(
  name: string, help: string, values: readonly (readonly [string, string])[], defaults: readonly string[] = [],
): FortiAttributeSpec {
  return {
    name, help, quoted: false, multiValue: true,
    parts: [{ name, type: 'ENUM', description: help, values: values.map(([keyword, description]) => ({ keyword, description })) }],
    defaultValue: [...defaults],
  };
}

export const VIDEOFILTER_KEYWORD: FortiTableSpec = {
  path: ["videofilter", "keyword"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.01,
  help: "videofilter keyword",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("name", "Name."), quoted: true },
    { ...text("comment", "Comment."), quoted: true },
    choice("match", "Keyword matching logic.", [{ keyword: "or", description: "Match any keyword." },{ keyword: "and", description: "Match all keywords." }], "or"),
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set."; if ((object.effective("match")[0] ?? '') === '') return "Attribute 'match' MUST be set.";
    return undefined;
  },
};

export const VIDEOFILTER_PROFILE: FortiTableSpec = {
  path: ["videofilter", "profile"],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.02,
  help: "videofilter profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
    { ...reference("replacemsg-group", "Replacement message group.", ["system replacemsg-group"]), datasourceReference: true },
  ],
  onCommit(object) {
    return object.childEntries('filters').length === 0 ? 'ERROR: Must define at least one filter.\nobject set operator error, -56 discard the setting' : undefined;
  },
  children: [{
    path: ["filters"],
    getAfter: 'comment',
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 472.001,
    help: "filters",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("comment", "Comment."), quoted: true },
      choice("type", "Filter type.", [{ keyword: "category", description: "Filter videos by FortiGuard category." },{ keyword: "channel", description: "Filter videos by channel ID." },{ keyword: "title", description: "Filter videos by title." },{ keyword: "description", description: "Filter videos by description." }], "category"),
      { ...text("category", "FortiGuard category ID."), quoted: true },
      choice("action", "Video filter action.", [{ keyword: "allow", description: "Allow videos to be accessed." },{ keyword: "monitor", description: "Monitor videos." },{ keyword: "block", description: "Block videos." }], "monitor"),
      enable("log", "Enable/disable logging.", true),
    ],
    onCommit(object) {
      if ((object.effective("type")[0] ?? '') === '') return "Attribute 'type' MUST be set."; if ((object.effective("category")[0] ?? '') === '') return "Attribute 'category' MUST be set.";
      return undefined;
    },
  }],
};

export const VIDEOFILTER_YOUTUBE_KEY: FortiTableSpec = {
  path: ["videofilter", "youtube-key"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.03,
  help: "videofilter youtube-key",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("key", "Key."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("key")[0] ?? '') === '') return "Attribute 'key' MUST be set.";
    return undefined;
  },
};

export const EMAILFILTER_BLOCK_ALLOW_LIST: FortiTableSpec = {
  path: ["emailfilter", "block-allow-list"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.04,
  help: "emailfilter block-allow-list",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("name", "Name of table."), quoted: true },
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const EMAILFILTER_BWORD: FortiTableSpec = {
  path: ["emailfilter", "bword"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.05,
  help: "emailfilter bword",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("name", "Name of table."), quoted: true },
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const EMAILFILTER_DNSBL: FortiTableSpec = {
  path: ["emailfilter", "dnsbl"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.06,
  help: "emailfilter dnsbl",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("name", "Name of table."), quoted: true },
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const EMAILFILTER_FORTISHIELD: FortiTableSpec = {
  path: ["emailfilter", "fortishield"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.07,
  help: "emailfilter fortishield",
  attributes: [
    { ...text("spam-submit-srv", "Hostname of the spam submission server."), quoted: true, defaultValue: ["www.nospammer.net"] },
    enable("spam-submit-force", "Enable/disable force insertion of a new mime entity for the submission text.", true),
    enable("spam-submit-txt2htm", "Enable/disable conversion of text email to HTML email.", true),
  ],
};

export const EMAILFILTER_IPTRUST: FortiTableSpec = {
  path: ["emailfilter", "iptrust"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.08,
  help: "emailfilter iptrust",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("name", "Name of table."), quoted: true },
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const EMAILFILTER_MHEADER: FortiTableSpec = {
  path: ["emailfilter", "mheader"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.09,
  help: "emailfilter mheader",
  attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("name", "Name of table."), quoted: true },
    { ...text("comment", "Optional comments."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective("name")[0] ?? '') === '') return "Attribute 'name' MUST be set.";
    return undefined;
  },
};

export const EMAILFILTER_OPTIONS: FortiTableSpec = {
  path: ["emailfilter", "options"],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.10,
  help: "emailfilter options",
  attributes: [
    count("dns-timeout", "DNS query time out (1 - 30 sec).", 1, 30, 7),
  ],
  onCommit(object) {
    if ((object.effective("dns-timeout")[0] ?? '') === '') return "Attribute 'dns-timeout' MUST be set.";
    return undefined;
  },
};

export const DPDK_CPUS: FortiTableSpec = {
  path: ["dpdk", "cpus"],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 470.11,
  help: "dpdk cpus",
  attributes: [
    { ...text("rx-cpus", "CPUs enabled to run DPDK RX engines."), quoted: true, defaultValue: ["all"], showDefault: true },
    { ...text("vnp-cpus", "CPUs enabled to run DPDK VNP engines."), quoted: true, defaultValue: ["all"], showDefault: true },
    { ...text("vnpsp-cpus", "CPUs enabled to run DPDK VNP slow path."), quoted: true, defaultValue: ["all"], showDefault: true },
    { ...text("ips-cpus", "CPUs enabled to run DPDK IPS engines."), quoted: true, defaultValue: ["all"], showDefault: true },
    { ...text("tx-cpus", "CPUs enabled to run DPDK TX engines."), quoted: true, defaultValue: ["all"], showDefault: true },
    { ...text("isolated-cpus", "CPUs isolated to run only the DPDK engines with the exception of processes that have affinity explicitly set by either a user configuration or by their implementation."), quoted: true, defaultValue: ["none"] },
  ],
};

export const CASB_ATTRIBUTE_MATCH: FortiTableSpec = {
  path: ["casb", "attribute-match"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.12,
  help: "casb attribute-match",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...reference("application", "CASB tenant application name.", ["casb saas-application"]), datasourceReference: true },
    choice("match-strategy", "CASB tenant match strategy.", [{ keyword: "and", description: "Match tenant using a logical AND operator." },{ keyword: "or", description: "Match tenant using a logical OR operator." }], "or"),
  ],
  onCommit(object) {
    if ((object.effective("application")[0] ?? '') === '') return "Attribute 'application' MUST be set.";
    return undefined;
  },
  children: [{
    path: ["attribute"],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 472.002,
    help: "attribute",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    choice("match-pattern", "CASB attribute match pattern.", [{ keyword: "simple", description: "Exact string match pattern." },{ keyword: "substr", description: "Sub-string pattern." },{ keyword: "regexp", description: "Regular expression pattern." }], "simple"),
      { ...text("match-value", "CASB attribute match value."), quoted: true },
      enable("case-sensitive", "CASB attribute match case sensitive."),
      enable("negate", "Enable/disable what the matching strategy must not be."),
    ],
  }],
};

export const CASB_PROFILE: FortiTableSpec = {
  path: ["casb", "profile"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.13,
  help: "casb profile",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment."), quoted: true },
  ],
  children: [{
    path: ["saas-application"],
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 473.005,
    help: "saas-application",
    attributes: [
      { ...reference('name', 'SaaS application name.', ['casb saas-application']), datasourceReference: true, readOnly: true },
      enable("status", "Enable/disable setting.", true),
      enable("log", "Enable/disable log settings.", true),
    ],
  }],
};

export const CASB_SAAS_APPLICATION: FortiTableSpec = {
  path: ["casb", "saas-application"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  noAutoUuid: true,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.14,
  help: "casb saas-application",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true },
    enable("status", "Enable/disable setting.", true),
    choice("type", "SaaS application type.", [{ keyword: "built-in", description: "Built-in SaaS application." },{ keyword: "customized", description: "User customized SaaS appliciation." }], "customized"),
    { ...text("description", "SaaS application description."), quoted: true },
    { ...text("domains", "SaaS application domain list."), quoted: true, multiValue: true, defaultValue: [] },
  ],
  onCommit(object) {
    return object.effective('domains').length === 0 ? 'The saas-application must have at least one domain!\nobject set operator error, -651 discard the setting\n@end -651' : undefined;
  },
  children: [{
    path: ["output-attributes"],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 472.003,
    help: "output-attributes",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    choice("attr-type", "CASB attribute type.", [{ keyword: "tenant", description: "Tenant attribute type." }], "tenant"),
      { ...text("description", "CASB attribute description."), quoted: true },
      choice("type", "CASB attribute format type.", [{ keyword: "string", description: "String type." },{ keyword: "string-list", description: "String list type." },{ keyword: "integer", description: "Integer type." },{ keyword: "integer-list", description: "Integer list type." },{ keyword: "boolean", description: "Boolean type." }], "string"),
      enable("required", "CASB attribute required.", true),
    ],
  }, {
    path: ["input-attributes"],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 472.004,
    help: "input-attributes",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    choice("attr-type", "CASB attribute type.", [{ keyword: "tenant", description: "Tenant attribute type." }], "tenant"),
      { ...text("description", "CASB attribute description."), quoted: true },
      choice("type", "CASB attribute format type.", [{ keyword: "string", description: "String type." },{ keyword: "string-list", description: "String list type." },{ keyword: "integer", description: "Integer type." },{ keyword: "integer-list", description: "Integer list type." },{ keyword: "boolean", description: "Boolean type." }], "string"),
      enable("required", "CASB attribute required."),
      choice("default", "CASB attribute default value.", [{ keyword: "string", description: "String type." },{ keyword: "string-list", description: "String list type." }], "string"),
      enable("fallback-input", "CASB attribute legacy input."),
    ],
  }],
};

export const CASB_USER_ACTIVITY: FortiTableSpec = {
  path: ["casb", "user-activity"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  noAutoUuid: true,
  scope: 'vdom',
  accessGroup: 'utmgrp',
  renderOrder: 470.15,
  help: "casb user-activity",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("uuid", "Universally Unique Identifier (UUID; automatically assigned but can be manually reset)."), quoted: true },
    enable("status", "CASB user activity status.", true),
    { ...text("description", "CASB user activity description."), quoted: true },
    choice("type", "CASB user activity type.", [{ keyword: "built-in", description: "Built-in CASB user-activity." },{ keyword: "customized", description: "User customized CASB user-activity." }], "customized"),
    { ...reference("application", "CASB SaaS application name.", ["casb saas-application"]), datasourceReference: true },
    choice("category", "CASB user activity category.", [{ keyword: "activity-control", description: "Activity control." },{ keyword: "tenant-control", description: "Tenant control." },{ keyword: "domain-control", description: "Domain control." },{ keyword: "safe-search-control", description: "Safe search control." },{ keyword: "other", description: "User customized category." }], "activity-control"),
    choice("match-strategy", "CASB user activity match strategy.", [{ keyword: "and", description: "Match user activity using a logical AND operator." },{ keyword: "or", description: "Match user activity using a logical OR operator." }], "or"),
  ],
  onCommit(object) {
    if ((object.effective("application")[0] ?? '') === '') return "Attribute 'application' MUST be set.";
    return undefined;
  },
  children: [{
    path: ["match"],
    getAfter: 'match-strategy',
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'utmgrp',
    renderOrder: 473.001,
    help: "match",
    attributes: [
      { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
      choice("strategy", "CASB user activity rules strategy.", [{ keyword: "and", description: "Match user activity using a logical AND operator." },{ keyword: "or", description: "Match user activity using a logical OR operator." }], "and"),
    ],
    children: [{
      path: ["tenant-extraction"],
      kind: 'object',
      scope: 'vdom',
      accessGroup: 'utmgrp',
      renderOrder: 473.002,
      help: "tenant-extraction",
      attributes: [
        enable("status", "Enable/disable CASB tenant extraction."),
        choice("type", "CASB user activity tenant extraction type.", [{ keyword: "json-query", description: "HTTP JSON body extraction." }], "json-query"),
        { ...text("jq", "CASB user activity tenant extraction jq script."), quoted: true },
      ],
    }],
  }],
};

export const ZTNA_REVERSE_CONNECTOR: FortiTableSpec = {
  path: ["ztna", "reverse-connector"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 470.16,
  help: "ztna reverse-connector",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    enable("status", "Reverse-Connector status.", true),
    { ...text("address", "Connector service edge adress(IP or FQDN)."), quoted: true },
    count("port", "Port number that traffic uses to connect to connector service edge(0 - 65535;).", 0, 65535, 0),
    count("health-check-interval", "Health check interval in seconds (0 - 600, default = 60, 0 = disable).", 0, 600, 60),
    choice("ssl-max-version", "Highest TLS version acceptable from a server.", [{ keyword: "tls-1.1", description: "TLS 1.1." },{ keyword: "tls-1.2", description: "TLS 1.2." },{ keyword: "tls-1.3", description: "TLS 1.3." }], "tls-1.3"),
    { ...reference("certificate", "The name of the certificate to use for SSL handshake.", ["vpn certificate local"]), datasourceReference: true },
    { ...reference("trusted-server-ca", "Trusted Server CA certificate used by SSL connection.", ["vpn certificate ca"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective('address')[0] ?? '') === '') return "Attribute 'address' MUST be set.";
    if ((object.effective("address")[0] ?? '') === '') return "Attribute 'address' MUST be set.";
    return undefined;
  },
};

export const ZTNA_TRAFFIC_FORWARD_PROXY: FortiTableSpec = {
  path: ["ztna", "traffic-forward-proxy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 470.17,
  help: "ztna traffic-forward-proxy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("vip", "Virtual IP name."), quoted: true },
    { ...text("host", "Virtual or real host name."), quoted: true },
    { ...text("decrypted-traffic-mirror", "Decrypted traffic mirror."), quoted: true },
    enable("log-blocked-traffic", "Enable/disable logging of blocked traffic.", true),
    enable("auth-portal", "Enable/disable authentication portal."),
    { ...text("vip6", "Virtual IPv6 name."), quoted: true },
  ],
  onCommit(object) {
    if ((object.effective('vip')[0] ?? '') === '' && (object.effective('vip6')[0] ?? '') === '') return 'At least one of vip or vip6 must be set.\nobject set operator error, -39 discard the setting\n@end -39';
    return undefined;
  },
};

export const ZTNA_WEB_PORTAL: FortiTableSpec = {
  path: ["ztna", "web-portal"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 470.18,
  help: "ztna web-portal",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("vip", "Virtual IP name."), quoted: true },
    { ...text("host", "Virtual or real host name."), quoted: true },
    { ...text("decrypted-traffic-mirror", "Decrypted traffic mirror."), quoted: true },
    enable("log-blocked-traffic", "Enable/disable logging of blocked traffic.", true),
    enable("auth-portal", "Enable/disable authentication portal."),
    { ...text("vip6", "Virtual IPv6 name."), quoted: true },
    { ...text("auth-rule", "Authentication Rule."), quoted: true },
    enable("display-bookmark", "Enable to display the web portal bookmark widget.", true),
    enable("focus-bookmark", "Enable to prioritize the placement of the bookmark section over the quick-connection section in the ztna web-portal."),
    enable("display-status", "Enable to display the web portal status widget.", true),
    enable("policy-auth-sso", "Enable policy sso authentication.", true),
    { ...text("heading", "Web portal heading message."), quoted: true, defaultValue: ["ZTNA Portal"] },
    choice("theme", "Web portal color scheme.", [{ keyword: "jade", description: "Jade theme." },{ keyword: "neutrino", description: "Neutrino theme." },{ keyword: "mariner", description: "Mariner theme." },{ keyword: "graphite", description: "Graphite theme." },{ keyword: "melongene", description: "Melongene theme." },{ keyword: "jet-stream", description: "Jet Stream theme." },{ keyword: "security-fabric", description: "Security Fabric theme." },{ keyword: "dark-matter", description: "Dark Matter theme." },{ keyword: "onyx", description: "Onyx theme." },{ keyword: "eclipse", description: "Eclipse theme." }], "security-fabric"),
    enable("clipboard", "Enable to support RDP/VPC clipboard functionality.", true),
    count("default-window-width", "Screen width (range from 0 - 65535, default = 1024).", 0, 65535, 1024),
    count("default-window-height", "Screen height (range from 0 - 65535, default = 768).", 0, 65535, 768),
    count("cookie-age", "Time in minutes that client web browsers should keep a cookie. Default is 60 minutes. 0 = no time limit.", 0, 525600, 60),
    enable("forticlient-download", "Enable/disable download option for FortiClient.", true),
    choice("forticlient-download-method", "FortiClient download method.", [{ keyword: "direct", description: "Download via direct link." },{ keyword: "ssl-vpn", description: "Download via SSL-VPN." }], "direct"),
    enable("customize-forticlient-download-url", "Enable support of customized download URL for FortiClient."),
  ],
  onCommit(object) {
    if ((object.effective('vip')[0] ?? '') === '' && (object.effective('vip6')[0] ?? '') === '') return 'At least one of vip or vip6 must be set.\nobject set operator error, -39 discard the setting\n@end -39';
    return undefined;
  },
};

export const ZTNA_WEB_PROXY: FortiTableSpec = {
  path: ["ztna", "web-proxy"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 470.19,
  help: "ztna web-proxy",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("vip", "Virtual IP name."), quoted: true },
    { ...text("host", "Virtual or real host name."), quoted: true },
    { ...text("decrypted-traffic-mirror", "Decrypted traffic mirror."), quoted: true },
    enable("log-blocked-traffic", "Enable/disable logging of blocked traffic.", true),
    enable("auth-portal", "Enable/disable authentication portal."),
    { ...text("vip6", "Virtual IPv6 name."), quoted: true },
    enable("svr-pool-multiplex", "Enable/disable server pool multiplexing. Share connected server in HTTP and HTTPS api-gateways.", true),
    count("svr-pool-ttl", "Time-to-live in the server pool for idle connections to servers.", 0, 2147483647, 15),
    count("svr-pool-server-max-request", "Maximum number of requests that servers in the server pool handle before disconnecting (default = unlimited).", 0, 2147483647, 0),
    count("svr-pool-server-max-concurrent-request", "Maximum number of concurrent requests that servers in the server pool could handle (default = unlimited).", 0, 2147483647, 0),
  ],
  onCommit(object) {
    if ((object.effective('vip')[0] ?? '') === '' && (object.effective('vip6')[0] ?? '') === '') return 'At least one of vip or vip6 must be set.\nobject set operator error, -39 discard the setting\n@end -39';
    return undefined;
  },
  children: [{
    path: ["api-gateway"],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'fwgrp',
    renderOrder: 472.005,
    help: "api-gateway",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("url-map", "URL pattern to match."), quoted: true, defaultValue: ["/"] },
      choice("service", "Service.", [{ keyword: "http", description: "HTTP." },{ keyword: "https", description: "HTTPS." }], "https"),
      choice("ldb-method", "Method used to distribute sessions to real servers.", [{ keyword: "static", description: "Distribute to servers based on source IP." },{ keyword: "round-robin", description: "Distribute to servers based on round-robin order." },{ keyword: "weighted", description: "Distribute to servers based on weight." },{ keyword: "first-alive", description: "Distribute to the first server that is alive." },{ keyword: "http-host", description: "Distribute to servers based on the host field in HTTP header." }], "static"),
      choice("url-map-type", "Type of url-map.", [{ keyword: "sub-string", description: "Match the pattern if a string contains the sub-string." },{ keyword: "wildcard", description: "Match the pattern with wildcards." },{ keyword: "regex", description: "Match the pattern with a regular expression." }], "sub-string"),
      enable("h2-support", "HTTP2 support, default=Enable.", true),
      enable("h3-support", "HTTP3/QUIC support, default=Disable."),
      choice("persistence", "Configure how to make sure that clients connect to the same server every time they make a request that is part of the same session.", [{ keyword: "none", description: "None." },{ keyword: "http-cookie", description: "HTTP cookie." }], "none"),
      choice("ssl-dh-bits", "Number of bits to use in the Diffie-Hellman exchange for RSA encryption of SSL sessions.", [{ keyword: "768", description: "768-bit Diffie-Hellman prime." },{ keyword: "1024", description: "1024-bit Diffie-Hellman prime." },{ keyword: "1536", description: "1536-bit Diffie-Hellman prime." },{ keyword: "2048", description: "2048-bit Diffie-Hellman prime." },{ keyword: "3072", description: "3072-bit Diffie-Hellman prime." },{ keyword: "4096", description: "4096-bit Diffie-Hellman prime." }], "2048"),
      choice("ssl-algorithm", "Permitted encryption algorithms for the server side of SSL full mode sessions according to encryption strength.", [{ keyword: "high", description: "High encryption. Allow only AES and ChaCha." },{ keyword: "medium", description: "Medium encryption. Allow AES, ChaCha, 3DES, and RC4." },{ keyword: "low", description: "Low encryption. Allow AES, ChaCha, 3DES, RC4, and DES." }], "high"),
      choice("ssl-min-version", "Lowest SSL/TLS version acceptable from a server.", [{ keyword: "tls-1.0", description: "TLS 1.0." },{ keyword: "tls-1.1", description: "TLS 1.1." },{ keyword: "tls-1.2", description: "TLS 1.2." }], "tls-1.0"),
      choice("ssl-max-version", "Highest SSL/TLS version acceptable from a server.", [{ keyword: "tls-1.0", description: "TLS 1.0." },{ keyword: "tls-1.1", description: "TLS 1.1." },{ keyword: "tls-1.2", description: "TLS 1.2." }], "tls-1.2"),
      enable("ssl-renegotiation", "Enable/disable secure renegotiation to comply with RFC 5746.", true),
    ],
    onCommit(object) {
      if ((object.effective("url-map")[0] ?? '') === '') return "Attribute 'url-map' MUST be set."; if ((object.effective("service")[0] ?? '') === '') return "Attribute 'service' MUST be set."; if ((object.effective("url-map-type")[0] ?? '') === '') return "Attribute 'url-map-type' MUST be set.";
      return undefined;
    },
  }, {
    path: ["api-gateway6"],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'fwgrp',
    renderOrder: 472.006,
    help: "api-gateway6",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { ...text("url-map", "URL pattern to match."), quoted: true, defaultValue: ["/"] },
      choice("service", "Service.", [{ keyword: "http", description: "HTTP." },{ keyword: "https", description: "HTTPS." }], "https"),
      choice("ldb-method", "Method used to distribute sessions to real servers.", [{ keyword: "static", description: "Distribute to servers based on source IP." },{ keyword: "round-robin", description: "Distribute to servers based on round-robin order." },{ keyword: "weighted", description: "Distribute to servers based on weight." },{ keyword: "first-alive", description: "Distribute to the first server that is alive." },{ keyword: "http-host", description: "Distribute to servers based on the host field in HTTP header." }], "static"),
      choice("url-map-type", "Type of url-map.", [{ keyword: "sub-string", description: "Match the pattern if a string contains the sub-string." },{ keyword: "wildcard", description: "Match the pattern with wildcards." },{ keyword: "regex", description: "Match the pattern with a regular expression." }], "sub-string"),
      enable("h2-support", "HTTP2 support, default=Enable.", true),
      enable("h3-support", "HTTP3/QUIC support, default=Disable."),
      choice("persistence", "Configure how to make sure that clients connect to the same server every time they make a request that is part of the same session.", [{ keyword: "none", description: "None." },{ keyword: "http-cookie", description: "HTTP cookie." }], "none"),
      choice("ssl-dh-bits", "Number of bits to use in the Diffie-Hellman exchange for RSA encryption of SSL sessions.", [{ keyword: "768", description: "768-bit Diffie-Hellman prime." },{ keyword: "1024", description: "1024-bit Diffie-Hellman prime." },{ keyword: "1536", description: "1536-bit Diffie-Hellman prime." },{ keyword: "2048", description: "2048-bit Diffie-Hellman prime." },{ keyword: "3072", description: "3072-bit Diffie-Hellman prime." },{ keyword: "4096", description: "4096-bit Diffie-Hellman prime." }], "2048"),
      choice("ssl-algorithm", "Permitted encryption algorithms for the server side of SSL full mode sessions according to encryption strength.", [{ keyword: "high", description: "High encryption. Allow only AES and ChaCha." },{ keyword: "medium", description: "Medium encryption. Allow AES, ChaCha, 3DES, and RC4." },{ keyword: "low", description: "Low encryption. Allow AES, ChaCha, 3DES, RC4, and DES." }], "high"),
      choice("ssl-min-version", "Lowest SSL/TLS version acceptable from a server.", [{ keyword: "tls-1.0", description: "TLS 1.0." },{ keyword: "tls-1.1", description: "TLS 1.1." },{ keyword: "tls-1.2", description: "TLS 1.2." }], "tls-1.0"),
      choice("ssl-max-version", "Highest SSL/TLS version acceptable from a server.", [{ keyword: "tls-1.0", description: "TLS 1.0." },{ keyword: "tls-1.1", description: "TLS 1.1." },{ keyword: "tls-1.2", description: "TLS 1.2." }], "tls-1.2"),
      enable("ssl-renegotiation", "Enable/disable secure renegotiation to comply with RFC 5746.", true),
    ],
    onCommit(object) {
      if ((object.effective("url-map")[0] ?? '') === '') return "Attribute 'url-map' MUST be set."; if ((object.effective("service")[0] ?? '') === '') return "Attribute 'service' MUST be set."; if ((object.effective("url-map-type")[0] ?? '') === '') return "Attribute 'url-map-type' MUST be set.";
      return undefined;
    },
  }],
};

export const WANOPT_AUTH_GROUP: FortiTableSpec = {
  path: ["wanopt", "auth-group"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'wanoptgrp',
  renderOrder: 470.20,
  help: "wanopt auth-group",
  fullShowsEmpty: true,
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    choice("auth-method", "Select certificate or pre-shared key authentication for this authentication group.", [{ keyword: "cert", description: "Certificate authentication." },{ keyword: "psk", description: "Pre-shared secret key authentication." }], "cert"),
    choice("peer-accept", "Determine if this auth group accepts, any peer, a list of defined peers, or just one peer.", [{ keyword: "any", description: "Accept any peer that can authenticate with this auth group." },{ keyword: "defined", description: "Accept only the peers added with the wanopt peer command." },{ keyword: "one", description: "Accept the peer added to this auth group using the peer option." }], "any"),
    { ...reference("cert", "Name of certificate to identify this peer.", ["vpn certificate local"]), datasourceReference: true },
  ],
  onCommit(object) {
    if ((object.effective("cert")[0] ?? '') === '') return "Attribute 'cert' MUST be set.";
    return undefined;
  },
};

export const WANOPT_CACHE_SERVICE: FortiTableSpec = {
  path: ["wanopt", "cache-service"],
  kind: 'object',
  scope: 'global',
  accessGroup: 'wanoptgrp',
  renderOrder: 470.21,
  help: "wanopt cache-service",
  attributes: [
    choice("prefer-scenario", "Set the preferred cache behavior towards the balance between latency and hit-ratio.", [{ keyword: "balance", description: "Balance between speed and cache hit ratio." },{ keyword: "prefer-speed", description: "Prefer response speed at the expense of increased cache bypasses." },{ keyword: "prefer-cache", description: "Prefer improving hit-ratio through increasing latency tolerance." }], "balance"),
    enable("collaboration", "Enable/disable cache-collaboration between cache-service clusters."),
    { ...text("device-id", "Set identifier for this cache device."), quoted: true, defaultValue: ["default_dev_id"] },
    choice("acceptable-connections", "Set strategy when accepting cache collaboration connection.", [{ keyword: "any", description: "We can accept any cache-collaboration connection." },{ keyword: "peers", description: "We can only accept connections that are already in src-peers." }], "any"),
  ],
  children: [{
    path: ["dst-peer"],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'global',
    accessGroup: 'wanoptgrp',
    renderOrder: 472.007,
    help: "dst-peer",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    count("auth-type", "Set authentication type for this peer.", 0, 255, 0),
      count("encode-type", "Set encode type for this peer.", 0, 255, 0),
      count("priority", "Set priority for this peer.", 0, 255, 1),
      { name: "ip", help: "Set cluster IP address of this peer.", quoted: false, parts: [{ name: "ip", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    ],
  }, {
    path: ["src-peer"],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'global',
    accessGroup: 'wanoptgrp',
    renderOrder: 472.008,
    help: "src-peer",
    attributes: [
    { name: 'id', help: 'ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    count("auth-type", "Set authentication type for this peer.", 0, 255, 0),
      count("encode-type", "Set encode type for this peer.", 0, 255, 0),
      count("priority", "Set priority for this peer.", 0, 255, 1),
      { name: "ip", help: "Set cluster IP address of this peer.", quoted: false, parts: [{ name: "ip", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    ],
  }],
};

export const WANOPT_CONTENT_DELIVERY_NETWORK_RULE: FortiTableSpec = {
  path: ["wanopt", "content-delivery-network-rule"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'wanoptgrp',
  renderOrder: 470.22,
  help: "wanopt content-delivery-network-rule",
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    { ...text("comment", "Comment about this CDN-rule."), quoted: true },
    enable("status", "Enable/disable WAN optimization content delivery network rules.", true),
    { ...text("host-domain-name-suffix", "Suffix portion of the fully qualified domain name. For example, fortinet.com in \"www.fortinet.com\"."), quoted: true, multiValue: true, defaultValue: [] },
    choice("category", "Content delivery network rule category.", [{ keyword: "vcache", description: "Vcache content delivery network." },{ keyword: "youtube", description: "Youtube content delivery network." }], "vcache"),
    enable("request-cache-control", "Enable/disable HTTP request cache control."),
    enable("response-cache-control", "Enable/disable HTTP response cache control."),
    enable("response-expires", "Enable/disable HTTP response cache expires."),
    enable("updateserver", "Enable/disable update server."),
  ],
  children: [{
    path: ["rules"],
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'global',
    accessGroup: 'wanoptgrp',
    renderOrder: 473.003,
    help: "rules",
    attributes: [
      { ...word('name', 'Name.'), readOnly: true },
      choice("match-mode", "Match criteria for collecting content ID.", [{ keyword: "all", description: "Must match all of the match entries." },{ keyword: "any", description: "Must match any of the match entries." }], "all"),
      choice("skip-rule-mode", "Skip mode when evaluating skip-rules.", [{ keyword: "all", description: "Must match all skip entries." },{ keyword: "any", description: "Must match any skip entries." }], "all"),
    ],
    children: [{
      path: ["content-id"],
      kind: 'object',
      scope: 'global',
      accessGroup: 'wanoptgrp',
      renderOrder: 473.004,
      help: "content-id",
      attributes: [
        choice("target", "Option in HTTP header or URL parameter to match.", [{ keyword: "path", description: "Match with the URL path." },{ keyword: "parameter", description: "Match with the URL parameters." },{ keyword: "referrer", description: "Match with the Referrer option in HTTP header." },{ keyword: "youtube-map", description: "Match Youtube content-id collection." },{ keyword: "youtube-id", description: "Match Youtube content-id." },{ keyword: "youku-id", description: "Match Youku content-id." },{ keyword: "hls-manifest", description: "Match with HLS manifest." },{ keyword: "dash-manifest", description: "Match with DASH manifest." },{ keyword: "hls-fragment", description: "Match HLS stream fragment." },{ keyword: "dash-fragment", description: "Match DASH stream fragment." }], "path"),
        { ...text("start-str", "String from which to start search."), quoted: true },
        count("start-skip", "Number of characters in URL to skip after start-str has been matched.", 0, 4294967295, 0),
        choice("start-direction", "Search direction from start-str match.", [{ keyword: "forward", description: "Forward direction." },{ keyword: "backward", description: "Backward direction." }], "forward"),
        { ...text("end-str", "String from which to end search."), quoted: true },
        count("end-skip", "Number of characters in URL to skip after end-str has been matched.", 0, 4294967295, 0),
        choice("end-direction", "Search direction from end-str match.", [{ keyword: "forward", description: "Forward direction." },{ keyword: "backward", description: "Backward direction." }], "forward"),
        { ...text("range-str", "Name of content ID within the start string and end string."), quoted: true },
      ],
    }],
  }],
};

export const WANOPT_PEER: FortiTableSpec = {
  path: ["wanopt", "peer"],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'wanoptgrp',
  renderOrder: 470.23,
  help: "wanopt peer",
  attributes: [
    { ...word('peer-host-id', 'Peer host ID.'), readOnly: true },
    { name: "ip", help: "Peer IP address.", quoted: false, parts: [{ name: "ip", type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'], rejects: value => (isValidIPv4(value) && value !== '255.255.255.255' ? null : { lines: ['Peer IP cannot be broadcast address.', `node_check_object fail! for ip ${value}`], code: -8 }) },
  ],
  onCommit(object) {
    if ((object.effective('ip')[0] ?? '0.0.0.0') === '0.0.0.0') return 'Peer IP cannot be any address (0.0.0.0).\nobject set operator error, -8 discard the setting\n@end -8';
    return undefined;
  },
};

export const WANOPT_REMOTE_STORAGE: FortiTableSpec = {
  path: ["wanopt", "remote-storage"],
  kind: 'object',
  scope: 'global',
  accessGroup: 'wanoptgrp',
  renderOrder: 470.24,
  help: "wanopt remote-storage",
  attributes: [
    enable("status", "Enable/disable using remote device as Web cache storage."),
  ],
};

export const WANOPT_WEBCACHE: FortiTableSpec = {
  path: ["wanopt", "webcache"],
  kind: 'object',
  scope: 'global',
  accessGroup: 'wanoptgrp',
  renderOrder: 470.25,
  help: "wanopt webcache",
  attributes: [
    count("max-object-size", "Maximum cacheable object size in kB (1 - 2147483 kb (2GB). All objects that exceed this are delivered to the client but not stored in the web cache.", 1, 2147483, 512000),
    count("neg-resp-time", "Time in minutes to cache negative responses or errors (0 - 4294967295, default = 0  which means negative responses are not cached).", 0, 4294967295, 0),
    count("fresh-factor", "Frequency that the server is checked to see if any objects have expired (1 - 100, default = 100). The higher the fresh factor, the less often the checks occur.", 1, 100, 100),
    count("max-ttl", "Maximum time an object can stay in the web cache without checking to see if it has expired on the server (default = 7200 min (5 days); maximum = 5256000 min (10 years)).", 1, 5256000, 7200),
    count("min-ttl", "Minimum time an object can stay in the web cache without checking to see if it has expired on the server (default = 5 min; maximum = 5256000 (10 years)).", 1, 5256000, 5),
    count("default-ttl", "Default object expiry time (default = 1440 min (1 day); maximum = 5256000 min (10 years)). This only applies to those objects that do not have an expiry time set by the web server.", 1, 5256000, 1440),
    enable("ignore-ims", "Enable/disable ignoring the if-modified-since (IMS) header."),
    enable("ignore-conditional", "Enable/disable controlling the behavior of cache-control HTTP 1.1 header values."),
    enable("ignore-pnc", "Enable/disable ignoring the pragma no-cache (PNC) header."),
    enable("ignore-ie-reload", "Enable/disable ignoring the PNC-interpretation of Internet Explorer's Accept: / header.", true),
    enable("cache-expired", "Enable/disable caching type-1 objects that are already expired on arrival."),
    enable("cache-cookie", "Enable/disable caching cookies. Since cookies contain information for or about individual users, they not usually cached."),
    enable("reval-pnc", "Enable/disable revalidation of pragma-no-cache (PNC) to address bandwidth concerns."),
    enable("always-revalidate", "Enable/disable revalidation of requested cached objects, which have content on the server, before serving it to the client."),
    enable("cache-by-default", "Enable/disable caching content that lacks explicit caching policies from the server."),
    enable("host-validate", "Enable/disable validating \"Host:\" with original server IP."),
    enable("external", "Enable/disable external Web caching."),
  ],
};

export const ENDPOINT_CONTROL_FCTEMS: FortiTableSpec = {
  path: ["endpoint-control", "fctems"],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'sysgrp',
  renderOrder: 470.26,
  help: "endpoint-control fctems",
  attributes: [
    { name: 'ems-id', help: 'EMS ID in order (1 - 7).', quoted: false, readOnly: true, parts: [{ name: 'ems-id', type: 'INT', description: 'ID.', range: [1, 7] }] },
    enable("status", "Enable or disable this EMS configuration."),
  ],
  fixedKeys: ['1', '2', '3', '4', '5', '6', '7'],
  predefined: ['1', '2', '3', '4', '5', '6', '7'],
  verbs: { delete: false },
};

export const ABSENT_GENERATED_SPECS: readonly FortiTableSpec[] = [
  VIDEOFILTER_KEYWORD, VIDEOFILTER_PROFILE, VIDEOFILTER_YOUTUBE_KEY, EMAILFILTER_BLOCK_ALLOW_LIST, EMAILFILTER_BWORD, EMAILFILTER_DNSBL, EMAILFILTER_FORTISHIELD, EMAILFILTER_IPTRUST, EMAILFILTER_MHEADER, EMAILFILTER_OPTIONS, DPDK_CPUS, CASB_ATTRIBUTE_MATCH, CASB_PROFILE, CASB_SAAS_APPLICATION, CASB_USER_ACTIVITY, ZTNA_REVERSE_CONNECTOR, ZTNA_TRAFFIC_FORWARD_PROXY, ZTNA_WEB_PORTAL, ZTNA_WEB_PROXY, WANOPT_AUTH_GROUP, WANOPT_CACHE_SERVICE, WANOPT_CONTENT_DELIVERY_NETWORK_RULE, WANOPT_PEER, WANOPT_REMOTE_STORAGE, WANOPT_WEBCACHE, ENDPOINT_CONTROL_FCTEMS,
];
