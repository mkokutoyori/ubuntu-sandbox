export interface ProService {
  readonly name: string;
  readonly available: boolean;
  readonly description: string;
  readonly help: string;
}

export const PRO_SERVICES: readonly ProService[] = [
  { name: 'anbox-cloud', available: true, description: 'Scalable Android in the cloud', help: `Anbox Cloud lets you stream mobile apps securely, at any scale, to any device,
letting you focus on your apps. Run Android in system containers on public or
private clouds with ultra low streaming latency. When the anbox-cloud service
is enabled, by default, the Appliance variant is enabled. Enabling this service
allows orchestration to provision a PPA with the Anbox Cloud resources. This
step also configures the Anbox Management Service (AMS) with the necessary
image server credentials. To learn more about Anbox Cloud, see
https://anbox-cloud.io` },
  { name: 'cc-eal', available: false, description: 'Common Criteria EAL2 Provisioning Packages', help: `Common Criteria is an Information Technology Security Evaluation standard
(ISO/IEC IS 15408) for computer security certification. Ubuntu 16.04 has been
evaluated to assurance level EAL2 through CSEC. The evaluation was performed
on Intel x86_64, IBM Power8 and IBM Z hardware platforms.` },
  { name: 'esm-apps', available: true, description: 'Expanded Security Maintenance for Applications', help: `Expanded Security Maintenance for Applications is enabled by default on
entitled workloads. It provides access to a private PPA which includes
available high and critical CVE fixes for Ubuntu LTS packages in the Ubuntu
Main and Ubuntu Universe repositories from the Ubuntu LTS release date until
its end of life. You can find out more about the esm service at
https://ubuntu.com/security/esm` },
  { name: 'esm-apps-legacy', available: false, description: 'Expanded Security Maintenance for Applications on Legacy Instances', help: `Expanded Security Maintenance (ESM) for Applications on Legacy Instances provides access to a
service which includes available high and critical vulnerability fixes for Ubuntu LTS packages in
the Ubuntu Main and Ubuntu Universe repositories from the Ubuntu LTS release date until its end of
life.` },
  { name: 'esm-infra', available: true, description: 'Expanded Security Maintenance for Infrastructure', help: `Expanded Security Maintenance for Infrastructure provides access to a private
PPA which includes available high and critical CVE fixes for Ubuntu LTS
packages in the Ubuntu Main repository between the end of the standard Ubuntu
LTS security maintenance and its end of life. It is enabled by default with
Ubuntu Pro. You can find out more about the service at
https://ubuntu.com/security/esm` },
  { name: 'esm-infra-legacy', available: false, description: 'Expanded Security Maintenance for Infrastructure on Legacy Instances', help: `Expanded Security Maintenance (ESM) for Infrastructure on Legacy Instances provides access to a
service which includes available high and critical vulnerability fixes for Ubuntu LTS packages in
the Ubuntu Main repository after its end of life.` },
  { name: 'fips', available: false, description: 'NIST-certified FIPS crypto packages', help: `Installs FIPS 140 crypto packages for FedRAMP, FISMA and compliance use cases.
Note that "fips" does not provide security patching. For FIPS certified
modules with security patches please see "fips-updates". If you are unsure,
choose "fips-updates" for maximum security. Find out more at https://ubuntu.com/security/fips` },
  { name: 'fips-preview', available: true, description: 'Preview of FIPS crypto packages undergoing certification with NIST', help: `Installs FIPS crypto packages that are under certification with NIST,
for FedRAMP, FISMA and compliance use cases.` },
  { name: 'fips-updates', available: true, description: 'FIPS compliant crypto packages with stable security updates', help: `fips-updates installs FIPS 140 crypto packages including all security patches
for those modules that have been provided since their certification date.
You can find out more at https://ubuntu.com/security/fips` },
  { name: 'landscape', available: false, description: 'Management and administration tool for Ubuntu', help: `Landscape Client can be installed on this machine and enrolled in Canonical's
Landscape SaaS: https://landscape.canonical.com or a self-hosted Landscape:
https://ubuntu.com/landscape/install
Landscape allows you to manage many machines as easily as one, with an
intuitive dashboard and API interface for automation, hardening, auditing, and
more. Find out more about Landscape at https://ubuntu.com/landscape` },
  { name: 'livepatch', available: true, description: 'Canonical Livepatch service', help: `Livepatch provides selected high and critical kernel CVE fixes and other
non-security bug fixes as kernel livepatches. Livepatches are applied without
rebooting a machine which drastically limits the need for unscheduled system
reboots. Due to the nature of fips compliance, livepatches cannot be enabled
on fips-enabled systems. You can find out more about Ubuntu Kernel Livepatch
service at https://ubuntu.com/security/livepatch` },
  { name: 'realtime-kernel', available: true, description: 'Ubuntu kernel with PREEMPT_RT patches integrated', help: `The Real-time kernel is an Ubuntu kernel with PREEMPT_RT patches integrated. It
services latency-dependent use cases by providing deterministic response times.
The Real-time kernel meets stringent preemption specifications and is suitable
for telco applications and dedicated devices in industrial automation and
robotics. The Real-time kernel is currently incompatible with FIPS and
Livepatch.` },
  { name: 'ros', available: false, description: 'Security Updates for the Robot Operating System', help: `ros provides access to a private PPA which includes security-related updates
for available high and critical CVE fixes for Robot Operating System (ROS)
packages. For access to ROS ESM and security updates, both esm-infra and
esm-apps services will also be enabled. To get additional non-security updates,
enable ros-updates. You can find out more about the ROS ESM service at
https://ubuntu.com/robotics/ros-esm` },
  { name: 'ros-updates', available: false, description: 'All Updates for the Robot Operating System', help: `ros-updates provides access to a private PPA that includes non-security-related
updates for Robot Operating System (ROS) packages. For full access to ROS ESM,
security and non-security updates, the esm-infra, esm-apps, and ros services
will also be enabled. You can find out more about the ROS ESM service at
https://ubuntu.com/robotics/ros-esm` },
  { name: 'usg', available: true, description: 'Security compliance and audit tools', help: `Ubuntu Security Guide is a tool for hardening and auditing and allows for
environment-specific customizations. It enables compliance with profiles such
as DISA-STIG and the CIS benchmarks. Find out more at
https://ubuntu.com/security/certifications/docs/usg` },
];

