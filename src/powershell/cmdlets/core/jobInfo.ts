import { declaredAs } from '@/powershell/runtime/PSExpansion';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import type { JobInfo } from '@/powershell/providers/PSProviders';
import { JOB_TYPE } from '@/powershell/providers/JobTable';

export function jobInfoToPS(info: JobInfo): Record<string, PSValue> {
  const job: Record<string, PSValue> = {
    Id: info.id, Name: info.name, PSJobTypeName: info.origin?.typeName ?? 'BackgroundJob', State: info.state, HasMoreData: info.hasMoreData,
    Location: info.origin?.location ?? 'localhost', Command: info.origin?.command ?? '', Output: info.output as PSValue[],
  };
  declaredAs(job, JOB_TYPE);
  return job;
}
