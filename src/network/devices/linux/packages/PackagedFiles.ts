export const FILES_OUTSIDE_THE_ARCHIVE: Readonly<Record<string, readonly string[]>> = {
  'base-files': ['/etc/default/motd-news'],
  'libsasl2-modules-gssapi-mit': [
    '/usr/lib/x86_64-linux-gnu/sasl2/libscram.so', '/usr/lib/x86_64-linux-gnu/sasl2/libscram.so.2', '/usr/lib/x86_64-linux-gnu/sasl2/libscram.so.2.0.25',
  ],
  'nginx': ['/etc/nginx/mime.types', '/etc/nginx/nginx.conf', '/etc/ufw/applications.d/nginx', '/lib/systemd/system/nginx.service'],
};
