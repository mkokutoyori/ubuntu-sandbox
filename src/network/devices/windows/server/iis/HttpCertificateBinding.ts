import type { WindowsIisRole } from './WindowsIisRole';

export interface HttpCertificateBinding { readonly ipport: string; readonly certhash: string; readonly appid: string }

const IIS_APPLICATION_ID = '{4dc3e181-e14b-4a21-b022-59fc669b0914}';

export function httpCertificateBindings(role: WindowsIisRole | null): HttpCertificateBinding[] {
  return (role?.certificateBindings() ?? []).map(({ address, port, certificateHash }) => ({
    ipport: `${address?.toString() ?? '0.0.0.0'}:${port.value}`, certhash: certificateHash.toLowerCase(), appid: IIS_APPLICATION_ID,
  }));
}
