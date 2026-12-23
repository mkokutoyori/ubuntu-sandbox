import type { PSValue } from './PSEnvironment';
import type { OfferedUpdateInfo, IWindowsUpdateProvider } from '../providers/PSProviders';
import { COM_EXCEPTION, PSRuntimeError } from './PSRuntimeError';
import { withMethods } from './objectMethods';
import { psValueToString } from './PSExpansion';
import { ZonedDate } from '@/network/core/time/ZonedDate';

const DEFAULT_CRITERIA = 'IsInstalled=0 and IsHidden=0';
const SUCCEEDED = 2;
const SUCCEEDED_WITH_ERRORS = 3;
const FAILED = 4;

const COMMIT_SOURCE = Symbol('windows-update-kb');

type ComObject = Record<string, PSValue>;

function collection(items: readonly PSValue[]): PSValue {
  const list = [...items] as PSValue[];
  Object.defineProperty(list, '__list__', { value: list, enumerable: false });
  Object.defineProperty(list, 'Count', { get: () => list.length, enumerable: false });
  return list as unknown as PSValue;
}

function toSigned(hresult: string | null): number { return hresult === null ? 0 : Number(hresult) | 0; }

function overall(succeeded: readonly boolean[]): number {
  if (succeeded.every(Boolean)) return SUCCEEDED;
  return succeeded.some(Boolean) ? SUCCEEDED_WITH_ERRORS : FAILED;
}

function guarded<T>(work: () => T): T {
  try { return work(); } catch (error) {
    if (error instanceof PSRuntimeError) throw error;
    throw new PSRuntimeError((error as Error).message, COM_EXCEPTION);
  }
}

function updateObject(agent: IWindowsUpdateProvider, update: OfferedUpdateInfo): ComObject {
  const object = {
    Title: update.title,
    KBArticleIDs: collection([update.kbId.replace(/^KB/, '')]),
    Identity: { RevisionNumber: 1, UpdateID: update.updateId },
    Categories: collection([{ CategoryID: update.categoryId, Name: update.classification }]),
    LastDeploymentChangeTime: ZonedDate.in(Date.parse(update.releasedOn), 'Etc/UTC') as unknown as PSValue,
    MsrcSeverity: 'Critical',
    IsHidden: false,
    IsInstalled: update.installed,
    IsDownloaded: update.downloaded,
    RebootRequired: update.rebootRequired,
    EulaAccepted: true,
    SupportUrl: 'https://support.microsoft.com/help/' + update.kbId.replace(/^KB/, ''),
  } as unknown as ComObject;
  Object.defineProperty(object, 'IsDownloaded', { get: () => agent.isDownloaded(update.kbId), enumerable: true });
  Object.defineProperty(object, COMMIT_SOURCE, { value: update.kbId, enumerable: false });
  return object;
}

function kbIdsOf(holder: ComObject): string[] {
  const updates = holder.Updates;
  return (Array.isArray(updates) ? updates : [updates])
    .flatMap((entry) => (entry as unknown as { [COMMIT_SOURCE]?: string } | null)?.[COMMIT_SOURCE] ?? []);
}

function operationResult(outcomes: ReadonlyArray<{ succeeded: boolean; hresult: string | null }>, extra: ComObject = {}): ComObject {
  return withMethods({
    ResultCode: overall(outcomes.map((outcome) => outcome.succeeded)),
    HResult: toSigned(outcomes.find((outcome) => outcome.hresult !== null)?.hresult ?? null),
    ...extra,
  }, {
    GetUpdateResult: (index) => ({
      ResultCode: outcomes[Number(index)]?.succeeded ? SUCCEEDED : FAILED,
      HResult: toSigned(outcomes[Number(index)]?.hresult ?? null),
    }),
  });
}

function searcher(agent: IWindowsUpdateProvider): ComObject {
  return withMethods({ ServerSelection: 0 }, {
    Search: (criteria?: PSValue) => guarded(() => ({
      ResultCode: SUCCEEDED,
      Updates: collection(agent.search(criteria === undefined || criteria === null || criteria === '' ? DEFAULT_CRITERIA : psValueToString(criteria))
        .map((update) => updateObject(agent, update))),
    })),
  });
}

function downloader(agent: IWindowsUpdateProvider): ComObject {
  const self: ComObject = { Updates: collection([]) };
  return withMethods(self, { Download: () => guarded(() => operationResult(kbIdsOf(self).map((kbId) => agent.download(kbId)))) });
}

function installer(agent: IWindowsUpdateProvider): ComObject {
  const self: ComObject = { Updates: collection([]), RebootRequiredBeforeInstallation: agent.rebootRequired() };
  return withMethods(self, {
    Install: () => guarded(() => {
      const outcomes = kbIdsOf(self).map((kbId) => agent.install(kbId));
      return operationResult(outcomes, { RebootRequired: agent.rebootRequired() });
    }),
  });
}

const PROGRAMS: Readonly<Record<string, (agent: IWindowsUpdateProvider) => PSValue>> = {
  'microsoft.update.session': (agent) => withMethods({ ClientApplicationID: '' }, {
    CreateUpdateSearcher: () => searcher(agent),
    CreateUpdateDownloader: () => downloader(agent),
    CreateUpdateInstaller: () => installer(agent),
  }),
  'microsoft.update.searcher': searcher,
  'microsoft.update.downloader': downloader,
  'microsoft.update.installer': installer,
  'microsoft.update.updatecoll': () => collection([]),
  'microsoft.update.systeminfo': (agent) => {
    const info = {} as ComObject;
    Object.defineProperty(info, 'RebootRequired', { get: () => agent.rebootRequired(), enumerable: true });
    return info;
  },
};

export function createWindowsUpdateComObject(progId: string, agent: IWindowsUpdateProvider | null): PSValue | undefined {
  const create = PROGRAMS[progId.toLowerCase()];
  return create === undefined || agent === null ? undefined : create(agent);
}
