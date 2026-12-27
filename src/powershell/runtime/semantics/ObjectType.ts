import { isScriptBlockValue } from '@/powershell/parser/PSASTNode';
import { isPSCredential, isSecureStringValue, PS_CREDENTIAL_TYPE_NAME, SECURE_STRING_TYPE_NAME } from '@/powershell/credential/PSCredential';
import { isTimeSpan } from '@/powershell/runtime/dotnetTimeSpan';
import { OffsetDate } from '@/network/core/time/OffsetDate';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { isHashtable } from '@/powershell/runtime/PSHashtable';
import { describeScalarType, parseTypeName, typeSpecName } from './PSTypes';

export function describeObjectType(obj: PSValue): { name: string; fullName: string } | null {
  if (Array.isArray(obj) && typeof (obj as unknown as Record<string, unknown>)['__generic__'] === 'string') {
    const generic = String((obj as unknown as Record<string, unknown>)['__generic__']);
    const namespace = generic === 'List' ? 'System.Collections.Generic' : 'System.Collections.ObjectModel';
    const element = typeSpecName(parseTypeName(String((obj as unknown as Record<string, unknown>)['__genericElement__'] ?? 'object'))).fullName;
    return { name: `${generic}\`1`, fullName: `${namespace}.${generic}\`1[[${element}]]` };
  }
  const scalar = describeScalarType(obj);
  if (scalar !== null) return scalar;
  if (obj instanceof OffsetDate) return { name: 'DateTimeOffset', fullName: 'System.DateTimeOffset' };
  if (obj instanceof Date) return { name: 'DateTime', fullName: 'System.DateTime' };
  if (typeof obj === 'function') return { name: 'ScriptBlock', fullName: 'System.Management.Automation.ScriptBlock' };
  if (typeof obj !== 'object') return null;
  const rec = obj as Record<string, PSValue>;
  if (isTimeSpan(rec)) return { name: 'TimeSpan', fullName: 'System.TimeSpan' };
  if (isScriptBlockValue(obj)) return { name: 'ScriptBlock', fullName: 'System.Management.Automation.ScriptBlock' };
  if (isPSCredential(rec)) return { name: 'PSCredential', fullName: PS_CREDENTIAL_TYPE_NAME };
  if (isSecureStringValue(rec)) return { name: 'SecureString', fullName: SECURE_STRING_TYPE_NAME };
  const declared = rec['__type__'] ?? rec['__type'];
  if (typeof declared === 'string') return { name: declared.slice(Math.max(declared.lastIndexOf('.'), declared.lastIndexOf('+')) + 1), fullName: declared };
  if ((rec as unknown as Record<string, unknown>)['__pscustomobject__'] === true) {
    return { name: 'PSCustomObject', fullName: 'System.Management.Automation.PSCustomObject' };
  }
  if ((rec as unknown as Record<string, unknown>)['__ordered__'] === true) {
    return { name: 'OrderedDictionary', fullName: 'System.Collections.Specialized.OrderedDictionary' };
  }
  if (isHashtable(rec)) return { name: 'Hashtable', fullName: 'System.Collections.Hashtable' };
  return { name: 'PSCustomObject', fullName: 'System.Management.Automation.PSCustomObject' };
}
