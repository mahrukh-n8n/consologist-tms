export function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <div className="space-y-2 wrap-anywhere">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">{note}</p>
    </div>
  );
}
