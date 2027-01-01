import type { HttpMessage } from '@/network/http/semantics/types';
import { webPage } from './portal/AsaPortal';
import { xmlEscaped } from '@/network/sslvpn/AnyConnectMessages';

export interface LoginOffer { readonly group: string; readonly aliases: readonly string[]; readonly chosen?: string; readonly asksUser: boolean; readonly asksPassword: boolean }

const PROLOGUE = '<?xml version="1.0" encoding="UTF-8"?>\n';
const INVITATION = 'Please enter your username and password.';
export const LOGIN_PATH = '/+webvpn+/index.html';
const LOGIN_FAILURE_ID = 91;

const USER_FIELD = '<input type="text" name="username" label="Username:"></input>\n';
const PASSWORD_FIELD = '<input type="password" name="password" label="Password:"></input>\n';

export const certificateRequestDocument = (): string => `${PROLOGUE}<config-auth client="vpn" type="auth-request">\n<client-cert-request></client-cert-request>\n</config-auth>\n`;

export const refusalDocument = (error: string): string => `${PROLOGUE}<config-auth client="vpn" type="auth-request">\n<auth id="main">\n<error id="${LOGIN_FAILURE_ID}" param1="" param2="">${xmlEscaped(error)}</error>\n</auth>\n</config-auth>\n`;

export function loginDocument({ group, aliases, chosen, asksUser, asksPassword }: LoginOffer, error?: string): string {
  const choices = aliases.map((alias) => `<option${alias === chosen ? ' selected="true"' : ''}>${xmlEscaped(alias)}</option>`).join('');
  return `${PROLOGUE}<config-auth client="vpn" type="auth-request">\n`
    + `<opaque is-for="sg"><tunnel-group>${xmlEscaped(group)}</tunnel-group></opaque>\n<auth id="main">\n<title>Login</title>\n<message>${INVITATION}</message>\n<banner></banner>\n`
    + (error === undefined ? '' : `<error id="${LOGIN_FAILURE_ID}" param1="" param2="">${xmlEscaped(error)}</error>\n`)
    + `<form>\n${asksUser ? USER_FIELD : ''}${asksPassword ? PASSWORD_FIELD : ''}`
    + (choices === '' ? '' : `<select name="group_list" label="GROUP:">${choices}</select>\n`)
    + '</form>\n</auth>\n</config-auth>\n';
}

export function completeDocument(index: number, cookie: string, banner: readonly string[] | null): string {
  return `${PROLOGUE}<config-auth client="vpn" type="complete">\n<session-id>${index}</session-id>\n<session-token>${cookie}</session-token>\n`
    + `<auth id="success">\n${banner === null ? '' : `<banner>${xmlEscaped(banner.join('\n'))}</banner>\n`}<message id="0" param1="" param2=""></message>\n</auth>\n</config-auth>\n`;
}

export function loginFormPage({ aliases, chosen, asksUser, asksPassword }: LoginOffer, error?: string): HttpMessage {
  const choices = aliases.map((alias) => `<option${alias === chosen ? ' selected' : ''}>${xmlEscaped(alias)}</option>`).join('');
  return webPage('SSL VPN Service', `<form action="${LOGIN_PATH}" method="post"><b>Login</b><p>${error === undefined ? '' : `<b>${xmlEscaped(error)}</b><br>`}${INVITATION}</p>`
    + (choices === '' ? '' : `GROUP: <select name="group_list">${choices}</select><br>`)
    + (asksUser ? 'USERNAME: <input type="text" name="username"><br>' : '') + (asksPassword ? 'PASSWORD: <input type="password" name="password"><br>' : '')
    + '<input type="submit" name="Login" value="Login"></form>');
}
