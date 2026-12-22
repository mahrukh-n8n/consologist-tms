"use client";

import {MermaidItems, type ItemControls} from "./mermaid-items";
import { MermaidFocus } from "./mermaid-focus";
import { useEffect, useState } from "react";
import { MAX_DIAGRAM_EDGES } from "@/lib/documents/diagrams";
import {
  Controls,
  ReactFlow,
  useReactFlow,
  useViewportStore,
} from "@xyflow/react";
import {
  MAX_MERMAID_SOURCE,
  mermaidLayout,
  withMermaidLayout,
  type MermaidFlow,
} from "@/lib/documents/mermaid-flow";

// Mermaid configuration is global. Keep initialization and rendering together
// even when one document contains diagrams with different themes.
let queue = Promise.resolve();
let sequence = 0;

type MermaidApi = typeof import("mermaid")["default"];

// The ELK renderer ships as a separate Mermaid package. Load it on demand and
// fall back to Dagre if it is unavailable, so a diagram always renders.
let elkLoader: Promise<boolean> | undefined;
function registerElk(mermaid: MermaidApi): Promise<boolean> {
  elkLoader ??= import("@mermaid-js/layout-elk")
    .then(({ default: elkLayouts }) => {
      mermaid.registerLayoutLoaders(elkLayouts);
      return true;
    })
    .catch((error: unknown) => {
      console.warn("ELK layout unavailable, using Dagre", error);
      return false;
    });
  return elkLoader;
}

// The ELK renderer stringifies its graph for a debug log. Graph nodes can hold
// DOM elements, which are circular in React apps; keep that log harmless.
async function renderSvg(
  mermaid: MermaidApi,
  id: string,
  source: string,
  host: HTMLElement,
) {
  const nativeStringify = JSON.stringify;
  JSON.stringify = ((value: unknown, ...rest: unknown[]) => {
    try {
      return nativeStringify(value, ...(rest as []));
    } catch {
      return '""';
    }
  }) as typeof JSON.stringify;
  try {
    return await mermaid.render(id, source, host);
  } finally {
    JSON.stringify = nativeStringify;
  }
}
const fit = { padding: 0.12, maxZoom: 1 };

// Mermaid puts independent nodes in one strip. At fit zoom a large strip
// can be less than one pixel high. Keep the original SVG labels and IDs.
function wrapIndependentNodes(root: SVGSVGElement) {
  if (!root.classList.contains("flowchart") || root.querySelector(".flowchart-link, .cluster")) return;
  const nodes = Array.from(root.querySelectorAll("g.node"));
  if (nodes.length <= 100) return;
  let width = 0, height = 0;
  for (const node of nodes) {
    const rect = node.querySelector<SVGRectElement>(":scope > rect.label-container");
    if (!rect) return;
    width = Math.max(width, rect.width.baseVal.value + 32);
    height = Math.max(height, rect.height.baseVal.value + 32);
  }
  const columns = Math.ceil(Math.sqrt(nodes.length * 1.6 * height / width));
  nodes.forEach((node, index) => {
    const x = (index % columns + 0.5) * width;
    const y = (Math.floor(index / columns) + 0.5) * height;
    node.setAttribute("transform", `translate(${x}, ${y})`);
  });
  root.setAttribute("viewBox", `0 0 ${columns * width} ${Math.ceil(nodes.length / columns) * height}`);
  root.style.maxWidth = "none";
}

function FitOnResize() {
  const { fitView } = useReactFlow();
  const width = useViewportStore((s) => s.width);
  const height = useViewportStore((s) => s.height);
  useEffect(() => {
    if (width && height) void fitView(fit);
  }, [width, height, fitView]);
  return null;
}

type Diagram = { source:string; theme:string; items?:ItemControls;url: string; width: number; height: number };
const nodeTypes = {
  chart: ({ data }: { data: Diagram }) => data.items ? <MermaidItems {...data} controls={data.items}/> : (
    // Isolate SVG styles and IDs from document prose and other diagrams.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      draggable={false}
      src={data.url}
      width={data.width}
      height={data.height}
      alt="Mermaid diagram"
    />
  ),
};

export default function MermaidPreview({
  flow,items,onPaneClick,
}: {
  onPaneClick?: () => void;
  items?:ItemControls;
  flow: Pick<MermaidFlow, "source" | "theme">;
}) {
  const result = useMermaidImage(flow);
  return <PreviewImage result={result} items={items} onPaneClick={onPaneClick} />;
}

