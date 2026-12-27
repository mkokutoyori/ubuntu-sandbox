import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { StoredCertificateInfo } from '@/powershell/providers/PSProviders';
import { windowsDistinguishedName } from '@/network/devices/windows/WindowsDistinguishedName';

const USAGE_NAMES: Readonly<Record<string, readonly [string, string]>> = {
  serverAuth: ['Server Authentication', '1.3.6.1.5.5.7.3.1'],
  clientAuth: ['Client Authentication', '1.3.6.1.5.5.7.3.2'],
  codeSigning: ['Code Signing', '1.3.6.1.5.5.7.3.3'],
  emailProtection: ['Secure Email', '1.3.6.1.5.5.7.3.4'],
  timeStamping: ['Time Stamping', '1.3.6.1.5.5.7.3.8'],
  OCSPSigning: ['OCSP Signing', '1.3.6.1.5.5.7.3.9'],
};

export function certificateObject(info: StoredCertificateInfo, parentPath?: string): Record<string, PSValue> {
  return {
    Thumbprint: info.thumbprint, Subject: windowsDistinguishedName(info.subject), Issuer: windowsDistinguishedName(info.issuer),
    NotBefore: new Date(info.notBefore) as unknown as PSValue, NotAfter: new Date(info.notAfter) as unknown as PSValue,
    HasPrivateKey: info.hasPrivateKey,
    EnhancedKeyUsageList: (info.enhancedKeyUsage ?? []).map((usage) => {
      const [name, oid] = USAGE_NAMES[usage] ?? [usage, usage];
      return { FriendlyName: name, ObjectId: oid };
    }) as unknown as PSValue,
    ...(parentPath === undefined ? {} : { PSPath: `${parentPath}\\${info.thumbprint}`, PSParentPath: parentPath, PSChildName: info.thumbprint }),
  };
}
