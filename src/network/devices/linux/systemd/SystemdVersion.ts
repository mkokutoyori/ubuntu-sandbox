export const SYSTEMD_PROJECT_VERSION = '249';
export const SYSTEMD_GIT_VERSION = '249.11-0ubuntu3';
export const SYSTEMD_249_FEATURES = '+PAM +AUDIT +SELINUX +APPARMOR +IMA +SMACK +SECCOMP +GCRYPT +GNUTLS -OPENSSL +ACL +BLKID +CURL +ELFUTILS -FIDO2 +IDN2 -IDN +IPTC +KMOD +LIBCRYPTSETUP -LIBFDISK +PCRE2 -PWQUALITY -P11KIT -QRENCODE +BZIP2 +LZ4 +XZ +ZLIB +ZSTD -XKBCOMMON +UTMP +SYSVINIT default-hierarchy=unified';

export function systemdVersionText(): string {
  return `systemd ${SYSTEMD_PROJECT_VERSION} (${SYSTEMD_GIT_VERSION})\n${SYSTEMD_249_FEATURES}`;
}

export function systemdBootBanner(): string {
  return `systemd ${SYSTEMD_GIT_VERSION} running in system mode (${SYSTEMD_249_FEATURES})`;
}
