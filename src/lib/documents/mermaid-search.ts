import { decodeMermaidLabel, type MermaidFlow } from "./mermaid-flow";

export type MermaidSearchItem = {
  key: string;
  id: string;
  type: "node" | "group" | "edge";
  label: string;
};

function normalize(text: string) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function mermaidSearchItems(
  flow: Pick<MermaidFlow, "nodes" | "groups" | "edges">,
): MermaidSearchItem[] {
  const groups = flow.groups ?? [];
  const labels = new Map<string, string>();
  for (const group of groups) labels.set(group.id, decodeMermaidLabel(group.label));
  for (const node of flow.nodes)
    labels.set(node.id, decodeMermaidLabel(node.data.label));
  return [
    ...flow.nodes.map((node) => ({
      key: `node:${node.id}`,
      id: node.id,
      type: "node" as const,
      label: decodeMermaidLabel(node.data.label),
    })),
    ...groups.map((group) => ({
      key: `group:${group.id}`,
      id: group.id,
      type: "group" as const,
      label: decodeMermaidLabel(group.label),
    })),
    ...flow.edges.map((edge) => ({
      key: `edge:${edge.id}`,
      id: edge.id,
      type: "edge" as const,
      label: edge.label
        ? decodeMermaidLabel(edge.label)
        : `${labels.get(edge.source) ?? edge.source} → ${labels.get(edge.target) ?? edge.target}`,
    })),
  ];
}

export function filterMermaidSearch(
  items: MermaidSearchItem[],
  query: string,
): MermaidSearchItem[] {
  const needle = normalize(query);
  if (!needle) return [];
  return items.filter((item) => normalize(item.label).includes(needle));
}
