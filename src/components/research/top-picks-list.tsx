import type { ReactNode } from "react";

const previewCount = 3;

export function TopPicksList({ children }: { children: ReactNode[] }) {
  return (
    <>
      <ol className="radar-list">{children.slice(0, previewCount)}</ol>
      {children.length > previewCount && (
        <details className="group">
          <summary className="mx-5 cursor-pointer border-t py-3 text-xs font-medium text-primary">
            <span className="group-open:hidden">Show more</span>
            <span className="hidden group-open:inline">Show less</span>
          </summary>
          <ol className="radar-list" start={previewCount + 1}>{children.slice(previewCount)}</ol>
        </details>
      )}
    </>
  );
}
