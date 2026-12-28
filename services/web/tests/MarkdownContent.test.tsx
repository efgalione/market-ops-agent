import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownContent } from "../src/components/ai/markdown-content.tsx";

describe("MarkdownContent", () => {
  it("returns null for empty or whitespace-only content", () => {
    const { container } = render(<MarkdownContent content={"   \n  "} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders headings, lists, blockquotes, code, and tables responsively", () => {
    const markdown = [
      "# Resumen",
      "### Detalle",
      "",
      "> Dato verificado el 2026-12-27",
      "",
      "1. Primer paso con `search_price_evidence`",
      "2. Segundo paso con *énfasis* y ~~tachado~~",
      "",
      "---",
      "",
      "```json",
      '{"item": "Baldo"}',
      "```",
      "",
      "| Producto | Centro | Precio |",
      "| :--- | :---: | ---: |",
      "| Baldo | Disco | 196 |",
    ].join("\n");

    const { container } = render(<MarkdownContent content={markdown} />);

    expect(
      screen.getByRole("heading", { name: "Resumen" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Detalle" })
    ).toBeInTheDocument();
    expect(screen.getByText("search_price_evidence").tagName).toBe("CODE");
    expect(screen.getByText("énfasis").tagName).toBe("EM");
    expect(screen.getByText("tachado").tagName).toBe("DEL");
    expect(container.querySelector("blockquote")).toBeInTheDocument();
    expect(container.querySelector("hr")).toBeInTheDocument();
    expect(container.querySelector("pre")).toHaveTextContent('{"item": "Baldo"}');

    const tableWrapper = screen.getByRole("table").parentElement;
    expect(tableWrapper).toHaveClass("overflow-x-auto");
  });

  it("allows safe links and neutralizes unsafe protocols and raw HTML", () => {
    const markdown = [
      "Ver [fuente oficial](https://example.com/precios) y [ruta](/docs).",
      "No abrir [xss](javascript:alert(1)).",
      '<img src="x" onerror="alert(1)" />',
    ].join("\n");

    const { container } = render(<MarkdownContent content={markdown} />);

    const safeLink = screen.getByRole("link", { name: "fuente oficial" });
    expect(safeLink).toHaveAttribute("href", "https://example.com/precios");
    expect(safeLink).toHaveAttribute("rel", "noreferrer noopener");

    const relativeLink = screen.getByRole("link", { name: "ruta" });
    expect(relativeLink).toHaveAttribute("href", "/docs");

    expect(screen.queryByRole("link", { name: "xss" })).not.toBeInTheDocument();
    expect(container).toHaveTextContent("[xss](javascript:alert(1))");
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent('<img src="x" onerror="alert(1)" />');
  });
});
