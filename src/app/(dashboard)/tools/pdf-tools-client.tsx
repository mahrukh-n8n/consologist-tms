"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  Eye,
  FileCog,
  Loader2,
  Play,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Textarea } from "@/components/ui/textarea";
import { notify } from "@/lib/notifications/client";
import type {
  PdfToolCategory,
  PdfToolDefinition,
  PdfToolField,
  PdfToolInputSpec,
} from "@/lib/tools/pdf/catalog";
import type { ToolRunView } from "@/lib/tools/pdf/query";
import {
  deleteToolRunAction,
  runPdfToolAction,
  type ToolActionState,
} from "./actions";

const INITIAL_RUN_STATE: ToolActionState = { success: false };
const INITIAL_DELETE_STATE: ToolActionState = { success: false };
const DEFAULT_DELETE_REASON = "Deleted from PDF Tools history";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function inputAccept(spec: PdfToolInputSpec): string | undefined {
  if (spec.kind === "pdf" || spec.kind === "pdfs") return "application/pdf,.pdf";
  if (spec.kind === "image") return "image/png,image/jpeg,.png,.jpg,.jpeg";
  return undefined;
}

export function PdfToolsClient({
  groups,
  historyByTool,
}: {
  groups: { category: PdfToolCategory; tools: PdfToolDefinition[] }[];
  historyByTool: Record<string, ToolRunView[]>;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedTool = useMemo(() => {
    if (!selectedKey) return null;
    for (const group of groups) {
      const match = group.tools.find((tool) => tool.key === selectedKey);
      if (match) return match;
    }
    return null;
  }, [groups, selectedKey]);

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <Card key={group.category}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileCog className="size-5 text-primary" />
              {group.category}
            </CardTitle>
            <CardDescription>
              {group.tools.length} tool{group.tools.length === 1 ? "" : "s"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {group.tools.map((tool) => {
                const runs = historyByTool[tool.key] ?? [];
                const lastRun = runs[0];
                return (
                  <button
                    key={tool.key}
                    type="button"
                    onClick={() => setSelectedKey(tool.key)}
                    className="flex h-full flex-col gap-2 rounded-xl border-2 border-ink bg-card p-4 text-left shadow-[2px_2px_0_var(--ink)] transition-transform hover:-translate-y-0.5"
                  >
                    <span className="font-heading text-base font-extrabold uppercase leading-tight tracking-tight">
                      {tool.name}
                    </span>
                    <span className="text-sm text-muted-foreground">{tool.summary}</span>
                    <span className="mt-auto flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                      <Badge variant="outline">{runs.length} run{runs.length === 1 ? "" : "s"}</Badge>
                      {lastRun && (
                        <Badge variant={lastRun.status === "SUCCESS" ? "secondary" : "destructive"}>
                          Last: {lastRun.status === "SUCCESS" ? "Success" : "Failed"}
                        </Badge>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ))}

      <Dialog
        open={selectedTool !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedKey(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl lg:max-w-5xl">
          {selectedTool && (
            <ToolPanel
              tool={selectedTool}
              runs={historyByTool[selectedTool.key] ?? []}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ToolPanel({ tool, runs }: { tool: PdfToolDefinition; runs: ToolRunView[] }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(runPdfToolAction, INITIAL_RUN_STATE);
  const [selectValues, setSelectValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of tool.fields) {
      if (field.type === "select") initial[field.name] = String(field.defaultValue ?? field.options?.[0]?.value ?? "");
    }
    return initial;
  });
  const [previewChoice, setPreviewChoice] = useState<{
    runId: number | null;
    outputId: number | null;
  } | null>(null);
  const [inputPreviewUrl, setInputPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (state.error) {
      notify.error("PDF operation failed", state.error, `pdf-run-${tool.key}`);
    } else if (state.awaitingApproval) {
      notify.info(
        "Submitted for approval",
        "A reviewer must approve this PDF run before it appears in history.",
        `pdf-run-${tool.key}`,
      );
      router.refresh();
    } else if (state.success && state.runId) {
      notify.success(
        "PDF ready",
        state.outputs?.length
          ? `${state.outputs.length} output file${state.outputs.length === 1 ? "" : "s"} saved to history.`
          : "Saved to history.",
        `pdf-run-${tool.key}`,
      );
      router.refresh();
    }
  }, [state, router, tool.key]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  function setInputPreview(file: File | undefined, spec: PdfToolInputSpec) {
    if (!file) return;
    if (spec.kind !== "pdf" && spec.kind !== "pdfs") return;
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    setInputPreviewUrl(url);
  }

  const runOutputs = state.outputs ?? [];
  const currentRunId = state.runId ?? null;
  const previewOutputId =
    previewChoice && previewChoice.runId === currentRunId
      ? previewChoice.outputId
      : runOutputs[0]?.id ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <FileCog className="size-5 text-primary" /> {tool.name}
        </DialogTitle>
        <DialogDescription>{tool.description}</DialogDescription>
      </DialogHeader>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form action={formAction} className="min-w-0 space-y-4">
          <input type="hidden" name="toolKey" value={tool.key} />

          <div className="space-y-3 rounded-lg border-2 border-ink bg-muted/30 p-3">
            <p className="text-sm font-extrabold uppercase tracking-tight">Input files</p>
            {tool.inputs.map((spec) => (
              <div key={spec.name} className="space-y-1">
                <Label htmlFor={`${tool.key}-${spec.name}`}>{spec.label}</Label>
                <Input
                  id={`${tool.key}-${spec.name}`}
                  name={`input.${spec.name}`}
                  type="file"
                  accept={inputAccept(spec)}
                  multiple={spec.multiple}
                  required={spec.required}
                  onChange={(event) => setInputPreview(event.target.files?.[0], spec)}
                />
                {spec.help && <p className="text-xs text-muted-foreground">{spec.help}</p>}
              </div>
            ))}
            {inputPreviewUrl && (
              <details className="rounded-md border border-ink/20 bg-background p-2">
                <summary className="cursor-pointer text-sm font-semibold">
                  Preview selected PDF
                </summary>
                <iframe
                  title="Selected PDF preview"
                  src={inputPreviewUrl}
                  className="mt-2 h-64 w-full rounded border"
                />
              </details>
            )}
          </div>

          {tool.fields.length > 0 && (
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              {tool.fields.map((field) => (
                <FieldControl
                  key={field.name}
                  field={field}
                  toolKey={tool.key}
                  value={selectValues[field.name] ?? ""}
                  onSelect={(value) =>
                    setSelectValues((current) => ({ ...current, [field.name]: value }))
                  }
                />
              ))}
            </div>
          )}

          <Button type="submit" disabled={pending} className="w-full sm:w-auto">
            {pending ? (
              <>
                <Loader2 className="animate-spin" /> Running…
              </>
            ) : (
              <>
                <Play /> Run {tool.name}
              </>
            )}
          </Button>
        </form>

        <div className="min-w-0 space-y-4">
          <div className="space-y-2 rounded-lg border-2 border-ink bg-muted/30 p-3">
            <p className="text-sm font-extrabold uppercase tracking-tight">This run&apos;s output</p>
            {runOutputs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Run the tool to generate output files. Successful outputs also appear in the
                history below.
              </p>
            ) : (
              <ul className="space-y-2">
                {runOutputs.map((output) => (
                  <li
                    key={output.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ink/20 bg-background p-2 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      {output.fileName} · {formatSize(output.size)}
                    </span>
                    <span className="flex shrink-0 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setPreviewChoice({ runId: currentRunId, outputId: output.id })
                        }
                      >
                        <Eye /> Preview
                      </Button>
                      <Button asChild variant="outline" size="sm">
                        <a href={`/api/tools/outputs/${output.id}?download=1`}>
                          <Download /> Download
                        </a>
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {previewOutputId !== null && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">Output preview</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setPreviewChoice({ runId: currentRunId, outputId: null })
                    }
                  >
                    Close preview
                  </Button>
                </div>
                <iframe
                  key={previewOutputId}
                  title="PDF output preview"
                  src={`/api/tools/outputs/${previewOutputId}#page=1`}
                  className="h-80 w-full rounded border"
                />
              </div>
            )}
          </div>

          <ToolHistory
            tool={tool}
            runs={runs}
            onPreview={(id) => setPreviewChoice({ runId: currentRunId, outputId: id })}
          />
        </div>
      </div>
    </div>
  );
}

function FieldControl({
  field,
  toolKey,
  value,
  onSelect,
}: {
  field: PdfToolField;
  toolKey: string;
  value: string;
  onSelect: (value: string) => void;
}) {
  const id = `${toolKey}-${field.name}`;
  const span = field.type === "textarea" ? "sm:col-span-2" : "";
  const help = field.help ? (
    <p className="text-xs text-muted-foreground">{field.help}</p>
  ) : null;

  if (field.type === "checkbox") {
    return (
      <div className={`flex min-w-0 items-start gap-2 pt-1 ${span}`}>
        <input
          id={id}
          name={`param.${field.name}`}
          type="checkbox"
          value="true"
          defaultChecked={field.defaultValue === true}
          className="mt-1 size-4 accent-[var(--primary)]"
        />
        <div className="min-w-0">
          <Label htmlFor={id} className="normal-case tracking-normal text-sm">
            {field.label}
          </Label>
          {help}
        </div>
      </div>
    );
  }

  if (field.type === "select") {
    return (
      <div className={`min-w-0 space-y-1 ${span}`}>
        <Label htmlFor={id}>{field.label}</Label>
        <SearchableSelect
          id={id}
          noClear={field.required}
          value={value}
          onChange={onSelect}
          options={(field.options ?? []).map((option) => ({
            value: option.value,
            label: option.label,
          }))}
        />
        <input type="hidden" name={`param.${field.name}`} value={value} />
        {help}
      </div>
    );
  }

  if (field.type === "textarea") {
    return (
      <div className={`min-w-0 space-y-1 ${span}`}>
        <Label htmlFor={id}>{field.label}</Label>
        <Textarea
          id={id}
          name={`param.${field.name}`}
          required={field.required}
          defaultValue={String(field.defaultValue ?? "")}
          placeholder={field.placeholder}
          rows={3}
        />
        {help}
      </div>
    );
  }

  return (
    <div className={`min-w-0 space-y-1 ${span}`}>
      <Label htmlFor={id}>{field.label}</Label>
      <Input
        id={id}
        name={`param.${field.name}`}
        type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "color" ? "color" : "text"}
        required={field.required}
        defaultValue={String(field.defaultValue ?? "")}
        placeholder={field.placeholder}
        min={field.min}
        max={field.max}
        step={field.step ?? (field.type === "number" ? "any" : undefined)}
        className={field.type === "color" ? "h-10 cursor-pointer p-1" : undefined}
      />
      {help}
    </div>
  );
}

function ToolHistory({
  tool,
  runs,
  onPreview,
}: {
  tool: PdfToolDefinition;
  runs: ToolRunView[];
  onPreview: (outputId: number) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border-2 border-ink bg-muted/30 p-3">
      <p className="text-sm font-extrabold uppercase tracking-tight">
        {tool.name} history ({runs.length})
      </p>
      {runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No runs yet for this tool.</p>
      ) : (
        <ul className="space-y-2">
          {runs.map((run) => (
            <HistoryItem key={run.id} run={run} onPreview={onPreview} />
          ))}
        </ul>
      )}
    </div>
  );
}

function HistoryItem({
  run,
  onPreview,
}: {
  run: ToolRunView;
  onPreview: (outputId: number) => void;
}) {
  const params = Object.entries(run.params).filter(([, value]) => value !== "" && value !== false);
  return (
    <li className="space-y-2 rounded-md border border-ink/20 bg-background p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={run.status === "SUCCESS" ? "secondary" : "destructive"}>
          {run.status === "SUCCESS" ? "Success" : "Failed"}
        </Badge>
        <span className="text-xs text-muted-foreground">{formatDate(run.createdAt)}</span>
        {run.createdByName && (
          <span className="text-xs text-muted-foreground">· {run.createdByName}</span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Inputs:{" "}
        {run.inputFiles.length
          ? run.inputFiles.map((f) => `${f.name} (${formatSize(f.size)})`).join(", ")
          : "none"}
      </p>
      {params.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Options: {params.map(([key, value]) => `${key}=${String(value)}`).join(", ")}
        </p>
      )}
      {run.errorMessage && (
        <p className="rounded bg-destructive/10 p-2 text-xs text-destructive">{run.errorMessage}</p>
      )}
      {run.outputs.length > 0 && (
        <ul className="space-y-1">
          {run.outputs.map((output) => (
            <li key={output.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words text-xs">
                {output.fileName} · {formatSize(output.size)}
              </span>
              <span className="flex shrink-0 gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onPreview(output.id)}
                >
                  <Eye /> Preview
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <a href={`/api/tools/outputs/${output.id}?download=1`}>
                    <Download /> Download
                  </a>
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <DeleteRunControl run={run} />
    </li>
  );
}

function DeleteRunControl({ run }: { run: ToolRunView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(deleteToolRunAction, INITIAL_DELETE_STATE);

  useEffect(() => {
    if (state.error) {
      notify.error("Delete failed", state.error, `pdf-delete-${run.id}`);
    } else if (state.success) {
      notify.success("Run deleted", "Deletion was recorded in the audit log.", `pdf-delete-${run.id}`);
      router.refresh();
    }
  }, [state, router, run.id]);

  if (!open) {
    return (
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Trash2 /> Delete run
      </Button>
    );
  }

  return (
    <form action={formAction} className="space-y-2 rounded-md border border-destructive/40 p-2">
      <input type="hidden" name="runId" value={run.id} />
      <Label htmlFor={`delete-reason-${run.id}`}>Deletion reason</Label>
      <Input
        id={`delete-reason-${run.id}`}
        name="reason"
        defaultValue={DEFAULT_DELETE_REASON}
        required
        maxLength={500}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" size="sm" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Trash2 />} Confirm delete
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
