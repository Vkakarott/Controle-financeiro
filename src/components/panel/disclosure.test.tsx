import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Disclosure } from "./disclosure";

const summaryOf = (html: string): string => (html.match(/<summary[^>]*>(.*?)<\/summary>/)?.[1] ?? "").replace(/<!-- -->/g, "");

describe("Disclosure", () => {
  it("gives screen readers the item name next to the visible label", () => {
    const html = renderToStaticMarkup(
      <Disclosure label="Ações" itemName="Wi-Fi">
        conteúdo
      </Disclosure>,
    );
    expect(summaryOf(html)).toBe('Ações<span class="sr-only"> de Wi-Fi</span>');
  });

  it("renders only the label when there is no item", () => {
    const html = renderToStaticMarkup(<Disclosure label="+ Nova despesa">conteúdo</Disclosure>);
    expect(summaryOf(html)).toBe("+ Nova despesa");
  });

  it("opens the panel in the flow below md only when asked", () => {
    const inline = renderToStaticMarkup(<Disclosure label="Ações" align="right" inlineOnNarrow>x</Disclosure>);
    const floating = renderToStaticMarkup(<Disclosure label="Ações" align="right">x</Disclosure>);
    expect(inline).toContain("max-md:static");
    expect(floating).not.toContain("max-md:static");
    expect(floating).toContain("absolute right-0");
  });
});
