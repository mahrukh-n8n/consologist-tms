import { requireCompany } from "@/lib/company/require-company";
import { prisma } from "@/lib/db";
import { listEvents } from "@/lib/calendar/service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EventCreateForm } from "./event-form";


export default async function CalendarPage() {
  const { company } = await requireCompany();
  const [projects, events] = await Promise.all([
    prisma.project.findMany({ where: { group: { companyId: company.id }, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    listEvents(prisma, company.id),
  ]);
  return (
    <div className="section-gap min-w-0 wrap-anywhere max-sm:gap-5!">
      <h1 className="page-title">Calendar</h1>
      <Card><CardHeader><CardTitle>New event</CardTitle></CardHeader><CardContent className="pt-4">
        {projects.length === 0 ? <p className="text-sm text-muted-foreground">Create a project first.</p> : (
          <EventCreateForm projects={projects} />
        )}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Upcoming ({events.length})</CardTitle></CardHeader><CardContent className="space-y-2 pt-4 text-sm">
        {events.length === 0 ? <p className="text-muted-foreground">No events.</p> : events.map((e) => (
          <div key={e.id} className="flex flex-col gap-1 rounded-xl border-2 border-ink bg-card p-2 shadow-[2px_2px_0_var(--ink)] sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span><strong>{e.title}</strong> · {e.project.name}</span>
            <span className="shrink-0 text-muted-foreground sm:text-xs">{e.startAt.toISOString().slice(0,16).replace("T"," ")}</span>
          </div>
        ))}
      </CardContent></Card>
    </div>
  );
}
