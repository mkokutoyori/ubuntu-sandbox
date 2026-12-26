export const PACKAGED_FILES: Readonly<Record<string, readonly string[]>> = {
  'anacron': [
    '/etc/anacrontab',
  ],
  'apache2': [
    '/lib/systemd/system/apache-htcacheclean.service',
    '/etc/apache2/apache2.conf', '/etc/apache2/envvars', '/etc/apache2/mods-available/access_compat.load', '/etc/apache2/mods-available/alias.load',
    '/etc/apache2/mods-available/auth_basic.load', '/etc/apache2/mods-available/authn_core.load', '/etc/apache2/mods-available/authn_file.load',
    '/etc/apache2/mods-available/authz_core.load', '/etc/apache2/mods-available/authz_groupfile.load', '/etc/apache2/mods-available/authz_host.load',
    '/etc/apache2/mods-available/authz_user.load', '/etc/apache2/mods-available/autoindex.load', '/etc/apache2/mods-available/cgi.load',
    '/etc/apache2/mods-available/deflate.load', '/etc/apache2/mods-available/dir.load', '/etc/apache2/mods-available/env.load',
    '/etc/apache2/mods-available/expires.load', '/etc/apache2/mods-available/filter.load', '/etc/apache2/mods-available/headers.load',
    '/etc/apache2/mods-available/include.load', '/etc/apache2/mods-available/info.load', '/etc/apache2/mods-available/mime.load',
    '/etc/apache2/mods-available/mpm_event.load', '/etc/apache2/mods-available/mpm_prefork.load', '/etc/apache2/mods-available/mpm_worker.load',
    '/etc/apache2/mods-available/negotiation.load', '/etc/apache2/mods-available/proxy.load', '/etc/apache2/mods-available/proxy_balancer.load',
    '/etc/apache2/mods-available/proxy_fcgi.load', '/etc/apache2/mods-available/proxy_http.load', '/etc/apache2/mods-available/reqtimeout.load',
    '/etc/apache2/mods-available/rewrite.load', '/etc/apache2/mods-available/setenvif.load', '/etc/apache2/mods-available/socache_shmcb.load',
    '/etc/apache2/mods-available/ssl.conf', '/etc/apache2/mods-available/ssl.load', '/etc/apache2/mods-available/status.load',
    '/etc/apache2/mods-available/userdir.load', '/etc/apache2/ports.conf', '/etc/apache2/sites-available/000-default.conf',
    '/etc/apache2/sites-available/default-ssl.conf', '/lib/systemd/system/apache2.service',
  ],
  'apparmor': [
    '/lib/systemd/system/apparmor.service',
  ],
  'apport': [
    '/lib/systemd/system/apport-autoreport.service', '/lib/systemd/system/apport-autoreport.timer',
  ],
  'apt': [
    '/lib/systemd/system/apt-daily-upgrade.service', '/lib/systemd/system/apt-daily-upgrade.timer', '/lib/systemd/system/apt-daily.service',
    '/lib/systemd/system/apt-daily.timer', '/usr/lib/apt/apt.systemd.daily',
  ],
  'at': [
    '/usr/sbin/atd',
    '/etc/at.deny', '/lib/systemd/system/atd.service',
  ],
  'auditd': [
    '/etc/audit/auditd.conf', '/etc/audit/plugins.d/af_unix.conf', '/etc/audit/plugins.d/syslog.conf', '/etc/audit/rules.d/audit.rules',
    '/lib/systemd/system/auditd.service',
  ],
  'base-files': [
    '/etc/update-motd.d/00-header', '/etc/update-motd.d/10-help-text', '/etc/update-motd.d/50-motd-news', '/etc/default/motd-news',
    '/etc/debian_version', '/etc/host.conf', '/etc/issue', '/etc/issue.net', '/etc/lsb-release', '/etc/os-release', '/lib/systemd/system/motd-news.service',
    '/lib/systemd/system/motd-news.timer',
  ],
  'bash': [
    '/etc/bash.bashrc', '/etc/skel/.bash_logout', '/etc/skel/.bashrc', '/etc/skel/.profile',
  ],
  'bind9': [
    '/usr/sbin/named',
    '/lib/systemd/system/named.service',
  ],
  'chrony': [
    '/lib/systemd/system/chrony.service',
  ],
  'cron': [
    '/usr/sbin/cron',
    '/etc/crontab', '/etc/pam.d/cron', '/lib/systemd/system/cron.service',
  ],
  'dbus': [
    '/lib/systemd/system/dbus.service', '/lib/systemd/system/dbus.socket',
  ],
  'debianutils': [
    '/usr/bin/savelog',
  ],
  'e2fsprogs': [
    '/sbin/e2scrub_all',
    '/lib/systemd/system/e2scrub_all.service', '/lib/systemd/system/e2scrub_all.timer',
  ],
  'freeradius': [
    '/lib/systemd/system/freeradius.service',
  ],
  'ifupdown': [
    '/lib/systemd/system/networking.service',
  ],
  'isc-dhcp-server': [
    '/etc/dhcp/dhcpd.conf', '/etc/dhcp/dhcpd6.conf', '/lib/systemd/system/isc-dhcp-server.service', '/lib/systemd/system/isc-dhcp-server6.service',
  ],
  'libc-bin': [
    '/etc/gai.conf',
  ],
  'libpam-modules': [
    '/etc/security/access.conf', '/etc/security/faillock.conf', '/etc/security/group.conf', '/etc/security/limits.conf',
    '/etc/security/namespace.conf', '/etc/security/namespace.init', '/etc/security/pam_env.conf', '/etc/security/sepermit.conf',
    '/etc/security/time.conf',
  ],
  'libpam-runtime': [
    '/etc/pam.d/other',
  ],
  'libsasl2-modules-gssapi-mit': [
    '/usr/lib/x86_64-linux-gnu/sasl2/libscram.so', '/usr/lib/x86_64-linux-gnu/sasl2/libscram.so.2',
    '/usr/lib/x86_64-linux-gnu/sasl2/libscram.so.2.0.25',
  ],
  'lldpd': [
    '/lib/systemd/system/lldpd.service',
  ],
  'login': [
    '/usr/sbin/nologin',
    '/etc/login.defs', '/etc/pam.d/login',
  ],
  'logrotate': [
    '/etc/logrotate.conf', '/etc/logrotate.d/btmp', '/etc/logrotate.d/wtmp',
    '/lib/systemd/system/logrotate.service', '/lib/systemd/system/logrotate.timer',
  ],
  'macchanger': [
    '/usr/share/macchanger/OUI.list', '/usr/share/macchanger/wireless.list',
  ],
  'nano': [
    '/etc/nanorc', '/usr/share/nano/asm.nanorc', '/usr/share/nano/autoconf.nanorc', '/usr/share/nano/awk.nanorc', '/usr/share/nano/c.nanorc',
    '/usr/share/nano/changelog.nanorc', '/usr/share/nano/cmake.nanorc', '/usr/share/nano/css.nanorc', '/usr/share/nano/debian.nanorc',
    '/usr/share/nano/debian/debian.nanorc', '/usr/share/nano/default.nanorc', '/usr/share/nano/elisp.nanorc', '/usr/share/nano/email.nanorc',
    '/usr/share/nano/extra/ada.nanorc', '/usr/share/nano/extra/fortran.nanorc', '/usr/share/nano/extra/haskell.nanorc',
    '/usr/share/nano/extra/povray.nanorc', '/usr/share/nano/extra/spec.nanorc', '/usr/share/nano/go.nanorc', '/usr/share/nano/groff.nanorc',
    '/usr/share/nano/guile.nanorc', '/usr/share/nano/haskell.nanorc', '/usr/share/nano/html.nanorc', '/usr/share/nano/java.nanorc',
    '/usr/share/nano/javascript.nanorc', '/usr/share/nano/json.nanorc', '/usr/share/nano/lua.nanorc', '/usr/share/nano/makefile.nanorc',
    '/usr/share/nano/man.nanorc', '/usr/share/nano/markdown.nanorc', '/usr/share/nano/nanohelp.nanorc', '/usr/share/nano/nanorc.nanorc',
    '/usr/share/nano/nftables.nanorc', '/usr/share/nano/objc.nanorc', '/usr/share/nano/ocaml.nanorc', '/usr/share/nano/patch.nanorc',
    '/usr/share/nano/perl.nanorc', '/usr/share/nano/php.nanorc', '/usr/share/nano/po.nanorc', '/usr/share/nano/python.nanorc',
    '/usr/share/nano/ruby.nanorc', '/usr/share/nano/rust.nanorc', '/usr/share/nano/sh.nanorc', '/usr/share/nano/sql.nanorc',
    '/usr/share/nano/tcl.nanorc', '/usr/share/nano/tex.nanorc', '/usr/share/nano/texinfo.nanorc', '/usr/share/nano/xml.nanorc',
    '/usr/share/nano/yaml.nanorc',
  ],
  'netbase': [
    '/etc/protocols', '/etc/rpc', '/etc/services',
  ],
  'network-manager': [
    '/usr/sbin/NetworkManager',
    '/etc/NetworkManager/NetworkManager.conf', '/lib/systemd/system/NetworkManager.service',
  ],
  'nginx': [
    '/etc/nginx/mime.types', '/etc/nginx/nginx.conf', '/lib/systemd/system/nginx.service',
  ],
  'openssh-client': [
    '/etc/ssh/ssh_config',
  ],
  'openssh-server': [
    '/etc/pam.d/sshd', '/etc/ufw/applications.d/openssh-server', '/lib/systemd/system/ssh.service',
  ],
  'openssh-sftp-server': [
    '/usr/lib/openssh/sftp-server',
  ],
  'openssl': [
    '/etc/ssl/openssl.cnf', '/usr/lib/ssl/certs', '/usr/lib/ssl/openssl.cnf', '/usr/lib/ssl/private',
  ],
  'passwd': [
    '/usr/sbin/shadowconfig',
    '/etc/default/useradd', '/etc/pam.d/chfn', '/etc/pam.d/chpasswd', '/etc/pam.d/chsh', '/etc/pam.d/newusers', '/etc/pam.d/passwd',
  ],
  'postfix': [
    '/lib/systemd/system/postfix.service',
  ],
  'procps': [
    '/etc/sysctl.conf', '/etc/sysctl.d/10-console-messages.conf', '/etc/sysctl.d/10-ipv6-privacy.conf', '/etc/sysctl.d/10-kernel-hardening.conf',
    '/etc/sysctl.d/10-magic-sysrq.conf', '/etc/sysctl.d/10-network-security.conf', '/etc/sysctl.d/10-ptrace.conf', '/etc/sysctl.d/10-zeropage.conf',
  ],
  'rpcbind': [
    '/lib/systemd/system/rpcbind.service',
  ],
  'rsyslog': [
    '/etc/logrotate.d/rsyslog', '/etc/rsyslog.conf', '/lib/systemd/system/rsyslog.service', '/usr/lib/rsyslog/rsyslog-rotate',
    '/usr/lib/x86_64-linux-gnu/rsyslog/imfile.so', '/usr/lib/x86_64-linux-gnu/rsyslog/imklog.so', '/usr/lib/x86_64-linux-gnu/rsyslog/immark.so',
    '/usr/lib/x86_64-linux-gnu/rsyslog/impstats.so', '/usr/lib/x86_64-linux-gnu/rsyslog/imptcp.so', '/usr/lib/x86_64-linux-gnu/rsyslog/imtcp.so',
    '/usr/lib/x86_64-linux-gnu/rsyslog/imudp.so', '/usr/lib/x86_64-linux-gnu/rsyslog/imuxsock.so', '/usr/lib/x86_64-linux-gnu/rsyslog/ommail.so',
    '/usr/lib/x86_64-linux-gnu/rsyslog/pmciscoios.so',
    '/usr/share/rsyslog/50-default.conf',
  ],
  'samba': [
    '/lib/systemd/system/smbd.service',
  ],
  'snmpd': [
    '/lib/systemd/system/snmpd.service',
  ],
  'snmptrapd': [
    '/lib/systemd/system/snmptrapd.service',
  ],
  'sudo': [
    '/etc/pam.d/sudo', '/etc/pam.d/sudo-i', '/etc/sudoers', '/etc/sudoers.d/README',
  ],
  'rsync': [
    '/lib/systemd/system/rsync.service',
  ],
  'unattended-upgrades': [
    '/lib/systemd/system/unattended-upgrades.service',
  ],
  'lvm2': [
    '/lib/systemd/system/lvm2-lvmpolld.service', '/lib/systemd/system/lvm2-lvmpolld.socket', '/lib/systemd/system/lvm2.service',
  ],
  'systemd': [
    '/lib/lsb/init-functions.d/40-systemd', '/lib/systemd/systemd-sysv-install',
    '/bin/systemd-tmpfiles', '/lib/systemd/systemd-modules-load', '/lib/systemd/systemd-sysctl', '/lib/systemd/system/cryptdisks-early.service',
    '/lib/systemd/system/cryptdisks.service', '/lib/systemd/system/hwclock.service', '/lib/systemd/system/kmod.service', '/lib/systemd/system/procps.service',
    '/lib/systemd/system/rc.service', '/lib/systemd/system/rcS.service', '/lib/systemd/system/systemd-modules-load.service',
    '/lib/systemd/system/systemd-sysctl.service', '/lib/systemd/system/systemd-tmpfiles-setup.service', '/lib/systemd/system/systemd-user-sessions.service',
    '/etc/sysctl.d/99-sysctl.conf', '/etc/systemd/journald.conf', '/etc/systemd/resolved.conf', '/lib/systemd/system/basic.target',
    '/lib/systemd/system/graphical.target', '/lib/systemd/system/halt.target', '/lib/systemd/system/local-fs.target',
    '/lib/systemd/system/multi-user.target', '/lib/systemd/system/network-pre.target', '/lib/systemd/system/network.target',
    '/lib/systemd/system/poweroff.target', '/lib/systemd/system/remote-fs.target', '/lib/systemd/system/rescue.target',
    '/lib/systemd/system/sysinit.target', '/lib/systemd/system/systemd-journald.service', '/lib/systemd/system/systemd-logind.service',
    '/lib/systemd/system/systemd-networkd.service', '/lib/systemd/system/systemd-resolved.service',
    '/lib/systemd/system/systemd-tmpfiles-clean.service', '/lib/systemd/system/systemd-tmpfiles-clean.timer', '/lib/systemd/system/timers.target',
    '/lib/systemd/systemd', '/lib/systemd/systemd-journald', '/lib/systemd/systemd-logind', '/lib/systemd/systemd-networkd',
    '/lib/systemd/systemd-resolved', '/usr/lib/sysctl.d/50-pid-max.conf',
  ],
  'ubuntu-pro-client': [
    '/lib/systemd/system/ua-timer.service', '/lib/systemd/system/ua-timer.timer',
  ],
  'ufw': [
    '/etc/default/ufw', '/etc/logrotate.d/ufw', '/etc/rsyslog.d/20-ufw.conf', '/etc/ufw/sysctl.conf', '/lib/systemd/system/ufw.service',
    '/lib/ufw/ufw-init', '/usr/share/ufw/iptables/after.rules', '/usr/share/ufw/iptables/after6.rules', '/usr/share/ufw/iptables/before.rules',
    '/usr/share/ufw/iptables/before6.rules', '/usr/share/ufw/iptables/user.rules', '/usr/share/ufw/iptables/user6.rules',
  ],
  'update-notifier-common': [
    '/lib/systemd/system/update-notifier-download.service', '/lib/systemd/system/update-notifier-download.timer',
    '/lib/systemd/system/update-notifier-motd.service', '/lib/systemd/system/update-notifier-motd.timer',
  ],
  'util-linux': [
    '/sbin/fstrim',
    '/etc/pam.d/runuser', '/etc/pam.d/runuser-l', '/etc/pam.d/su', '/etc/pam.d/su-l', '/lib/systemd/system/fstrim.service',
    '/lib/systemd/system/fstrim.timer',
  ],
  'vim': [
    '/usr/bin/vim.basic',
  ],
  'vim-tiny': [
    '/usr/bin/vim.tiny',
  ],
  'vsftpd': [
    '/etc/ftpusers', '/etc/pam.d/vsftpd',
  ],
  'mtr-tiny': [
    '/usr/bin/mtr-packet',
  ],
  'freeradius-utils': [
    '/usr/bin/radzap',
  ],
  'systemd-sysv': [
    '/sbin/init',
  ],
};
