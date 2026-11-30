import { describe, expect, test } from "vitest";
import {
  base64DecodeUtf8,
  base64ToBytes,
  clean,
  decodeEntities,
  stripTags,
} from "../../../service/src/site/text";

describe("decodeEntities", () => {
  test("named entities of the site", () => {
    expect(
      decodeEntities(
        "&amp; &lt;b&gt; &quot;x&quot; &#39;y&#39; &laquo;z&raquo; a&nbsp;b &mdash; &ndash; &hellip;",
      ),
    ).toBe("& <b> \"x\" 'y' «z» a b — – …");
  });
  test("numeric entities, decimal and hex, astral too", () => {
    expect(decodeEntities("&#1040;&#x41;&#x1F600;")).toBe("АA\u{1f600}");
  });
  test("unknown or broken entities stay", () => {
    expect(decodeEntities("&bogus; &#xZZ; &#0; &amp")).toBe("&bogus; &#xZZ; &#0; &amp");
  });
  test("double escaping is decoded once", () => {
    expect(decodeEntities("&amp;amp;")).toBe("&amp;");
  });
});

describe("clean / stripTags", () => {
  test("collapses whitespace, unescapes, trims", () => {
    expect(clean("  Ван\n\t Пис&nbsp;&amp;  Ко \r\n")).toBe("Ван Пис & Ко");
  });
  test("stripTags", () => {
    expect(stripTags("a<b>b</b><br/>c")).toBe("abc");
  });
});

describe("base64", () => {
  test("ascii and utf-8", () => {
    expect(base64DecodeUtf8("aGVsbG8=")).toBe("hello");
    expect(base64DecodeUtf8("aGVsbG8")).toBe("hello"); // lenient about missing padding
    expect(base64DecodeUtf8("0J/RgNC40LLQtdGC")).toBe("Привет");
    expect(base64DecodeUtf8("8J+YgA==")).toBe("\u{1f600}");
  });
  test("invalid input", () => {
    expect(base64DecodeUtf8("!!!")).toBeNull();
    expect(base64ToBytes("A")).toBeNull(); // impossible length
  });
  test("malformed utf-8 becomes U+FFFD", () => {
    expect(base64DecodeUtf8("/w==")).toBe("�"); // 0xFF
    expect(base64DecodeUtf8("wA==")).toBe("�"); // lone lead byte
    expect(base64DecodeUtf8("YcA=")).toBe("a�");
  });
});
