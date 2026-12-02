import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { TopPicksList } from "@/components/research/top-picks-list";

function renderPicks(count: number) {
  const children = Array.from({ length: count }, (_, i) => createElement("li", { key: i }, `Pick ${i + 1}`));
  return renderToStaticMarkup(createElement(TopPicksList, null, children));
}

it("keeps the first three ranks outside the closed disclosure and all remaining ranks inside", () => {
  const [preview, more] = renderPicks(15).split('<details class="group">');
  expect(preview).toBe('<ol class="radar-list"><li>Pick 1</li><li>Pick 2</li><li>Pick 3</li></ol>');
  expect(more).toContain("Show more");
  expect(more).toContain("Show less");
  expect(more).toContain('<ol class="radar-list" start="4"><li>Pick 4</li>');
  expect(more).toContain("<li>Pick 15</li>");
  expect(more.match(/<li>/g)).toHaveLength(12);
});

it("does not show an expansion control when all picks fit in the preview", () => {
  expect(renderPicks(3)).not.toContain("<details");
});