export const PRO_HELP: Readonly<Record<string, string>> = {
  'collect-logs': `usage: pro collect-logs [-h] [-o OUTPUT]

Collect logs and relevant system information into a tarball.
This information can be later used for triaging/debugging issues.

options:
  -h, --help            show this help message and exit
  -o OUTPUT, --output OUTPUT
                        tarball where the logs will be stored. (Defaults to
                        ./pro_logs.tar.gz).`,
  'api': `usage: pro api [-h] [--show-progress] [--args [OPTIONS ...]] [--data DATA]
               endpoint

Calls the Client API endpoints.

For a list of all of the supported endpoints and their structure,
please refer to the Pro Client API reference guide:

https://canonical-ubuntu-pro-client.readthedocs-hosted.com/en/latest/references/api/

positional arguments:
  endpoint              API endpoint to call

options:
  -h, --help            show this help message and exit
  --show-progress       For endpoints that support progress updates, show each
                        progress update on a new line in JSON format
  --args [OPTIONS ...]  Options to pass to the API endpoint, formatted as
                        key=value
  --data DATA           arguments in JSON format to the API endpoint`,
  'disable': `usage: pro disable [-h] [--assume-yes] [--format {cli,json}] [--purge]
                   service [service ...]

Disable one or more Ubuntu Pro services.

positional arguments:
  service              the name(s) of the Ubuntu Pro services to disable. One
                       of: anbox-cloud, cc-eal, cis, esm-apps, esm-apps-
                       legacy, esm-infra, esm-infra-legacy, fips, fips-
                       preview, fips-updates, landscape, livepatch, realtime-
                       kernel, ros, ros-updates

options:
  -h, --help           show this help message and exit
  --assume-yes         do not prompt for confirmation before performing the
                       disable
  --format {cli,json}  output in the specified format (default: cli)
  --purge              disable the service and remove/downgrade related
                       packages (experimental)`,
  'enable': `usage: pro enable [-h] [--access-only] [--assume-yes] [--auto] [--beta]
                  [--format {cli,json}] [--variant VARIANT]
                  [service ...]

Activate and configure this machine's access to one or more Ubuntu Pro
services.

positional arguments:
  service              the name(s) of the Ubuntu Pro services to enable. One
                       of: anbox-cloud, cc-eal, cis, esm-apps, esm-apps-
                       legacy, esm-infra, esm-infra-legacy, fips, fips-
                       preview, fips-updates, landscape, livepatch, realtime-
                       kernel, ros, ros-updates

options:
  -h, --help           show this help message and exit
  --access-only        do not auto-install packages. Valid for cc-eal, cis and
                       realtime-kernel.
  --assume-yes         do not prompt for confirmation before performing the
                       enable
  --auto               enable all default services
  --beta               allow beta service to be enabled
  --format {cli,json}  output in the specified format (default: cli)
  --variant VARIANT    The name of the variant to use when enabling the
                       service`,
  'attach': `usage: pro attach [-h] [--no-auto-enable] [--attach-config ATTACH_CONFIG]
                  [--format {cli,json}]
                  [token]

Attach this machine to an Ubuntu Pro subscription with a token obtained from:
https://ubuntu.com/pro/dashboard

When running this command without a token, it will generate a short code
and prompt you to attach the machine to your Ubuntu Pro account using
a web browser.

The "attach-config" option can be used to provide a file with the token
and optionally, a list of services to enable after attaching. To know more,
visit:
https://canonical-ubuntu-pro-client.readthedocs-hosted.com/en/latest/howtoguides/how_to_attach_with_config_file/

The exit code will be:

    * 0: on successful attach
    * 1: in case of any error while trying to attach
    * 2: if the machine is already attached

positional arguments:
  token                 token obtained for Ubuntu Pro authentication

options:
  -h, --help            show this help message and exit
  --no-auto-enable      do not enable any recommended services automatically
  --attach-config ATTACH_CONFIG
                        use the provided attach config file instead of passing
                        the token on the cli
  --format {cli,json}   output in the specified format (default: cli)`,
  'auto-attach': `usage: pro auto-attach [-h]

Automatically attach on an Ubuntu Pro cloud instance.

options:
  -h, --help  show this help message and exit`,
  'detach': `usage: pro detach [-h] [--assume-yes] [--format {cli,json}]

Detach this machine from an Ubuntu Pro subscription.

options:
  -h, --help           show this help message and exit
  --assume-yes         do not prompt for confirmation before performing the
                       detach
  --format {cli,json}  output in the specified format (default: cli)`,
  'security-status': `usage: pro security-status [-h] [--format {json,yaml,text}]
                           [--thirdparty | --unavailable | --esm-infra | --esm-apps]
Show security updates for packages in the system, including all
available Expanded Security Maintenance (ESM) related content.

Shows counts of how many packages are supported for security updates
in the system.

If the format is set to JSON or YAML it shows a summary of the
installed packages based on the origin:

    - main/restricted/universe/multiverse: Packages from the Ubuntu archive.
    - esm-infra/esm-apps: Packages from the ESM archive.
    - third-party: Packages installed from non-Ubuntu sources.
    - unknown: Packages which don't have an installation source (like local
      deb packages or packages for which the source was removed).

The output contains basic information about Ubuntu Pro. For a
complete status on Ubuntu Pro services, run 'pro status'.

options:
  -h, --help            show this help message and exit
  --format {json,yaml,text}
                        output in the specified format (default: text)
  --thirdparty          List and present information about third-party
                        packages
  --unavailable         List and present information about unavailable
                        packages
  --esm-infra           List and present information about esm-infra packages
  --esm-apps            List and present information about esm-apps packages`,
  'fix': `usage: pro fix [-h] [--dry-run] [--no-related] security_issue

Inspect and resolve Common Vulnerabilities and Exposures (CVEs) and
Ubuntu Security Notices (USNs) on this machine.

The exit code will be:

    * 0: the fix was successfully applied or the system is not affected
    * 1: the fix cannot be applied
    * 2: the fix was applied but requires a reboot before it takes effect

positional arguments:
  security_issue  Security vulnerability ID to inspect and resolve on this
                  system. Format: CVE-yyyy-nnnn, CVE-yyyy-nnnnnnn or USN-nnnn-
                  dd

options:
  -h, --help      show this help message and exit
  --dry-run       If used, fix will not actually run but will display
                  everything that will happen on the machine during the
                  command.
  --no-related    If used, when fixing a USN, the command will not try to also
                  fix related USNs to the target USN.`,
  'status': `usage: pro status [-h] [--wait] [--format {tabular,json,yaml}]
                  [--simulate-with-token TOKEN] [--all]

Report current status of Ubuntu Pro services on system.

This shows whether this machine is attached to an Ubuntu Pro
support contract. When attached, the report includes the specific
support contract details including contract name, expiry dates, and the
status of each service on this system.

The attached status output has four columns:

    * SERVICE: Name of the service.
    * ENTITLED: Whether the contract to which this machine is attached
      entitles use of this service. Possible values are: yes or no.
    * STATUS: Whether the service is enabled on this machine. Possible
      values are: enabled, disabled, n/a (if your contract entitles
      you to the service, but it isn't available for this machine) or - (if
      you aren't entitled to this service).
    * DESCRIPTION: A brief description of the service.

The unattached status output instead has three columns. SERVICE
and DESCRIPTION are the same as above, and there is the addition
of:

    * AVAILABLE: Whether this service would be available if this machine
      were attached. The possible values are yes or no.

If "simulate-with-token" is used, then the output has five
columns. SERVICE, AVAILABLE, ENTITLED and DESCRIPTION are the same
as mentioned above, and AUTO_ENABLED shows whether the service is set
to be enabled when that token is attached.

If the "all" flag is set, beta and unavailable services are also
listed in the output.

options:
  -h, --help            show this help message and exit
  --wait                Block waiting on pro to complete
  --format {tabular,json,yaml}
                        output in the specified format (default: tabular)
  --simulate-with-token TOKEN
                        simulate the output status using a provided token
  --all                 Include unavailable and beta services`,
  'refresh': `usage: pro refresh [-h] [{contract,config,messages}]

Refresh three distinct Ubuntu Pro related artifacts in the system:

    * contract: Update contract details from the server.
    * config:   Reload the config file.
    * messages: Update APT and MOTD messages related to Pro.

You can individually target any of the three specific actions,
by passing the target name to the command. If no target
is specified, all targets are refreshed.

positional arguments:
  {contract,config,messages}
                        Target to refresh.

options:
  -h, --help            show this help message and exit`,
  'system': `usage: pro system [-h] {reboot-required} ...

Output system-related information about Pro services.

options:
  -h, --help         show this help message and exit

Available Commands:
  {reboot-required}
    reboot-required  does the system need to be rebooted`,
  'system reboot-required': `usage: pro system reboot-required [-h]

Report the current reboot-required status for the machine.

This command will output one of the three following states
for the machine regarding reboot:

    * no: The machine doesn't require a reboot.
    * yes: The machine requires a reboot.
    * yes-kernel-livepatches-applied: There are only kernel-related
      packages that require a reboot, but Livepatch has already provided
      patches for the current running kernel. The machine still needs a
      reboot, but you can assess if the reboot can be performed in the
      nearest maintenance window.

options:
  -h, --help  show this help message and exit`,
  'config': `usage: pro config [-h] {show,set,unset} ...

Manage Ubuntu Pro Client configuration on this machine.

options:
  -h, --help        show this help message and exit

Available Commands:
  {show,set,unset}
    show            Show customizable configuration settings.
    set             Set and apply Ubuntu Pro configuration settings.
    unset           Unset an Ubuntu Pro configuration setting, restoring the
                    default value.`,
  'config show': `usage: pro config show [-h] [key]

Show customizable configuration settings.

positional arguments:
  key         Optional key or key(s) to show configuration settings.

options:
  -h, --help  show this help message and exit`,
  'config set': `usage: pro config set [-h] key_value_pair

Set and apply Ubuntu Pro configuration settings.

positional arguments:
  key_value_pair  key=value pair to configure for Ubuntu Pro services. Key
                  must be one of: http_proxy, https_proxy, apt_http_proxy,
                  apt_https_proxy, ua_apt_http_proxy, ua_apt_https_proxy,
                  global_apt_http_proxy, global_apt_https_proxy,
                  update_messaging_timer, metering_timer, apt_news,
                  apt_news_url, vulnerability_data_url_prefix,
                  lxd_guest_attach

options:
  -h, --help      show this help message and exit`,
  'config unset': `usage: pro config unset [-h] key

Unset an Ubuntu Pro configuration setting, restoring the default value.

positional arguments:
  key         configuration key to unset from Ubuntu Pro services. One of:
              http_proxy, https_proxy, apt_http_proxy, apt_https_proxy,
              ua_apt_http_proxy, ua_apt_https_proxy, global_apt_http_proxy,
              global_apt_https_proxy, update_messaging_timer, metering_timer,
              apt_news, apt_news_url, vulnerability_data_url_prefix,
              lxd_guest_attach

options:
  -h, --help  show this help message and exit`,
  'cves': `usage: pro cves [-h] [--unfixable] [--fixable]

List the CVE vulnerabilities that affects the system.

options:
  -h, --help   show this help message and exit
  --unfixable  List only vulnerabilities without a fix available
  --fixable    List only vulnerabilities with a fix available`,
  'cve': `usage: pro cve [-h] cve

Show all available information about a given CVE.

positional arguments:
  cve         CVE to display information. Format: CVE-yyyy-nnnn or CVE-yyyy-
              nnnnnnn

options:
  -h, --help  show this help message and exit`,
  '': `usage: pro [-h] [--debug] [--version] <command> ...

Quick start commands:

  status           current status of all Ubuntu Pro services
  attach           attach this machine to an Ubuntu Pro subscription
  enable           enable a specific Ubuntu Pro service on this machine
  system           show system information related to Pro services
  security-status  list available security updates for the system

Security-related commands:

  cve              show information about a CVE
  cves             list the vulnerabilities that affect the system
  fix              check for and mitigate the impact of a CVE/USN on this system

Troubleshooting-related commands:

  collect-logs     collect Pro logs and debug information

Other commands:

  api              Calls the Client API endpoints.
  auto-attach      automatically attach on supported platforms
  config           manage Ubuntu Pro configuration on this machine
  detach           remove this machine from an Ubuntu Pro subscription
  disable          disable a specific Ubuntu Pro service on this machine
  refresh          refresh Ubuntu Pro services

Flags:

  -h, --help       Displays help on pro and command line options
  --debug          show all debug log messages to console
  --version        show version of pro

Use pro <command> --help for more information about a command.`,
};
