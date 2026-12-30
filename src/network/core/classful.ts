import { classfulMask } from './ip';
import { SubnetMask, type IPAddress } from './types';

export const classfulMaskOf = (address: IPAddress): SubnetMask => new SubnetMask(classfulMask(address.toString()));

export const majorNetworkOf = (address: IPAddress): IPAddress => address.networkAddress(classfulMaskOf(address));
