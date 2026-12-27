import Link from "next/link";
import { PowerOff } from "lucide-react";
import { getModule, type ModuleId } from "@/lib/modules";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";

/** Shown instead of a module's page while the module is turned off. Data is kept. */
export function ModuleOff({ id }: { id: ModuleId }) {
  const m = getModule(id);
  return (
    <div className="mx-auto max-w-lg pt-16">
      <EmptyState
        icon={<PowerOff />}
        title={`${m.name} is turned off`}
        description="Your data in this module is kept. Turn it back on in Settings → Modules to use it again."
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/settings#modules">Open module settings</Link>
          </Button>
        }
      />
    </div>
  );
}