export function useMermaidImage(flow?: Pick<MermaidFlow, "source" | "theme">) {
  const { source, theme = "default" } = flow ?? {};
  const [result, setResult] = useState<Diagram | { source: string; theme: string; error: string }>();
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      queue = queue
        .then(async () => {
          if (cancelled) return;
          const { default: mermaid } = await import("mermaid");
          if (cancelled) return;
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            suppressErrorRendering: true,
            theme,
            maxTextSize: MAX_MERMAID_SOURCE,
            maxEdges: MAX_DIAGRAM_EDGES,
          });
          const host = document.createElement("div");
          host.style.cssText =
            "position:fixed;inset:0;visibility:hidden;pointer-events:none";
          document.body.append(host);
          try {
            const wantsElk = mermaidLayout(source) === "elk";
            const elkReady = wantsElk ? await registerElk(mermaid) : false;
            let renderSource =
              wantsElk && !elkReady
                ? withMermaidLayout(source, "dagre")
                : source;
            let svg: string;
            try {
              svg = (
                await renderSvg(
                  mermaid,
                  `tmsMermaid${++sequence}`,
                  renderSource,
                  host,
                )
              ).svg;
            } catch (error) {
              if (!wantsElk || renderSource !== source) throw error;
              console.warn("ELK render failed, retrying with Dagre", error);
              renderSource = withMermaidLayout(source, "dagre");
              svg = (
                await renderSvg(
                  mermaid,
                  `tmsMermaid${++sequence}`,
                  renderSource,
                  host,
                )
              ).svg;
            }
            // Mermaid returns HTML-compatible SVG (e.g. <br> in multiline labels).
            // Serialize it as XML before handing it to the SVG image decoder.
            const root = new DOMParser()
              .parseFromString(svg, "text/html")
              .querySelector("svg");
            if (!(root instanceof SVGSVGElement))
              throw new Error("Invalid SVG");
            // Some renderers (notably info) only supply percentage dimensions.
            if (!root.hasAttribute("viewBox")) {
              const width =
                parseFloat(root.style.maxWidth) ||
                root.width.baseVal.valueInSpecifiedUnits;
              const height = root.height.baseVal.valueInSpecifiedUnits || 100;
              root.setAttribute("viewBox", `0 0 ${width} ${height}`);
            }
            wrapIndependentNodes(root);
            const { width, height } = root.viewBox.baseVal;
            if (!(width > 0 && height > 0))
              throw new Error("Missing diagram bounds");
            // An <img> SVG with width="100%" has a 300x150 intrinsic size, so the
            // browser rasterizes it small and upscales it. Pin the real size.
            root.setAttribute("width", String(width));
            root.setAttribute("height", String(height));
            root.style.removeProperty("max-width");
            if (!cancelled)
              setResult({
                source, theme, width,
                height,
                url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`,
              });
          } finally {
            host.remove();
          }
        })
        .catch((error: unknown) => {
          console.error("Mermaid render failed", error);
          if (!cancelled)
            setResult({ source, theme, error: "Mermaid could not render this diagram. Check the source syntax." });
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, theme]);
  if (!source || result?.source !== source || result.theme !== theme) return undefined;
  return "error" in result ? result.error : result;
}

export function PreviewImage({result,items,onPaneClick}:{result:Diagram|string|undefined;items?:ItemControls;onPaneClick?:()=>void}) {
  if (!result || typeof result === "string")
    return (
      <div className="p-4 text-sm" role={result ? "alert" : "status"}>
        {result || "Rendering Mermaid…"}
      </div>
    );
  return (
    <ReactFlow

      onPaneClick={onPaneClick}
      proOptions={{ hideAttribution: true }}
      style={{ background: result.theme === "dark" ? "#1f2020" : "white" }}
      nodes={[
        {
          id: "preview",
          type: "chart",
          position: { x: 0, y: 0 },
          width: result.width,
          height: result.height,
          data: {...result,items},
        },
      ]}
      nodeTypes={nodeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      nodesFocusable={false}
      elementsSelectable={false}
      zoomOnScroll={false}
      minZoom={0.001}
      maxZoom={4}
      fitView
      fitViewOptions={fit}
    >
      <FitOnResize />
      {items && <MermaidFocus diagramKey={items.diagramKey} items />}
      <Controls showInteractive={false} fitViewOptions={fit} />
    </ReactFlow>
  );
}
