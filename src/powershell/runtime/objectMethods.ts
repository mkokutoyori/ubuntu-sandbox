import type { PSValue } from './PSEnvironment';

type ObjectMethod = (...args: PSValue[]) => PSValue;

export function withMethods(properties: Record<string, PSValue>, methods: Readonly<Record<string, ObjectMethod>>): Record<string, PSValue> {
  for (const [name, method] of Object.entries(methods)) {
    Object.defineProperty(properties, name, { value: method, enumerable: false });
  }
  return properties;
}
