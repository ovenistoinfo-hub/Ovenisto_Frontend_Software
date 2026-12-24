import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import { crmService } from "@/services/crm.service";

/** "YYYY-MM-DD" from local Y/M/D parts (never toISOString, which shifts the day in Pakistan). */
function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Plan a call to a customer: what it is about and which day. It then shows in the CRM's "Who to call". */
export function FollowUpDialog({ customer, onClose }: { customer: { id: string; name: string } | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [dueDate, setDueDate] = useState(toYmd(new Date()));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (customer) { setReason(""); setDueDate(toYmd(new Date())); }
  }, [customer]);

  const save = async () => {
    if (!customer) return;
    if (!reason.trim()) { toast.error("Say what the call is about"); return; }
    setSaving(true);
    try {
      await crmService.addFollowUp(customer.id, { reason: reason.trim(), dueDate });
      queryClient.invalidateQueries({ queryKey: ["crm-overview"] });
      queryClient.invalidateQueries({ queryKey: ["crm-follow-ups", customer.id] });
      toast.success("Follow-up added");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add the follow-up");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!customer} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Follow up with {customer?.name}</DialogTitle>
          <DialogDescription>It shows in "Who to call" on the CRM page until you mark it done.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="fu-reason">What is the call about?</Label>
            <Input id="fu-reason" maxLength={200} placeholder="Call about the weekend family deal" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fu-due">Call on</Label>
            <DatePicker id="fu-due" value={dueDate} onChange={setDueDate} min={toYmd(new Date())} className="h-10 w-full" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button className="gradient-primary text-primary-foreground" onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Add follow-up
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
