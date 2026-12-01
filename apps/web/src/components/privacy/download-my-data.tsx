import { Download04Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@pi-dash/design-system/components/ui/button";
import { log } from "evlog";
import { useState } from "react";
import { toast } from "sonner";

import { exportMyDataFn } from "@/functions/my-data";

function saveJson(value: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The access right (DPDP s.11): everything we hold, as one file. */
export function DownloadMyData() {
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      const data = await exportMyDataFn();
      saveJson(
        data,
        `proud-indian-my-data-${data.exportedAt.slice(0, 10)}.json`
      );
      toast.success("Your data is downloading");
    } catch (error) {
      log.error({
        action: "exportMyData",
        component: "DownloadMyData",
        error: error instanceof Error ? error.message : String(error),
      });
      toast.error("Couldn't prepare your data. Try again.");
    }
    setDownloading(false);
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <h3 className="text-sm font-medium">Your data</h3>
      <p className="text-muted-foreground text-sm">
        Download everything the dashboard holds about you, and who else handles
        it, as one file. To correct your details, edit your profile.
      </p>
      <Button
        disabled={downloading}
        onClick={download}
        type="button"
        variant="outline"
      >
        <HugeiconsIcon
          className="size-4"
          icon={Download04Icon}
          strokeWidth={2}
        />
        {downloading ? "Preparing..." : "Download my data"}
      </Button>
    </div>
  );
}
