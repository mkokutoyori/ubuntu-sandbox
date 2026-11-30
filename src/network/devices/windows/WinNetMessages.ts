const NET_MESSAGES: ReadonlyMap<number, string> = new Map([
  [5, 'Access is denied.'],
  [53, 'The network path was not found.'],
  [67, 'The network name cannot be found.'],
  [85, 'The local device name is already in use.'],
  [1219, 'Multiple connections to a server or shared resource by the same user, using more than one user name, are not allowed. Disconnect all previous connections to the server or shared resource and try again.'],
  [1225, 'The remote computer refused the network connection.'],
  [1326, 'The user name or password is incorrect.'],
  [1355, 'The specified domain either does not exist or could not be contacted.'],
  [1909, 'The referenced account is currently locked out and may not be logged on to.'],
  [2220, 'The group name could not be found.'],
  [2221, 'The user name could not be found.'],
  [2223, 'The group already exists.'],
  [2236, 'The user already belongs to this group.'],
  [2237, 'The user does not belong to this group.'],
  [3515, 'This command can be used only on a Windows Domain Controller.'],
  [6118, 'The list of servers for this workgroup is not currently available.'],
]);

const HELPMSG_SYNTAX = 'The syntax of this command is:\n\nNET HELPMSG\nmessage#';

export function netMessageText(code: number): string | undefined {
  return NET_MESSAGES.get(code);
}

export function systemError(code: number): string {
  return `System error ${code} has occurred.\n\n${NET_MESSAGES.get(code) ?? ''}`;
}

export function netErrorWithHelp(code: number): string {
  return `${NET_MESSAGES.get(code) ?? ''}\n\nMore help is available by typing NET HELPMSG ${code}.`;
}

export function cmdNetHelpmsg(args: string[]): string {
  const requested = args[0];
  if (requested === undefined || !/^\d+$/.test(requested)) return HELPMSG_SYNTAX;
  const number = Number(requested);
  return NET_MESSAGES.get(number) ?? `${number} is not a valid Windows network message number.`;
}
