import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SignUpForm } from "./sign-up-form";

const render = (status: "idle" | "error", message = ""): string => renderToStaticMarkup(<SignUpForm state={{ status, message }} action={() => undefined} pending={false} />);

describe("SignUpForm", () => {
  it("asks for name, e-mail and a password of at least 12 characters, without autofilling an old password", () => {
    const html = render("idle");
    expect(html).toContain('name="name"');
    expect(html).toContain('name="email"');
    expect(html).toMatch(/name="password"[^>]*autoComplete="new-password"|autoComplete="new-password"[^>]*name="password"/i);
    expect(html).toContain('minLength="12"');
    expect(html).not.toContain('role="alert"');
  });

  it("shows a validation message", () => {
    expect(render("error", "E-mail inválido.")).toContain('<p role="alert" class="text-xs text-[var(--text-error)]">E-mail inválido.</p>');
  });
});
