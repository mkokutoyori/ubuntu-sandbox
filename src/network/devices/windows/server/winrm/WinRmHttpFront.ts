import type { TcpStream } from '@/network/tcp/types';
import { HttpRequestAssembler, encodeResponse, parseRequest } from '@/network/http/http1/Http1Wire';
import { HTTP_SYS_SERVER, httpSysError } from '@/network/http/semantics/httpSys';
import { createResponse, type HttpMessage } from '@/network/http/semantics/types';

const REQUEST_LINE = /^[A-Z]+ \S/;

function wsmanAnswer(method: string | undefined, mechanisms: readonly string[]): HttpMessage {
  const response = method === 'POST' ? createResponse(401, 'Unauthorized') : createResponse(405, 'Method Not Allowed');
  response.headers.set('Server', HTTP_SYS_SERVER);
  if (method === 'POST') response.headers.set('WWW-Authenticate', mechanisms.join(', '));
  response.headers.set('Connection', 'close');
  return response;
}

export function opensHttpRequest(chunk: string): boolean {
  return REQUEST_LINE.test(chunk);
}

export class WinRmHttpFront {
  private readonly assembler = new HttpRequestAssembler();

  constructor(private readonly conn: TcpStream, private readonly mechanisms: () => readonly string[]) {}

  push(chunk: string): void {
    const complete = this.assembler.push(chunk);
    if (complete === null) return;
    this.conn.write(encodeResponse(this.answer(complete), { withoutBody: complete.startsWith('HEAD ') }));
    this.conn.close();
  }

  private answer(raw: string): HttpMessage {
    const parsed = parseRequest(raw);
    if (parsed.ok === false) return httpSysError(400, 'Bad Request', 'Bad Request', 'The request is badly formed.');
    const path = (parsed.message.target ?? '/').split('?')[0].toLowerCase();
    if (path === '/wsman' || path === '/wsman/') return wsmanAnswer(parsed.message.method, this.mechanisms());
    return httpSysError(404, 'Not Found', 'Not Found', 'The requested resource is not found.');
  }
}
