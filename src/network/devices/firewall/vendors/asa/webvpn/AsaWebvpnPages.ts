import { xmlEscaped } from '@/network/sslvpn/AnyConnectMessages';

export interface LoginOffer { readonly group: string; readonly aliases: readonly string[]; readonly chosen?: string }

const PROLOGUE = '<?xml version="1.0" encoding="UTF-8"?>\n';
const INVITATION = 'Please enter your username and password.';
const FORM_ACTION = '/+webvpn+/index.html';
const LOGIN_FAILURE_ID = 91;

export function loginDocument({ group, aliases, chosen }: LoginOffer, error?: string): string {
  const choices = aliases.map((alias) => `<option${alias === chosen ? ' selected="true"' : ''}>${xmlEscaped(alias)}</option>`).join('');
  return `${PROLOGUE}<config-auth client="vpn" type="auth-request">\n`
    + `<opaque is-for="sg"><tunnel-group>${xmlEscaped(group)}</tunnel-group></opaque>\n<auth id="main">\n<title>Login</title>\n<message>${INVITATION}</message>\n<banner></banner>\n`
    + (error === undefined ? '' : `<error id="${LOGIN_FAILURE_ID}" param1="" param2="">${xmlEscaped(error)}</error>\n`)
    + '<form>\n<input type="text" name="username" label="Username:"></input>\n<input type="password" name="password" label="Password:"></input>\n'
    + (choices === '' ? '' : `<select name="group_list" label="GROUP:">${choices}</select>\n`)
    + '</form>\n</auth>\n</config-auth>\n';
}

export function completeDocument(index: number, cookie: string, banner: readonly string[] | null): string {
  return `${PROLOGUE}<config-auth client="vpn" type="complete">\n<session-id>${index}</session-id>\n<session-token>${cookie}</session-token>\n`
    + `<auth id="success">\n${banner === null ? '' : `<banner>${xmlEscaped(banner.join('\n'))}</banner>\n`}<message id="0" param1="" param2=""></message>\n</auth>\n</config-auth>\n`;
}

export function loginFormPage({ aliases, chosen }: LoginOffer): string {
  const choices = aliases.map((alias) => `<option${alias === chosen ? ' selected' : ''}>${xmlEscaped(alias)}</option>`).join('');
  return `<html><head><title>SSL VPN Service</title></head><body><form action="${FORM_ACTION}" method="post"><b>Login</b><p>${INVITATION}</p>`
    + (choices === '' ? '' : `GROUP: <select name="group_list">${choices}</select><br>`)
    + 'USERNAME: <input type="text" name="username"><br>PASSWORD: <input type="password" name="password"><br><input type="submit" name="Login" value="Login"></form></body></html>\n';
}
