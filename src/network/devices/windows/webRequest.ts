export interface WebRequestOptions {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly skipCertificateCheck?: boolean;
  readonly certificateThumbprint?: string;
  readonly userAgent?: string;
}

export interface WebRequestResult {
  ok: boolean;
  error?: string;
  statusCode?: number;
  statusDescription?: string;
  content?: string;
  headers?: Record<string, string>;
}
