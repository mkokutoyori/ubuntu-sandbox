export type LinePrompt = (prompt: string, secret: boolean) => Promise<string | null>;

export interface CredentialRequest {
  readonly caption: string;
  readonly message: string;
  readonly userName: string;
}

export const DEFAULT_CREDENTIAL_CAPTION = 'PowerShell credential request';
export const DEFAULT_CREDENTIAL_MESSAGE = 'Enter your credentials.';

export async function askForCredential(
  request: CredentialRequest, prompt: LinePrompt,
): Promise<{ username: string; password: string } | null> {
  let heading = `\n${request.caption}\n${request.message}\n`;
  let username = request.userName;
  while (username === '') {
    const typed = await prompt(`${heading}User: `, false);
    if (typed === null) return null;
    username = typed;
    heading = '';
  }
  const password = await prompt(`${heading}Password for user ${username}: `, true);
  return password === null ? null : { username, password };
}
