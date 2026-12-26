export const TASK_HAS_NOT_RUN = 267011;

export function hresultFromWin32(code: number): number {
  return (code <= 0 ? code : (code & 0xffff) | 0x80070000) >>> 0;
}
