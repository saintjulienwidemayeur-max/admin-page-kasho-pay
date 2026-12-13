// Admin > Card holders > Details: what Freda still needs for ONE customer (phone, address, ID number, photos of the ID), a button that
// asks Didit again, a form to add what is missing, and the photos of the ID sent on the customer's behalf.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, RefreshCw, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { adminHolderDetail, adminRefreshFromDidit, adminSaveHolderDetails, adminSendHolder, adminUploadHolderId, type AdminHolderChecklist } from "@/lib/api";
import { errorMessage } from "@/lib/format";
import { photoProblem, prepareIdPhoto, type IdPhoto } from "@/lib/image";
import { useClosingDialog } from "@/lib/layers";
import { PasswordConfirm, Pill, passwordError, when } from "./shared";

type DocType = "NIN" | "PASSPORT" | "DRIVERS_LICENSE" | "VOTERS_CARD";
const DOC_TYPES: { value: DocType; label: string }[] = [
  { value: "NIN", label: "National ID card" }, { value: "PASSPORT", label: "Passport" }, { value: "DRIVERS_LICENSE", label: "Driver's license" }, { value: "VOTERS_CARD", label: "Voter's card" },
];

export function HolderDetailDialog({ userId, onClose }: { userId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { open, close } = useClosingDialog(onClose);
  const q = useQuery({ queryKey: ["admin", "holder-detail", userId], queryFn: () => adminHolderDetail({ data: { userId } }), retry: false });
  const refresh = (c: AdminHolderChecklist) => {
    qc.setQueryData(["admin", "holder-detail", userId], c);
    void qc.invalidateQueries({ queryKey: ["admin", "holders"] });
  };
  const c = q.data;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{c ? `What Freda needs: ${c.name}` : "What Freda needs"}</DialogTitle>
          <DialogDescription>Fill in what is missing, ask Didit again for the ID, then send the customer to Freda. Nothing is changed for the customer except what you save here.</DialogDescription>
        </DialogHeader>
        {q.isPending ? <p className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></p>
          : q.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(q.error)}</p>
          : c && <Body c={c} onChange={refresh} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({ c, onChange }: { c: AdminHolderChecklist; onChange: (c: AdminHolderChecklist) => void }) {
  const [busy, setBusy] = useState<string | null>(null);

  const askDidit = async () => {
    setBusy("didit");
    try {
      const r = await adminRefreshFromDidit({ data: { userId: c.userId } });
      const d = r.didit;
      if (!d.session) toast.error("No Didit verification found for this customer.");
      else toast.success(d.filled.length ? `Didit gave: ${d.filled.join(", ")}.` : `Didit had nothing new (front ${d.front ? "yes" : "no"}, back ${d.back ? "yes" : "no"}).`);
      onChange(r.checklist);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };

  const sendNow = async (how: "new" | "restart") => {
    setBusy(`send-${how}`);
    try {
      const r = await adminSendHolder({ data: { userId: c.userId, how } });
      if (r.state === "failed" || r.state === "needs_profile") toast.error(r.reason ?? "Freda did not accept it.");
      else toast.success(`Sent to Freda: ${r.holderId ?? ""}`);
      onChange((await adminHolderDetail({ data: { userId: c.userId } })));
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Checklist</h3>
          {c.missing.length === 0 ? <Pill tone="good">Nothing is missing</Pill> : <Pill tone="bad">{`${c.missing.length} missing`}</Pill>}
        </div>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {c.items.map((i) => (
            <li key={i.key} className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
              {i.ok ? <Check className="h-4 w-4 shrink-0 text-primary" /> : <X className="h-4 w-4 shrink-0 text-destructive" />}
              <span className={i.ok ? "" : "font-medium text-destructive"}>{i.label}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {`Document: ${DOC_TYPES.find((d) => d.value === c.doc.type)?.label ?? c.doc.type}${c.doc.backRequired ? " (back needed)" : " (no back needed)"}${c.doc.source ? ` · photos from ${c.doc.source === "didit" ? "Didit" : "the customer / an administrator"}` : ""}.`}
        </p>
        <p className="text-xs text-muted-foreground">{c.sentAt ? `Sent to Freda: ${when(c.sentAt)}` : "Not sent to Freda yet."}</p>
        {c.reason && <p className="rounded-lg bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">{`Freda / our last message: ${c.reason}${c.lastAttemptAt ? ` (${when(c.lastAttemptAt)})` : ""}`}</p>}
      </section>

      <section className="space-y-2 rounded-xl border border-border p-4">
        <h3 className="text-sm font-semibold">Ask Didit again</h3>
        <p className="text-xs text-muted-foreground">Reads this customer's verification again and fills what is missing (name, birth date, ID number, country, and the front and back photos of the document). It never replaces something that is already there, nor photos sent by the customer or an administrator.</p>
        <Button variant="outline" size="sm" disabled={busy !== null || !c.hasDiditSession} onClick={() => void askDidit()}>
          {busy === "didit" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Ask Didit
        </Button>
        {!c.hasDiditSession && <p className="text-xs text-destructive">This customer has no Didit verification session.</p>}
      </section>

      <DetailsForm c={c} onChange={onChange} />
      <PhotosForm c={c} onChange={onChange} onSent={() => void 0} />

      <section className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button disabled={busy !== null} onClick={() => void sendNow(c.holderId ? "restart" : "new")}>
          {busy?.startsWith("send") ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {c.holderId ? "Send the ID to Freda again" : "Send to Freda now"}
        </Button>
        {c.holderId && <Button variant="outline" disabled={busy !== null} onClick={() => void sendNow("new")}>New holder</Button>}
        <span data-no-i18n className="font-mono text-xs text-muted-foreground">{c.holderId ?? ""}</span>
      </section>
    </div>
  );
}

function DetailsForm({ c, onChange }: { c: AdminHolderChecklist; onChange: (c: AdminHolderChecklist) => void }) {
  const [f, setF] = useState({ phoneCode: c.contact.phoneCode, phone: c.contact.phone, street: c.contact.street, city: c.contact.city, state: c.contact.state, postalCode: c.contact.postalCode, idNumber: "" });
  const [docType, setDocType] = useState<DocType>(c.doc.type as DocType);
  const [password, setPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDocType(c.doc.type as DocType); }, [c.doc.type]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((v) => ({ ...v, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    setPwError("");
    try {
      const r = await adminSaveHolderDetails({ data: {
        userId: c.userId, phoneCode: f.phoneCode, phone: f.phone, street: f.street, city: f.city, state: f.state, postalCode: f.postalCode,
        ...(f.idNumber.trim() ? { idNumber: f.idNumber.trim() } : {}), docType, confirmPassword: password,
      } });
      toast.success(`Saved: ${r.changed.join(", ")}.`);
      setPassword("");
      setF((v) => ({ ...v, idNumber: "" }));
      onChange(r.checklist);
    } catch (e) {
      const bad = passwordError(e);
      if (bad) { setPassword(""); setPwError(bad); } else toast.error(errorMessage(e));
    } finally { setBusy(false); }
  };

  return (
    <form className="space-y-3 rounded-xl border border-border p-4" onSubmit={(e) => { e.preventDefault(); if (password && !busy) void save(); }}>
      <h3 className="text-sm font-semibold">Add what is missing</h3>
      <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
        <div className="space-y-1.5"><Label htmlFor="hd-code">Code</Label><Input id="hd-code" className="h-10 rounded-xl text-center" value={f.phoneCode} onChange={set("phoneCode")} /></div>
        <div className="space-y-1.5"><Label htmlFor="hd-phone">Phone number</Label><Input id="hd-phone" type="tel" className="h-10 rounded-xl" value={f.phone} onChange={set("phone")} /></div>
      </div>
      <div className="space-y-1.5"><Label htmlFor="hd-street">Street address</Label><Input id="hd-street" className="h-10 rounded-xl" value={f.street} onChange={set("street")} /></div>
      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1.5"><Label htmlFor="hd-city">City</Label><Input id="hd-city" className="h-10 rounded-xl" value={f.city} onChange={set("city")} /></div>
        <div className="space-y-1.5"><Label htmlFor="hd-state">State</Label><Input id="hd-state" className="h-10 rounded-xl" value={f.state} onChange={set("state")} /></div>
        <div className="space-y-1.5"><Label htmlFor="hd-zip">Postal code</Label><Input id="hd-zip" className="h-10 rounded-xl" value={f.postalCode} onChange={set("postalCode")} /></div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="hd-id">ID number (leave empty to keep it)</Label><Input id="hd-id" autoComplete="off" className="h-10 rounded-xl" value={f.idNumber} onChange={set("idNumber")} /></div>
        <div className="space-y-1.5">
          <Label>Document type</Label>
          <Select value={docType} onValueChange={(v) => setDocType(v as DocType)}>
            <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
            <SelectContent>{DOC_TYPES.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">The name and birth date come from the ID and are not edited here.</p>
      <PasswordConfirm id="hd-pw" value={password} onChange={(p) => { setPassword(p); setPwError(""); }} error={pwError} busy={busy} />
      <Button type="submit" size="sm" disabled={!password || busy}>{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save</Button>
    </form>
  );
}

function PhotosForm({ c, onChange }: { c: AdminHolderChecklist; onChange: (c: AdminHolderChecklist) => void; onSent: () => void }) {
  const [docType, setDocType] = useState<DocType>(c.doc.type as DocType);
  const [front, setFront] = useState<IdPhoto | null>(null);
  const [back, setBack] = useState<IdPhoto | null>(null);
  const [err, setErr] = useState<{ front?: string; back?: string }>({});
  const [password, setPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const needsBack = docType !== "PASSPORT";
  // Only the side that is missing has to be sent: what is already saved (from Didit, say) is kept.
  const ready = (!!front || (needsBack && !!back)) && (!!front || c.doc.hasFront) && (!needsBack || !!back || c.doc.hasBack);

  const choose = (side: "front" | "back") => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const photo = await prepareIdPhoto(file);
      const bad = photoProblem(photo.width, photo.height);
      setErr((v) => ({ ...v, [side]: bad ?? undefined }));
      if (bad) return side === "front" ? setFront(null) : setBack(null);
      side === "front" ? setFront(photo) : setBack(photo);
    } catch (x) { setErr((v) => ({ ...v, [side]: errorMessage(x) })); }
  };

  const upload = async (send: boolean) => {
    if (!ready) return;
    setBusy(send ? "send" : "save");
    setPwError("");
    try {
      const r = await adminUploadHolderId({ data: { userId: c.userId, docType, ...(front ? { front: front.dataUrl } : {}), ...(needsBack && back ? { back: back.dataUrl } : {}), send, confirmPassword: password } });
      if (r.sent && (r.sent.state === "failed" || r.sent.state === "needs_profile")) toast.error(r.sent.reason ?? "Freda did not accept it.");
      else toast.success(send ? `Photos saved and sent to Freda: ${r.sent?.holderId ?? ""}` : "Photos saved.");
      setFront(null); setBack(null); setPassword("");
      onChange(r.checklist);
    } catch (e) {
      const bad = passwordError(e);
      if (bad) { setPassword(""); setPwError(bad); } else toast.error(errorMessage(e));
    } finally { setBusy(null); }
  };

  const Field = ({ id, label, photo, error, side }: { id: string; label: string; photo: IdPhoto | null; error: string | undefined; side: "front" | "back" }) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}{!photo && (side === "front" ? !c.doc.hasFront : !c.doc.hasBack) && <span className="ml-2 text-xs font-normal text-destructive">Missing</span>}{!photo && (side === "front" ? c.doc.hasFront : c.doc.hasBack) && <span className="ml-2 text-xs font-normal text-muted-foreground">Already saved: add one only to replace it</span>}</Label>
      {photo ? (
        <div className="flex items-center gap-3 rounded-xl border border-border p-2">
          <img src={photo.dataUrl} alt="" className="h-14 w-20 rounded-lg object-cover" />
          <p className="flex-1 text-xs text-muted-foreground">{`${photo.width} x ${photo.height} · ${Math.max(1, Math.round(photo.bytes / 1024))} KB`}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => (side === "front" ? setFront(null) : setBack(null))}>Change</Button>
        </div>
      ) : <Input id={id} type="file" accept="image/*" className="h-auto rounded-xl py-2" onChange={choose(side)} aria-invalid={!!error} />}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );

  return (
    <form className="space-y-3 rounded-xl border border-border p-4" onSubmit={(e) => { e.preventDefault(); if (ready && password && busy === null) void upload(false); }}>
      <h3 className="text-sm font-semibold">Send the photos of the ID for the customer</h3>
      <p className="text-xs text-muted-foreground">For when the customer sent you the photos another way. Physical document, whole, sharp, no screenshot. Send only the photo that is missing: the other one is kept.</p>
      <div className="space-y-1.5">
        <Label>Document type</Label>
        <Select value={docType} onValueChange={(v) => { setDocType(v as DocType); if (v === "PASSPORT") setBack(null); }}>
          <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
          <SelectContent>{DOC_TYPES.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {Field({ id: "hp-front", label: "Front", photo: front, error: err.front, side: "front" })}
        {needsBack && Field({ id: "hp-back", label: "Back", photo: back, error: err.back, side: "back" })}
      </div>
      <PasswordConfirm id="hp-pw" value={password} onChange={(p) => { setPassword(p); setPwError(""); }} error={pwError} busy={busy !== null} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={!ready || !password || busy !== null}>{busy === "save" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save the photos</Button>
        <Button type="button" size="sm" disabled={!ready || !password || busy !== null} onClick={() => void upload(true)}>{busy === "send" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Save and send to Freda</Button>
      </div>
    </form>
  );
}
