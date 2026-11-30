import { describe, expect, it } from "vitest";
import {
  decodeBody,
  decodeCp1251,
  encodeCp1251,
  encodeForm,
  percentEncodeCp1251,
} from "../../../service/src/net/cp1251";

describe("cp1251", () => {
  const all = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя№«»—…";

  it("round-trips Cyrillic including Ё/ё", () => {
    expect(decodeCp1251(encodeCp1251(all))).toBe(all);
    expect(Array.from(encodeCp1251("Ёё"))).toEqual([0xa8, 0xb8]);
  });

  it("round-trips every byte value", () => {
    const bytes: number[] = [];
    for (let i = 0; i < 256; i++) bytes.push(i);
    const buf = Buffer.from(bytes);
    expect(Array.from(encodeCp1251(decodeCp1251(buf)))).toEqual(bytes);
  });

  it("percent-encodes in cp1251", () => {
    expect(percentEncodeCp1251("наруто")).toBe("%ED%E0%F0%F3%F2%EE");
    expect(percentEncodeCp1251("a b&c=d")).toBe("a+b%26c%3Dd");
    expect(percentEncodeCp1251("Ё")).toBe("%A8");
  });

  it("turns characters outside windows-1251 into numeric references", () => {
    expect(decodeCp1251(encodeCp1251("a😀"))).toBe("a&#128512;");
  });

  it("encodes whole forms", () => {
    expect(encodeForm({ login_name: "дима", login: "submit" })).toBe("login_name=%E4%E8%EC%E0&login=submit");
  });

  it("decodes bodies: cp1251 by default, utf-8 when the header says so", () => {
    const cp = encodeCp1251("Привет");
    expect(decodeBody(cp)).toBe("Привет");
    expect(decodeBody(cp, "text/html; charset=windows-1251")).toBe("Привет");
    expect(decodeBody(Buffer.from("Привет", "utf8"), "text/html; charset=UTF-8")).toBe("Привет");
  });
});
