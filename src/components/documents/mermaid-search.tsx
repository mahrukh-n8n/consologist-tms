"use client";

import { useId, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  filterMermaidSearch,
  type MermaidSearchItem,
} from "@/lib/documents/mermaid-search";

const TYPE_LABELS: Record<MermaidSearchItem["type"], string> = {
  node: "Node",
  group: "Group",
  edge: "Connection",
};

export function MermaidSearchBar({
  items,
  onSelect,
  onClose,
}: {
  items: MermaidSearchItem[];
  onSelect: (item: MermaidSearchItem | null) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const results = useMemo(
    () => filterMermaidSearch(items, query),
    [items, query],
  );
  const activeIndex = results.findIndex((item) => item.key === activeKey);
  const currentIndex = activeIndex >= 0 ? activeIndex : results.length ? 0 : -1;

  function changeQuery(value: string) {
    setQuery(value);
    const matches = filterMermaidSearch(items, value);
    const first = matches[0] ?? null;
    setActiveKey(first?.key ?? null);
    onSelect(first);
  }

  function choose(index: number) {
    if (!results.length) return;
    const next =
      results[((index % results.length) + results.length) % results.length]!;
    setActiveKey(next.key);
    onSelect(next);
  }

  function close() {
    setActiveKey(null);
    onSelect(null);
    onClose();
  }

  return (
    <div
      role="search"
      aria-label="Find text in diagram"
      className="absolute right-2 top-2 z-30 w-[min(24rem,calc(100%-1rem))] rounded-xl border-2 border-ink bg-card p-2 text-foreground shadow-[3px_3px_0_var(--ink)]"
    >
      <div className="flex items-center gap-1">
        <Search className="ml-1 size-4 shrink-0 text-muted-foreground" />
        <Input
          id={`${id}-query`}
          type="search"
          compact
          autoFocus
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              choose(currentIndex + (event.shiftKey ? -1 : 1));
            } else if (event.key === "Escape") {
              event.preventDefault();
              close();
            }
          }}
          aria-label="Find text in diagram"
          placeholder="Find text in nodes, groups or connections"
          className="min-w-0 flex-1"
        />
        <span
          className="shrink-0 text-xs tabular-nums text-muted-foreground"
          aria-live="polite"
        >
          {results.length ? `${currentIndex + 1}/${results.length}` : "0/0"}
        </span>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={results.length < 2}
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          onClick={() => choose(currentIndex - 1)}
        >
          <ChevronUp />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={results.length < 2}
          aria-label="Next match"
          title="Next match (Enter)"
          onClick={() => choose(currentIndex + 1)}
        >
          <ChevronDown />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Close find"
          title="Close find"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {query.trim() ? (
        <div className="mt-2 max-h-52 overflow-auto">
          {results.length ? (
            <ul className="space-y-1">
              {results.map((item, index) => {
                const selected = index === currentIndex;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm ${
                        selected
                          ? "bg-accent text-accent-foreground"
                          : "hover:bg-muted"
                      }`}
                      aria-current={selected ? "true" : undefined}
                      onClick={() => choose(index)}
                    >
                      <span className="chip chip-paper shrink-0 text-[10px]">
                        {TYPE_LABELS[item.type]}
                      </span>
                      <span className="min-w-0 whitespace-pre-wrap break-words">
                        {item.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-2 py-1 text-sm text-muted-foreground">
              No matching nodes, groups or connections.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
