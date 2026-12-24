import { useState } from "react";
import { Check, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateLabel } from "@/components/ui/date-picker";
import { crmService } from "@/services/crm.service";
import { cn } from "@/lib/utils";

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Tags and "said yes to offers" for one customer. Both live on the customer, so every branch sees them. */
export function CustomerTagsConsent({ customerId, tags, marketingConsent }: { customerId: string; tags: string[]; marketingConsent: boolean }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);

  const save = useMutation({
    mutationFn: (input: { addTag?: string; removeTag?: string; marketingConsent?: boolean }) => crmService.updateProfile(customerId, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer", customerId] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
    onError: (e) => toast.error(errText(e, "Could not save")),
  });

  const addTag = () => {
    const tag = draft.trim();
    if (!tag) { setAdding(false); return; }
    if (tags.some((t) => t.toLowerCase() === tag.toLowerCase())) { setDraft(""); return; }
    save.mutate({ addTag: tag }, { onSuccess: () => { setDraft(""); setAdding(false); } });
  };

  return (
    <Card className="shadow-sm">
      <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mr-1">Tags</span>
          {tags.map((t) => (
            <Badge key={t} variant="secondary" className="gap-1 rounded-full pl-2.5 pr-1 font-medium">
              {t}
              <button type="button" aria-label={`Remove tag ${t}`} disabled={save.isPending} onClick={() => save.mutate({ removeTag: t })} className="rounded-full p-0.5 hover:bg-foreground/10">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          {adding ? (
            <span className="inline-flex items-center gap-1">
              <Input autoFocus value={draft} maxLength={30} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addTag(); if (e.key === "Escape") { setAdding(false); setDraft(""); } }} placeholder="e.g. Pizza lover" className="h-7 w-36 text-xs" aria-label="New tag" />
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={addTag} disabled={save.isPending} aria-label="Save tag">
                {save.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              </Button>
            </span>
          ) : tags.length < 10 ? (
            <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-2.5 text-xs" onClick={() => setAdding(true)}>
              <Plus className="h-3 w-3 mr-1" />Tag
            </Button>
          ) : null}
        </div>
        <label className="flex items-center gap-2.5 text-sm">
          <Switch checked={marketingConsent} disabled={save.isPending} onCheckedChange={(v) => save.mutate({ marketingConsent: v })} aria-label="Said yes to offers" />
          <span className={cn("font-medium", !marketingConsent && "text-muted-foreground")}>{marketingConsent ? "Offers OK (said yes)" : "Offers not allowed"}</span>
        </label>
      </CardContent>
    </Card>
  );
}

function NotesTab({ customerId }: { customerId: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const { data: notes = [], isLoading } = useQuery({ queryKey: ["crm-notes", customerId], queryFn: () => crmService.getNotes(customerId), staleTime: 0 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["crm-notes", customerId] });
  const add = useMutation({
    mutationFn: () => crmService.addNote(customerId, text.trim()),
    onSuccess: () => { setText(""); refresh(); toast.success("Note saved"); },
    onError: (e) => toast.error(errText(e, "Could not save the note")),
  });
  const del = useMutation({
    mutationFn: (id: string) => crmService.deleteNote(id),
    onSuccess: refresh,
    onError: (e) => toast.error(errText(e, "Could not delete the note")),
  });

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Allergies, favourite table, how they like the order" aria-label="New note" />
        <div className="flex justify-end">
          <Button size="sm" className="gradient-primary text-primary-foreground" disabled={!text.trim() || add.isPending} onClick={() => add.mutate()}>
            {add.isPending && <Loader2 className="h-3 w-3 animate-spin mr-1.5" />}Save note
          </Button>
        </div>
      </div>
      {isLoading ? <p className="text-sm text-muted-foreground">Loading notes…</p> : notes.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 p-3">
              <div className="min-w-0">
                <p className="whitespace-pre-wrap break-words text-sm">{n.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">{n.authorName} · {formatDateLabel(n.createdAt.slice(0, 10))}</p>
              </div>
              <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive" aria-label="Delete note" disabled={del.isPending} onClick={() => del.mutate(n.id)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FollowUpsTab({ customerId, onAdd }: { customerId: string; onAdd: () => void }) {
  const queryClient = useQueryClient();
  const { data: items = [], isLoading } = useQuery({ queryKey: ["crm-follow-ups", customerId], queryFn: () => crmService.getFollowUps(customerId), staleTime: 0 });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["crm-follow-ups", customerId] });
    queryClient.invalidateQueries({ queryKey: ["crm-overview"] });
  };
  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: "open" | "done" }) => crmService.setFollowUpStatus(v.id, v.status),
    onSuccess: refresh,
    onError: (e) => toast.error(errText(e, "Could not update")),
  });
  const del = useMutation({
    mutationFn: (id: string) => crmService.deleteFollowUp(id),
    onSuccess: refresh,
    onError: (e) => toast.error(errText(e, "Could not delete")),
  });

  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button size="sm" variant="outline" onClick={onAdd}><Plus className="h-3 w-3 mr-1.5" />Add follow-up</Button></div>
      {isLoading ? <p className="text-sm text-muted-foreground">Loading follow-ups…</p> : items.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">No follow-ups planned.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 p-3">
              <div className="min-w-0">
                <p className={cn("text-sm font-medium break-words", f.status === "done" && "text-muted-foreground line-through")}>{f.reason}</p>
                <p className="text-xs text-muted-foreground">
                  {f.status === "done" ? `Done by ${f.doneByName ?? "staff"}` : <>Due <span className={f.overdue ? "font-semibold text-destructive" : undefined}>{formatDateLabel(f.dueDate)}{f.overdue ? " (overdue)" : ""}</span></>} · added by {f.createdByName}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button size="sm" variant="outline" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: f.id, status: f.status === "open" ? "done" : "open" })}>
                  {f.status === "open" ? "Mark done" : "Reopen"}
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label="Delete follow-up" disabled={del.isPending} onClick={() => del.mutate(f.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "noShow" -> "No-show", "table_reservation" style values -> "Table reservation". */
function statusLabel(status: string): string {
  const words = status.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function BookingsTab({ customerId }: { customerId: string }) {
  const { data: rows = [], isLoading } = useQuery({ queryKey: ["crm-bookings", customerId], queryFn: () => crmService.getBookings(customerId), staleTime: 0 });
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading bookings…</p>;
  if (rows.length === 0) return <p className="py-4 text-center text-sm text-muted-foreground">No bookings or event inquiries found for this phone number.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((b) => (
        <li key={`${b.kind}-${b.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium break-words">{b.title}</p>
            <p className="text-xs text-muted-foreground">{formatDateLabel(b.date)}{b.time ? `, ${b.time}` : ""} · {b.source}</p>
          </div>
          <Badge variant="outline" className="shrink-0">{statusLabel(b.status)}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** Notes, follow-ups and bookings of one customer. Shown only to roles that use the CRM. */
export function CustomerCrmTabs({ customerId, onAddFollowUp }: { customerId: string; onAddFollowUp: () => void }) {
  const { data: notes } = useQuery({ queryKey: ["crm-notes", customerId], queryFn: () => crmService.getNotes(customerId), staleTime: 0 });
  const { data: followUps } = useQuery({ queryKey: ["crm-follow-ups", customerId], queryFn: () => crmService.getFollowUps(customerId), staleTime: 0 });
  const openCount = followUps?.filter((f) => f.status === "open").length ?? 0;
  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-2"><CardTitle className="text-base">Notes and follow-ups</CardTitle></CardHeader>
      <CardContent>
        <Tabs defaultValue="notes">
          <TabsList className="mb-4 flex h-auto flex-wrap justify-start gap-1">
            <TabsTrigger value="notes">Notes{notes ? ` · ${notes.length}` : ""}</TabsTrigger>
            <TabsTrigger value="follow">Follow-ups{followUps ? ` · ${openCount}` : ""}</TabsTrigger>
            <TabsTrigger value="bookings">Bookings and events</TabsTrigger>
          </TabsList>
          <TabsContent value="notes"><NotesTab customerId={customerId} /></TabsContent>
          <TabsContent value="follow"><FollowUpsTab customerId={customerId} onAdd={onAddFollowUp} /></TabsContent>
          <TabsContent value="bookings"><BookingsTab customerId={customerId} /></TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
