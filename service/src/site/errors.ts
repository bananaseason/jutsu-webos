// Typed errors of the site parsers. `code` matches the shared ErrorCode the handlers put on the wire.

export type SiteErrorCode = "parse" | "login_required" | "gated" | "not_found";

export class SiteError extends Error {
  readonly code: SiteErrorCode;
  constructor(code: SiteErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = new.target.name;
    // keeps `instanceof` working when a build step lowers classes
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** The page is not what the parser expects (the site changed, or an unexpected answer). */
export class SiteParseError extends SiteError {
  constructor(message: string) {
    super("parse", message);
  }
}

/** An anonymous session where an account is needed (placeholder sources, empty dle_login_hash). */
export class LoginRequiredError extends SiteError {
  constructor(message: string) {
    super("login_required", message);
  }
}

/** Logged in, but the episode needs Jutsu+ (placeholder sources / the tab_need_plus gate). */
export class GatedError extends SiteError {
  constructor(message: string) {
    super("gated", message);
  }
}

/** The site's own «not found» page (not part of the three required errors; maps to ErrorCode "not_found"). */
export class NotFoundError extends SiteError {
  constructor(message: string) {
    super("not_found", message);
  }
}
