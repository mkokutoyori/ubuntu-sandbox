import { readRegistryValue, type RegistryValueReader } from './registryValue';

export const LSA_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa';

const DEFAULT_LEVEL = 3;
const SENDS_ONLY_NTLM2 = 3;
const REFUSES_NTLM1 = 5;

function compatibilityLevel(registry: RegistryValueReader): number {
  return Number(readRegistryValue(registry, LSA_KEY, 'LmCompatibilityLevel') ?? DEFAULT_LEVEL);
}

export const sendsNtlmV1 = (registry: RegistryValueReader): boolean => compatibilityLevel(registry) < SENDS_ONLY_NTLM2;

export const acceptsNtlmV1 = (registry: RegistryValueReader): boolean => compatibilityLevel(registry) < REFUSES_NTLM1;

export const lsaRunsProtected = (registry: RegistryValueReader): boolean =>
  [1, 2].includes(Number(readRegistryValue(registry, LSA_KEY, 'RunAsPPL') ?? 0));
