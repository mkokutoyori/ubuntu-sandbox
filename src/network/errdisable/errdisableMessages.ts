import { ciscoShortInterfaceName } from '@/network/core/ciscoInterfaceNames';

export function errDisabledMessage(cause: string, portName: string): string {
  const port = ciscoShortInterfaceName(portName);
  return `${cause} error detected on ${port}, putting ${port} in err-disable state`;
}

export function errRecoverMessage(cause: string, portName: string): string {
  return `Attempting to recover from ${cause} err-disable state on ${ciscoShortInterfaceName(portName)}`;
}
