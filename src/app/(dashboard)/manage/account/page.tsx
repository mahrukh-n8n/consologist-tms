import Link from "next/link";
import { requireCompany } from "@/lib/company/require-company";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { NotifyForm } from "@/components/ui/notify-form";
import { ProfileNameForm } from "./profile-name-form";
import { McpKeyForm } from "./key-form";
import {
  revokeMcpKeyAction,
  setMcpWritesAction,
  updateAlertPrefsAction,
} from "./actions";
import { MAX_PROFILE_NAME_LENGTH } from "@/lib/mutations/profile";
import { getAlertPreferences } from "@/lib/account/alert-preferences";

export default async function AccountPage() {
  const { user, company } = await requireCompany();
  const alertPrefs = await getAlertPreferences(prisma, user.id, company.id);
  const keys = await prisma.mcpApiKey.findMany({
    where: { userId: user.id, companyId: company.id },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="section-gap">
      <div>
        <h1 className="page-title">My Account</h1>
        <p className="text-sm text-muted-foreground">{user.email}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>
            Your name appears across all your workspaces.{" "}
            <Link
              prefetch={false}
              className="underline"
              href="/htmldocs/index.html#profile"
            >
              Profile help
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ProfileNameForm
            name={user.fullName}
            maxLength={MAX_PROFILE_NAME_LENGTH}
          />
          <p>
            <span className="text-muted-foreground">Workspace:</span>{" "}
            {company.name}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Email alerts</CardTitle>
          <CardDescription>
            Sent only for tasks assigned to you: due soon, overdue, comments,
            and mentions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={updateAlertPrefsAction} className="space-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="dueSoon"
                defaultChecked={alertPrefs.dueSoon}
              />
              Due soon (within 24 hours)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="overdue"
                defaultChecked={alertPrefs.overdue}
              />
              Overdue
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="comment"
                defaultChecked={alertPrefs.comment}
              />
              New comment on an assigned task
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="mention"
                defaultChecked={alertPrefs.mention}
              />
              Tagged/mentioned in a comment
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="digest"
                defaultChecked={alertPrefs.digest}
              />
              Daily diary (one email a day: overdue, due soon, assigned, mentions)
            </label>
            <Button type="submit" variant="outline" size="sm">
              Save alert preferences
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>MCP access</CardTitle>
          <CardDescription>
            API keys authenticate the MCP server over Streamable HTTP (
            <code>/api/mcp</code>) or stdio. New keys are read-only. Allow
            writes for an individual key to use your existing permissions and
            approvals.{" "}
            <Link
              prefetch={false}
              className="underline"
              href="/htmldocs/index.html#mcp-keys"
            >
              Key access help
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <McpKeyForm
            appUrl={process.env.APP_URL ?? ""}
            companyId={company.id}
          />

          {keys.length > 0 ? (
            <div className="space-y-2">
              {keys.map((key) => (
                <div
                  key={key.id}
                  className="flex items-center justify-between max-lg:flex-wrap max-lg:gap-2 rounded-xl border-2 border-ink bg-card p-2 shadow-[2px_2px_0_var(--ink)] text-sm"
                >
                  <span>
                    {key.label ?? "Unlabeled"} · …{key.keyPrefix} ·{" "}
                    {key.revokedAt
                      ? "Revoked"
                      : key.writesEnabled
                        ? "Writes enabled"
                        : "Read-only"}
                  </span>
                  {key.revokedAt ? null : (
                    <div className="flex flex-wrap items-center gap-2">
                      <NotifyForm
                        action={setMcpWritesAction}
                        fields={[
                          {
                            kind: "hidden",
                            name: "id",
                            defaultValue: String(key.id),
                          },
                          {
                            kind: "hidden",
                            name: "enabled",
                            defaultValue: String(!key.writesEnabled),
                          },
                        ]}
                        submitLabel={
                          key.writesEnabled ? "Disable writes" : "Allow writes"
                        }
                        successTitle="Key access saved"
                        errorTitle="Could not update key access"
                        actionId={`mcp-key-writes-${key.id}`}
                      />
                      <form action={revokeMcpKeyAction}>
                        <input type="hidden" name="id" value={key.id} />
                        <Button type="submit" variant="ghost" size="sm">
                          Revoke
                        </Button>
                      </form>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No API keys yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
