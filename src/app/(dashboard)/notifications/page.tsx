import { requireCompany } from "@/lib/company/require-company";
import { getPaginatedNotifications } from "@/lib/notifications/service";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NotifyForm } from "@/components/ui/notify-form";
import { markAllReadAction } from "./actions";

export default async function NotificationsPage() {
  const { user, company } = await requireCompany();
  const result = await getPaginatedNotifications(user.id, company.id, { page: 1, limit: 100 });
  return (
    <div className="section-gap min-w-0 wrap-anywhere max-sm:gap-5!">
      <h1 className="page-title">Notifications</h1>
      <NotifyForm className="flex flex-wrap items-end gap-3 max-sm:[&>button]:w-full max-lg:[&>button]:min-h-11" action={markAllReadAction} actionId="mark-all-read" submitLabel="Mark all read" successTitle="Notifications cleared" errorTitle="Could not mark read" fields={[]} />
      <Card><CardHeader><CardTitle>Items ({result.notifications.length})</CardTitle></CardHeader><CardContent className="space-y-2 pt-4 text-sm">
        {result.notifications.length === 0 ? <p className="text-muted-foreground">Nothing yet.</p> : result.notifications.map((n) => (
          <div key={n.id} className={`rounded-xl border-2 border-ink bg-card p-2 shadow-[2px_2px_0_var(--ink)] max-lg:space-y-1 ${n.isRead ? "lg:opacity-60" : ""}`}>
            <p className={n.isRead ? "font-medium" : "font-bold lg:font-medium"}>{n.title}</p>
            <p className="text-muted-foreground">{n.message}</p>
            <p className="text-xs text-muted-foreground">{n.createdAt.slice(0,16).replace("T"," ")}</p>
          </div>
        ))}
      </CardContent></Card>
    </div>
  );
}
