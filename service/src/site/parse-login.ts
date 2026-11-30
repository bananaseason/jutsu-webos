import { RE_CLOUDFLARE, RE_LOGIN_FORM, RE_LOGIN_HASH, RE_PLAYER_HASH } from "./regex";

export interface LoginState {
  /** `var dle_login_hash = '…'`: null = the page has no such var, "" is mapped to `anonymous` */
  loginHash: string | null;
  /** the player's own `the_login_hash` (the progress endpoints accept only this one); null = not on the page */
  playerHash: string | null;
  /** the var is present but empty: an anonymous session */
  anonymous: boolean;
  /** a Cloudflare challenge page instead of jut.su */
  cloudflare: boolean;
}

export function parseLoginState(html: string): LoginState {
  const login = RE_LOGIN_HASH.exec(html);
  const player = RE_PLAYER_HASH.exec(html);
  return {
    loginHash: login ? login[1] : null,
    playerHash: player ? player[1] : null,
    anonymous: login !== null && login[1] === "",
    cloudflare: RE_CLOUDFLARE.test(html),
  };
}

/** True when the page carries the DLE login form (rendered for anonymous visitors). */
export function hasLoginForm(html: string): boolean {
  return RE_LOGIN_FORM.test(html);
}

/** A page that proves a successful login: a non-empty dle_login_hash. */
export function isLoggedIn(html: string): boolean {
  const s = parseLoginState(html);
  return !!s.loginHash;
}
