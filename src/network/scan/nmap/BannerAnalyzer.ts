export function detectServiceFromBanner(
  banner: string,
): { service: string; version?: string } | null {
  if (banner.startsWith('SSH-')) return { service: 'ssh' };
  if (banner.startsWith('220-') || banner.startsWith('220 ')) {
    if (/smtp|mail|esmtp/i.test(banner)) return { service: 'smtp' };
    return { service: 'ftp' };
  }
  if (banner.startsWith('HTTP/')) return { service: 'http' };
  if (banner.startsWith('* OK')) return { service: 'imap' };
  if (banner.startsWith('+OK')) return { service: 'pop3' };
  if (banner.startsWith('(CONNECT_DATA=')) return { service: 'oracle-tns' };
  return null;
}
