export const RID_POOL_EVENT_SOURCE = 'Microsoft-Windows-Directory-Services-SAM';

export type RidPoolEventId = 16645 | 16647 | 16648;

export const RID_POOL_EVENTS: Readonly<Record<RidPoolEventId, { readonly type: 'Error' | 'Information'; readonly message: string }>> = {
  16645: {
    type: 'Error',
    message: 'The maximum account identifier allocated to this domain controller has been assigned. The domain controller has failed to obtain a new identifier pool. A possible reason for this is that the domain controller has been unable to contact the RID master domain controller. Account creation on this controller will fail until a new pool has been allocated. There may be network or connectivity problems in the domain, or the RID master domain controller may be offline or missing from the domain. Verify that the RID master domain controller is running and connected to the domain.',
  },
  16647: { type: 'Information', message: 'The domain controller is starting a request for a new account-identifier pool.' },
  16648: { type: 'Information', message: 'The request for a new account-identifier pool has completed successfully.' },
};
