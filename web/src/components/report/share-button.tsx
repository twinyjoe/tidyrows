"use client";

import { Share2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";

import { shareReport, stopSharing } from "@/app/reports/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useIsReady } from "@/lib/use-is-ready";

/** Creates a link to a report, shows it and turns it off again. */
export function ShareButton({
  datasetId,
  address,
}: {
  datasetId: string;
  /** The link that works now, or null while the report is private. */
  address: string | null;
}) {
  const isReady = useIsReady();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);

  // Creating or turning off a link replaces the button that was used. Without
  // this, keyboard users would lose their place.
  const lastAddress = useRef(address);
  useEffect(() => {
    if (lastAddress.current === address) return;
    lastAddress.current = address;
    mainButton.current?.focus();
  }, [address]);

  function run(action: (datasetId: string) => Promise<void>, done: string) {
    setFailed(false);
    setMessage("");
    startTransition(async () => {
      try {
        await action(datasetId);
        setMessage(done);
      } catch {
        setFailed(true);
      }
    });
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Link copied.");
    } catch {
      // Some browsers do not allow it.
      field.current?.select();
      setMessage("Your browser did not allow copying. The link is selected.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setFailed(false);
        setMessage("");
        setOpen(next);
      }}
    >
      <DialogTrigger
        disabled={!isReady}
        render={<Button variant="outline" size="lg" />}
      >
        <Share2 aria-hidden />
        Share
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Share this report</DialogTitle>
        <DialogDescription>
          Anyone with the link can see the score, the number of rows and
          problems, and the names and types of the columns, without an account.
          They cannot see the file name or any values, and cannot download the
          file.
        </DialogDescription>
        {address ? (
          <>
            <div className="flex gap-2">
              <Input
                ref={field}
                readOnly
                aria-label="Link to this report"
                value={address}
                onFocus={(event) => event.target.select()}
                className="h-9 font-mono"
              />
              <Button ref={mainButton} size="lg" onClick={() => copy(address)}>
                Copy link
              </Button>
            </div>
            <div className="flex flex-col items-start gap-2 border-t pt-4">
              <p className="text-muted-foreground">
                A link that is turned off never works again. You can create a
                new one at any time.
              </p>
              <Button
                variant="destructive"
                size="lg"
                disabled={pending}
                onClick={() => run(stopSharing, "The link is turned off.")}
              >
                {pending ? "Turning off…" : "Turn off link"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p>Check first that the column names contain nothing private.</p>
            <Button
              ref={mainButton}
              size="lg"
              className="justify-self-start"
              disabled={pending}
              onClick={() => run(shareReport, "The link is ready.")}
            >
              {pending ? "Creating link…" : "Create link"}
            </Button>
          </>
        )}
        {/* Always there, or screen readers would miss the first message. */}
        <p role="status" className="min-h-5">
          {message}
        </p>
        {failed && (
          <p role="alert" className="text-destructive">
            That did not work. Wait a moment, then try again.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
