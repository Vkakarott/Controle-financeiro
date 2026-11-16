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
});
