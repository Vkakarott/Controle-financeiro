import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Disclosure } from "./disclosure";

describe("Disclosure", () => {
  it("gives screen readers the item name next to the visible label", () => {
    const html = renderToStaticMarkup(createElement(Disclosure, { label: "Ações", itemName: "Wi-Fi", children: "conteúdo" }));
    const summary = html.match(/<summary[^>]*>(.*?)<\/summary>/)?.[1] ?? "";
    expect(summary.replace(/<!-- -->/g, "")).toBe('Ações<span class="sr-only"> de Wi-Fi</span>');
  });

  it("renders only the label when there is no item", () => {
    const html = renderToStaticMarkup(createElement(Disclosure, { label: "+ Nova despesa", children: "conteúdo" }));
    expect(html).not.toContain("sr-only");
  });
});
