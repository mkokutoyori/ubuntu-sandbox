const lines = (pattern: string, count: number): RegExp => new RegExp(`(?:^${pattern}[\\s\\S]*?){${count}}`, 'm');

export const REPLIES = (count: number): RegExp => lines('Reply from \\S+: bytes=', count);
export const NO_REPLY = (count: number): RegExp => lines('(?:Request timed out|General failure|Reply from \\S+: (?!bytes=))', count);
