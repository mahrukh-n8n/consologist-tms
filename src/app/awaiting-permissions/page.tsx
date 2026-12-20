import { logoutAction } from "../(dashboard)/actions";
import { requireAuth } from "@/lib/auth/require-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function AwaitingPermissionsPage() {
  await requireAuth();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 p-4 sm:p-6 wrap-anywhere">
      <Card className="mt-[env(safe-area-inset-top)] w-full min-w-0 max-w-md">
        <CardHeader>
          <CardTitle>Awaiting permissions</CardTitle>
          <CardDescription>
            Your workspace membership exists, but no permission template has been assigned yet.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>Ask a workspace administrator to assign your permission template.</p>
          <form action={logoutAction}>
            <Button type="submit" variant="outline">Sign out</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
