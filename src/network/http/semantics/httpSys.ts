import { binaryStringToBytes } from '@/crypto/encoding';
import { createResponse, type HttpMessage } from './types';

export const HTTP_SYS_SERVER = 'Microsoft-HTTPAPI/2.0';

export function httpSysError(status: number, reason: string, title: string, detail: string): HttpMessage {
  const response = createResponse(status, reason);
  response.headers.set('Content-Type', 'text/html; charset=us-ascii');
  response.headers.set('Server', HTTP_SYS_SERVER);
  response.headers.set('Connection', 'close');
  response.body = binaryStringToBytes(`<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN""http://www.w3.org/TR/html4/strict.dtd">\r\n<HTML><HEAD><TITLE>${reason}</TITLE>\r\n<META HTTP-EQUIV="Content-Type" Content="text/html; charset=us-ascii"></HEAD>\r\n<BODY><h2>${title}</h2>\r\n<hr><p>HTTP Error ${status}. ${detail}</p>\r\n</BODY></HTML>\r\n`);
  return response;
}
