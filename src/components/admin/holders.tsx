// Admin > Card holders: every customer with a verified KYC and where their card holder is at Freda (new card program).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adminFixWebhook, adminListHolders, adminSendAllHolders, adminSendHolder, adminWebhookStatus, type AdminHolderRow, type AdminRole } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { HolderDetailDialog } from "./holder-detail";
import { Empty, ErrorBox, Loading, PasswordConfirm, Pill, Section, Stat, passwordError, when, type Tone } from "./shared";

const STATUS: Record<string, { label: string; tone: Tone }> = {
  none: { label: "Never sent", tone: "bad" },
  needs_profile: { label: "Profile incomplete", tone: "warn" },
  registered: { label: "Registered, ID not sent", tone: "bad" },
  submitted: { label: "ID sent, waiting", tone: "warn" },
  verified: { label: "Verified", tone: "good" },
  failed: { label: "Refused", tone: "bad" },
};

export function HoldersTab({ role }: { role: AdminRole }) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "holders"], queryFn: adminListHolders,
    // while the server sends everyone in the background, follow it every 4 seconds
    refetchInterval: (q) => (q.state.data?.bulk.running ? 4_000 : 30_000),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [sendingAll, setSendingAll] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorBox error={query.error} onRetry={() => void query.refetch()} />;
  const { counts, items, mode, total } = query.data;
  const shown = filter === "all" ? items : filter === "stuck" ? items.filter((i) => i.stuck) : items.filter((i) => i.status === filter);

  const send = async (row: AdminHolderRow, how: "new" | "restart") => {
    setBusy(`${row.userId}:${how}`);
    try {
      const r = await adminSendHolder({ data: { userId: row.userId, how } });
      if (r.state === "failed" || r.state === "needs_profile") toast.error(r.reason ?? "Freda did not accept it.");
      else toast.success(`Sent to Freda: ${r.holderId ?? ""}`);
      void qc.invalidateQueries({ queryKey: ["admin", "holders"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-6">
      <WebhookBanner role={role} />
      {(query.data.stuck ?? 0) > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-medium text-destructive">{`${query.data.stuck} customer(s) still have not reached Freda Pay Issuing after more than 24 hours.`}</p>
          <Button size="sm" variant="outline" onClick={() => setFilter(filter === "stuck" ? "all" : "stuck")}>{filter === "stuck" ? "Show everyone" : "Show them"}</Button>
        </div>
      )}
      <BulkBar data={query.data} role={role} onSend={() => setSendingAll(true)} />
      {sendingAll && <SendAllDialog count={query.data.toSend} onClose={() => setSendingAll(false)} />}
      {detail && <HolderDetailDialog key={detail} userId={detail} onClose={() => setDetail(null)} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {(["none", "registered", "submitted", "verified", "failed", "needs_profile"] as const).map((k) => (
          <button key={k} type="button" className="text-left" onClick={() => setFilter(filter === k ? "all" : k)} aria-pressed={filter === k}>
            <Stat label={STATUS[k]!.label} value={counts[k] ?? 0} tone={k === "verified" ? "good" : k === "failed" || k === "none" || k === "registered" ? ((counts[k] ?? 0) > 0 ? "bad" : "plain") : "plain"} className={filter === k ? "ring-2 ring-primary" : ""} />
          </button>
        ))}
      </div>

      <Section
        title="Card holders (new card program)"
        description={`Customers with a verified identity (${total}) and where their card holder is at Freda (${mode === "live" ? "Live" : "Sandbox"}). "Verified" comes from Freda's holder.verified message: only then can the customer create a card. "Registered, ID not sent" is "à vérifier" at Freda: its ID photo was not submitted yet (it is sent again automatically). "Never sent" was not sent to Freda at all.`}
        action={<Button variant="outline" size="sm" onClick={() => void query.refetch()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>}
      >
        {shown.length === 0 ? <Empty>Nobody here.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium">Customer</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Freda holder</th>
                <th className="px-3 py-2 font-medium">Sent to Freda</th><th className="px-3 py-2 font-medium">Last try</th>{role === "super" && <th className="px-3 py-2" />}
              </tr></thead>
              <tbody className="divide-y divide-border">
                {shown.map((r) => {
                  const st = STATUS[r.status] ?? STATUS["none"]!;
                  return (
                    <tr key={r.userId} className="align-top">
                      <td className="px-3 py-2.5"><p className="font-medium">{r.name}</p>{r.email && <p data-no-i18n className="break-all text-xs text-muted-foreground">{r.email}</p>}</td>
                      <td className="px-3 py-2.5"><Pill tone={st.tone}>{st.label}</Pill>{r.reason && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{r.reason}</p>}</td>
                      <td data-no-i18n className="px-3 py-2.5 font-mono text-xs">{r.holderId ?? "-"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{r.sentAt ? when(r.sentAt) : "Not sent yet"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{when(r.lastAttemptAt)}</td>
                      {role === "super" && (
                        <td className="px-3 py-2.5 text-right">
                          <Button size="sm" variant="outline" className="mb-2" onClick={() => setDetail(r.userId)}>Details</Button>
                          {r.status !== "verified" && (
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button size="sm" disabled={busy !== null} onClick={() => void send(r, r.holderId ? "restart" : "new")}>
                                {busy === `${r.userId}:new` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} {r.holderId ? "Send ID again" : "Send now"}
                              </Button>
                              {r.holderId && (
                                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void send(r, "new")}>
                                  {busy === `${r.userId}:new` && <Loader2 className="h-3.5 w-3.5 animate-spin" />} New holder
                                </Button>
                              )}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {role === "super" && <p className="mt-4 text-xs text-muted-foreground">"Send ID again" submits the ID photos of the holder the customer already has (this is what Freda needs to verify it). "Send now" and "New holder" make a new holder at Freda with a slightly different e-mail, then submit its ID. Freda allows 5 verifications per customer per 24 hours.</p>}
      </Section>
    </div>
  );
}

/** Does Freda's message "holder verified" reach the backend? Checked automatically by the backend (Freda sends it a signed test event). */
function WebhookBanner({ role }: { role: AdminRole }) {
  const q = useQuery({ queryKey: ["admin", "webhook"], queryFn: () => adminWebhookStatus(), refetchInterval: 5 * 60_000, retry: false });
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState(false);
  const qc = useQueryClient();
  if (q.isPending || q.isError || !q.data) return null;
  const c = q.data;
  const recheck = async () => {
    setBusy(true);
    try { qc.setQueryData(["admin", "webhook"], await adminWebhookStatus({ refresh: true })); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div role="status" className={`flex flex-wrap items-start justify-between gap-3 rounded-2xl border p-4 text-sm ${c.ok ? "border-border bg-card" : "border-destructive/40 bg-destructive/10"}`}>
      <div className="min-w-0">
        <p className="font-medium">{c.ok ? "Freda's webhook reaches the server" : "Freda's webhook does NOT reach the server"}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {c.ok ? "Freda's \"holder verified\" message is received and the customers are updated automatically." : c.problem}
        </p>
        <p data-no-i18n className="mt-1 break-all text-xs text-muted-foreground">{c.url ?? "-"} · {when(c.checkedAt)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {!c.ok && role === "super" && <Button size="sm" onClick={() => setFixing(true)}>Fix automatically</Button>}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void recheck()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Test now
        </Button>
      </div>
      {fixing && <FixWebhookDialog check={c} onClose={() => setFixing(false)} />}
    </div>
  );
}

function FixWebhookDialog({ check, onClose }: { check: NonNullable<import("@/lib/api").AdminWebhookCheck>; onClose: () => void }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setPwError("");
    try {
      const r = await adminFixWebhook({ data: { confirmPassword: password } });
      if (r.check.ok) toast.success(`Webhook fixed. ${r.resubmitted} holder(s) will be submitted again.`);
      else toast.error(r.check.problem ?? "The test still fails.");
      qc.setQueryData(["admin", "webhook"], r.check);
      void qc.invalidateQueries({ queryKey: ["admin", "holders"] });
      onClose();
    } catch (e) {
      const bad = passwordError(e);
      if (bad) { setPassword(""); setPwError(bad); } else toast.error(errorMessage(e));
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="rounded-2xl">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (password && !busy) void run(); }}>
          <DialogHeader>
            <DialogTitle>Point Freda's webhook at this server</DialogTitle>
            <DialogDescription>
              Freda will send its messages (payments, cards, card holders) to this server instead. The new secret is kept by the server: nothing to copy. Then Freda sends a test, and the card holders that wait are submitted again so their decision comes to the right address.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1 rounded-xl border border-border bg-secondary/40 p-3 text-xs">
            <p><span className="text-muted-foreground">Now: </span><span data-no-i18n className="break-all font-mono">{check.url ?? "-"}</span></p>
            <p><span className="text-muted-foreground">New: </span><span data-no-i18n className="break-all font-mono">{check.expectedUrl ?? "-"}</span></p>
          </div>
          <PasswordConfirm value={password} onChange={(p) => { setPassword(p); setPwError(""); }} error={pwError} busy={busy} />
          <DialogFooter><Button type="submit" className="w-full rounded-xl" disabled={!password || busy || !check.expectedUrl}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Fix</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Everyone whose holder never reached Freda: how many, a button to send them all, and the progress of the run. */
function BulkBar({ data, role, onSend }: { data: NonNullable<ReturnType<typeof useQuery<Awaited<ReturnType<typeof adminListHolders>>>>["data"]>; role: AdminRole; onSend: () => void }) {
  const b = data.bulk;
  if (!b.running && data.toSend === 0 && !b.finishedAt) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
      <div className="min-w-0">
        {b.running ? (
          <>
            <p className="font-medium">{`Sending to Freda... ${b.done} / ${b.total}`}</p>
            <p className="mt-1 text-xs text-muted-foreground">{`${b.sent} sent · ${b.needCustomer} waiting for the customer's photo · ${b.failed} not sent`}</p>
          </>
        ) : (
          <>
            <p className="font-medium">{data.toSend > 0 ? `${data.toSend} customer(s) were never sent to Freda` : "Everyone verified has been sent to Freda"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {b.finishedAt ? `Last run: ${b.sent} sent · ${b.needCustomer} waiting for the customer's photo · ${b.failed} not sent (${when(b.finishedAt)}).` : "Customers whose ID has no back photo are asked to add it in the app."}
            </p>
          </>
        )}
      </div>
      {role === "super" && !b.running && data.toSend > 0 && <Button size="sm" onClick={onSend}><Send className="h-3.5 w-3.5" /> Send everyone now</Button>}
      {b.running && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
    </div>
  );
}

function SendAllDialog({ count, onClose }: { count: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setPwError("");
    try {
      const r = await adminSendAllHolders({ data: { confirmPassword: password } });
      toast.success(r.alreadyRunning ? "A run is already in progress." : `Sending ${r.queued} customer(s) to Freda in the background.`);
      void qc.invalidateQueries({ queryKey: ["admin", "holders"] });
      onClose();
    } catch (e) {
      const bad = passwordError(e);
      if (bad) { setPassword(""); setPwError(bad); } else toast.error(errorMessage(e));
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="rounded-2xl">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (password && !busy) void run(); }}>
          <DialogHeader>
            <DialogTitle>{`Send ${count} customer(s) to Freda`}</DialogTitle>
            <DialogDescription>
              Each customer's ID is read again from Didit, then their card holder is registered at Freda and the ID is submitted for verification. This runs in the background, one customer at a time. A customer whose ID has no back photo gets a notification asking to add it in the app (once). Freda allows 5 verifications per customer per 24 hours.
            </DialogDescription>
          </DialogHeader>
          <PasswordConfirm value={password} onChange={(p) => { setPassword(p); setPwError(""); }} error={pwError} busy={busy} />
          <DialogFooter><Button type="submit" className="w-full rounded-xl" disabled={!password || busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Send everyone</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
