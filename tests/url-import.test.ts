import { describe, expect, it } from "vitest";
import { checkUrl, findRecipeJsonLd, guardedLookup, isPublicAddress, readableText } from "../src/server/extract/url";

describe("SSRF guard", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"])(
    "blocks %s",
    (ip) => expect(isPublicAddress(ip)).toBe(false),
  );
  it.each(["93.184.216.34", "1.1.1.1", "2606:4700::1111"])("allows %s", (ip) => expect(isPublicAddress(ip)).toBe(true));
  it("rejects non-http schemes, credentials, odd ports and private literals", () => {
    expect(() => checkUrl("file:///etc/passwd")).toThrow();
    expect(() => checkUrl("http://user:pw@example.com")).toThrow();
    expect(() => checkUrl("http://example.com:8080/x")).toThrow();
    expect(() => checkUrl("http://169.254.169.254/latest")).toThrow();
    expect(checkUrl("https://example.com/r").hostname).toBe("example.com");
  });
  it("blocks hostnames that resolve to private addresses at connect time", async () => {
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) => guardedLookup("localhost", {}, (e) => resolve(e)));
    expect(err?.code).toBe("EBLOCKED");
  });
});

describe("page parsing", () => {
  const html = `<html><head><title>Best Test Soup &amp; Bread</title>
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"x"},{"@type":["Recipe"],"name":"Test Soup","recipeIngredient":["1 cup test broth"],"recipeInstructions":[{"@type":"HowToStep","text":"Heat it."}],"publisher":{"name":"big"}}]}</script>
    <style>.a{}</style><script>var x=1</script></head><body><h1>Test Soup</h1><p>Hello&nbsp;there</p><ul><li>1 cup test broth</li></ul></body></html>`;
  it("finds schema.org Recipe JSON-LD inside @graph and keeps recipe fields only", () => {
    const r = findRecipeJsonLd(html)!;
    expect(r.name).toBe("Test Soup");
    expect(r.recipeIngredient).toEqual(["1 cup test broth"]);
    expect(r.publisher).toBeUndefined();
  });
  it("extracts readable text without scripts or styles", () => {
    const t = readableText(html);
    expect(t).toContain("Test Soup\nHello there\n1 cup test broth");
    expect(t).not.toContain("var x");
  });
});
