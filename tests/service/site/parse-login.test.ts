import { describe, expect, test } from "vitest";
import { hasLoginForm, isLoggedIn, parseLoginState } from "../../../service/src/site/parse-login";
import { fixture } from "./helpers";

describe("parseLoginState", () => {
  test("anonymous page: the var is present and empty", () => {
    const s = parseLoginState(fixture("episode_oneepiece_1_anonymous.html"));
    expect(s).toEqual({ loginHash: "", playerHash: null, anonymous: true, cloudflare: false });
  });

  test("logged-in page: both hashes, they differ (the progress endpoints take the player's)", () => {
    const s = parseLoginState(fixture("episode_oneepiece_1_logged_in.html"));
    expect(s.loginHash).toBe("0".repeat(32));
    expect(s.playerHash).toBe("1".repeat(32));
    expect(s.anonymous).toBe(false);
    expect(s.cloudflare).toBe(false);
    expect(isLoggedIn(fixture("episode_oneepiece_1_logged_in.html"))).toBe(true);
    expect(isLoggedIn(fixture("episode_oneepiece_1_anonymous.html"))).toBe(false);
  });

  test("a page without the var is neither logged in nor anonymous", () => {
    const s = parseLoginState("<html><body>hello</body></html>");
    expect(s).toEqual({ loginHash: null, playerHash: null, anonymous: false, cloudflare: false });
  });

  test("the player hash needs hex digits", () => {
    expect(parseLoginState("var the_login_hash = '';").playerHash).toBeNull();
    expect(parseLoginState('the_login_hash = "abcdef0123456789";').playerHash).toBe("abcdef0123456789");
  });

  test("Cloudflare challenge", () => {
    const page =
      "<html><head><title>Just a moment...</title></head><body>cf-browser-verification</body></html>";
    expect(parseLoginState(page).cloudflare).toBe(true);
    expect(
      parseLoginState('<script src="/cdn-cgi/challenge-platform/h/b/orchestrate"></script>').cloudflare,
    ).toBe(true);
  });

  test("the login form is on anonymous pages only", () => {
    expect(hasLoginForm(fixture("episode_oneepiece_1_anonymous.html"))).toBe(true);
    expect(hasLoginForm(fixture("episode_oneepiece_1_logged_in.html"))).toBe(false);
  });
});
