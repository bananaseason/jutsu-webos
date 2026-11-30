import { describe, expect, test } from "vitest";
import {
  GatedError,
  LoginRequiredError,
  NotFoundError,
  SiteError,
  SiteParseError,
} from "../../../service/src/site";

describe("typed errors", () => {
  test("codes match the shared ErrorCode", () => {
    expect(new SiteParseError("x").code).toBe("parse");
    expect(new LoginRequiredError("x").code).toBe("login_required");
    expect(new GatedError("x").code).toBe("gated");
    expect(new NotFoundError("x").code).toBe("not_found");
  });
  test("instanceof works and the name is the class name", () => {
    const e = new GatedError("only placeholders");
    expect(e).toBeInstanceOf(GatedError);
    expect(e).toBeInstanceOf(SiteError);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(SiteParseError);
    expect(e.name).toBe("GatedError");
    expect(e.message).toBe("only placeholders");
  });
});
