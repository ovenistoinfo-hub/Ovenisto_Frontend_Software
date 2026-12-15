import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ScrollText, LayoutList, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, HelpCircle, Plus, Trash2, Image as ImageIcon, Loader2, Megaphone, MessageCircle, Share2, Upload, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { outletService } from "@/services/outlet.service";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { DatePicker } from "@/components/ui/date-picker";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { KitchenPostsCard } from "@/components/settings/KitchenPostsCard";
import { Section, Field, ToggleRow } from "@/components/settings/SettingsParts";
import { BUILT_IN_LEGAL, BUILT_IN_BANNER_PHOTOS, BUILT_IN_EVENT_PHOTOS, BUILT_IN_FAQS, BUILT_IN_HERO_PHOTOS } from "@/lib/websiteBuiltIn";
import { siteContentService, websiteContentService, type LegalDoc, type WebsiteContent } from "@/services/siteContent.service";

// What the website shows while a box is empty, so staff see it as the placeholder and in the preview.
/** Home sections in the order they ship; `fixed` ones have their own layout, so only show/hide and position apply. */
const HOME_SECTIONS: { key: string; label: string; title?: string; subtitle?: string }[] = [
  { key: "deals", label: "Today's Hottest Deals", title: "Today's Hottest Deals" },
  { key: "best", label: "Bestsellers", title: "Our Bestsellers", subtitle: "What this branch's customers ordered most in the last 30 days." },
  { key: "menu", label: "Explore by Craving", title: "Explore by Craving", subtitle: "Find exactly what you're in the mood for." },
  { key: "gift", label: "Send a gift" },
  { key: "new", label: "New on the menu", title: "Discover Our Latest Creations", subtitle: "The latest dishes from our kitchen." },
  { key: "advance", label: "Advance order", title: "Slow-Cooked Specials" },
  { key: "soon", label: "Coming soon", title: "What should we cook next?", subtitle: "Vote for the dishes you want on the menu, or suggest your own." },
  { key: "events", label: "Events and catering", title: "We cover these events" },
  { key: "how", label: "How it works", title: "Hot food in three steps" },
  { key: "kitchen", label: "Inside our kitchen", title: "Behind the oven", subtitle: "Photos, videos and stories from the people who make your food." },
  { key: "visit", label: "Visit us" },
];

const BANNER_PAGES: { key: string; label: string; title: string; subtitle: string }[] = [
  { key: "menu", label: "Menu", title: "Explore Our Menu", subtitle: "From flame-kissed pizzas to juicy burgers" },
  { key: "reservation", label: "Reservation", title: "Reserve Your Table", subtitle: "Book a table, or schedule a pickup or delivery for later." },
  { key: "about", label: "About", title: "About Ovenisto", subtitle: "Pizzas, burgers and more, from our oven to your table." },
  { key: "contact", label: "Contact", title: "Contact Us", subtitle: "Questions, feedback or a big order?" },
  { key: "events", label: "Events", title: "Events & Catering", subtitle: "Birthdays, weddings, office lunches or a family dinner." },
  { key: "kitchen", label: "Kitchen", title: "Inside our Kitchen", subtitle: "How our food gets made." },
];

const BUILT_IN = {
  brandName: "Ovenisto",
  kicker: "Discover the Ovenisto Experience",
  heading1: "Taste the Flame.",
  heading2: "Love the Flavour.",
  text: "Freshly prepared favourites, irresistible deals and delicious moments worth sharing.",
  primaryLabel: "Order Now",
  secondaryLabel: "Explore Menu",
};

/** Fills every empty text box with the words the website already shows, so staff edit real text instead of reading a placeholder. */
function withBuiltInText(c: WebsiteContent): WebsiteContent {
  const titles = { ...c.home.titles };
  for (const s of HOME_SECTIONS) {
    if (!s.title) continue;
    const t = titles[s.key] ?? { title: "", subtitle: "" };
    titles[s.key] = { title: t.title || s.title, subtitle: t.subtitle || s.subtitle || "" };
  }
  const banners = { ...c.banners };
  for (const p of BANNER_PAGES) {
    const b = banners[p.key] ?? { image: null, title: "", subtitle: "" };
    banners[p.key] = { ...b, title: b.title || p.title, subtitle: b.subtitle || p.subtitle };
  }
  return {
    ...c,
    brandName: c.brandName || BUILT_IN.brandName,
    hero: {
      ...c.hero,
      // An empty list shows the built-in photos, so they become real entries: a new photo is added to them, not instead of them.
      images: c.hero.images.length ? c.hero.images : [...BUILT_IN_HERO_PHOTOS],
      kicker: c.hero.kicker || BUILT_IN.kicker,
      heading1: c.hero.heading1 || BUILT_IN.heading1,
      heading2: c.hero.heading2 || BUILT_IN.heading2,
      text: c.hero.text || BUILT_IN.text,
      primaryLabel: c.hero.primaryLabel || BUILT_IN.primaryLabel,
      secondaryLabel: c.hero.secondaryLabel || BUILT_IN.secondaryLabel,
    },
    home: { ...c.home, titles },
    banners,
    legal: {
      privacy: c.legal.privacy.sections.length ? c.legal.privacy : { ...BUILT_IN_LEGAL.privacy, sections: BUILT_IN_LEGAL.privacy.sections.map((x) => ({ ...x })) },
      terms: c.legal.terms.sections.length ? c.legal.terms : { ...BUILT_IN_LEGAL.terms, sections: BUILT_IN_LEGAL.terms.sections.map((x) => ({ ...x })) },
    },
    faqs: c.faqs.length ? c.faqs : BUILT_IN_FAQS.map((f) => ({ ...f })),
  };
}

const errorText =(err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** A dashed dropzone with a preview, Replace and Remove. */
function ImagePick({ label, hint, value, onChange, dark, builtIn }: { label: string; hint: string; value: string | null; onChange: (url: string | null) => void; dark?: boolean; builtIn?: string }) {
  const [busy, setBusy] = useState(false);
  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await siteContentService.uploadImage(file));
    } catch (err) {
      toast.error(errorText(err, "Upload failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <label className={cn("flex h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border text-xs text-muted-foreground hover:border-primary/50 focus-within:ring-2 focus-within:ring-ring", dark ? "bg-foreground text-background" : "bg-muted/20")}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : value ? <img src={value} alt="" className="max-h-16 max-w-[80%] object-contain" /> : builtIn ? <><img src={builtIn} alt="" className="max-h-12 max-w-[80%] rounded object-cover opacity-70" /><span className="text-[10px] font-semibold">Built-in. Click to replace</span></> : <><Upload className="h-5 w-5" />Upload</>}
        <input type="file" accept="image/*" className="sr-only" aria-label={label} disabled={busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">{hint}</p>
        {value && <button type="button" className="shrink-0 text-[11px] font-medium text-destructive hover:underline" onClick={() => onChange(null)}>Remove</button>}
      </div>
    </div>
  );
}

export function WebsiteContentEditor() {
  const { user } = useAuth();
  const canEdit = user?.role === "Admin" || user?.role === "Super Admin";
  const [draft, setDraft] = useState<WebsiteContent | null>(null);
  const [saved, setSaved] = useState("");
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const { data: outlets = [] } = useQuery({ queryKey: ["outlets"], queryFn: () => outletService.getOutlets(), enabled: canEdit });

  useEffect(() => {
    if (!canEdit) return;
    websiteContentService.get()
      .then((raw) => { const c = withBuiltInText(raw); setDraft(c); setSaved(JSON.stringify(c)); })
      .catch(() => setFailed(true));
  }, [canEdit]);

  if (!canEdit) return <p className="py-8 text-center text-sm text-muted-foreground">Only an Admin can change the website's content.</p>;
  if (failed) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't load the website content</AlertTitle>
        <AlertDescription>Reload the page to try again.</AlertDescription>
      </Alert>
    );
  }
  if (!draft) return <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]"><Skeleton className="h-96 rounded-xl" /><Skeleton className="h-96 rounded-xl" /></div>;

  const { hero, announcement, faqs } = draft;
  const setLegal = (k: "privacy" | "terms", patch: Partial<LegalDoc>) => set({ legal: { ...draft.legal, [k]: { ...draft.legal[k], ...patch } } });
  const setLegalSection = (k: "privacy" | "terms", i: number, patch: Partial<LegalDoc["sections"][number]>) => setLegal(k, { sections: draft.legal[k].sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const moveLegal = (k: "privacy" | "terms", i: number, by: number) => {
    const next = [...draft.legal[k].sections];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setLegal(k, { sections: next });
  };
  // The full list in staff's order; sections they never placed follow in the shipped order.
  const homeOrder = [...draft.home.order.filter((k) => HOME_SECTIONS.some((s) => s.key === k)), ...HOME_SECTIONS.map((s) => s.key).filter((k) => !draft.home.order.includes(k))];
  const setHome = (patch: Partial<WebsiteContent["home"]>) => set({ home: { ...draft.home, order: homeOrder, ...patch } });
  const moveHome = (i: number, by: number) => {
    const next = [...homeOrder];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setHome({ order: next });
  };
  const setHomeText = (key: string, patch: { title?: string; subtitle?: string }) =>
    setHome({ titles: { ...draft.home.titles, [key]: { title: "", subtitle: "", ...draft.home.titles[key], ...patch } } });
  const setBanner = (key: string, patch: Partial<WebsiteContent["banners"][string]>) =>
    set({ banners: { ...draft.banners, [key]: { image: null, title: "", subtitle: "", ...draft.banners[key], ...patch } } });
  const setFaq = (i: number, patch: Partial<WebsiteContent["faqs"][number]>) => set({ faqs: faqs.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const moveFaq = (i: number, by: number) => {
    const next = [...faqs];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set({ faqs: next });
  };
  const setNotice = (patch: Partial<WebsiteContent["announcement"]>) => setDraft((p) => (p ? { ...p, announcement: { ...p.announcement, ...patch } } : p));
  const set = (patch: Partial<WebsiteContent>) => setDraft((p) => (p ? { ...p, ...patch } : p));
  const setHero = (patch: Partial<WebsiteContent["hero"]>) => setDraft((p) => (p ? { ...p, hero: { ...p.hero, ...patch } } : p));
  const dirty = JSON.stringify(draft) !== saved;

  const addPhoto = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const url = await siteContentService.uploadImage(file);
      setDraft((p) => (p ? { ...p, hero: { ...p.hero, images: [...p.hero.images, url].slice(0, 5) } } : p));
    } catch (err) {
      toast.error(errorText(err, "Upload failed"));
    } finally {
      setUploading(false);
    }
  };
  const move = (i: number, by: number) => {
    const images = [...hero.images];
    [images[i], images[i + by]] = [images[i + by], images[i]];
    setHero({ images });
  };

  const publish = async () => {
    setSaving(true);
    try {
      const out = await websiteContentService.save(draft);
      setDraft(out);
      setSaved(JSON.stringify(out));
      toast.success("Website updated");
    } catch (err) {
      toast.error(errorText(err, "Couldn't publish"));
    } finally {
      setSaving(false);
    }
  };

  const textField = (key: "kicker" | "heading1" | "heading2" | "primaryLabel" | "secondaryLabel", label: string, max: number) => (
    <Field id={`wc-${key}`} label={label}>
      <Input id={`wc-${key}`} maxLength={max} placeholder={BUILT_IN[key]} value={hero[key]} onChange={(e) => setHero({ [key]: e.target.value })} />
    </Field>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Website content</h2>
          <p className="text-sm text-muted-foreground">Logo, announcement, home page banner, WhatsApp and social links. An empty box keeps what the website already shows.</p>
        </div>
        {user?.role !== "Super Admin" && (
          <Button asChild variant="outline"><Link to="/settings/website"><ArrowLeft className="mr-1.5 h-4 w-4" />Website settings</Link></Button>
        )}
      </div>

      {/* Super Admin has no branch settings page, so this is their way to the posts. */}
      {user?.role === "Super Admin" && <KitchenPostsCard />}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Section icon={ImageIcon} title="Logo" description="PNG or SVG with a clear background works best. Up to 5 MB.">
            <div className="grid gap-4 sm:grid-cols-3">
              <ImagePick label="Main logo" hint="Top of every page." value={draft.logo} onChange={(logo) => set({ logo })} />
              <ImagePick label="For dark background" hint="Footer. Empty uses the main logo." dark value={draft.logoDark} onChange={(logoDark) => set({ logoDark })} />
              <ImagePick label="Browser tab icon" hint="Square picture." value={draft.icon} onChange={(icon) => set({ icon })} />
            </div>
            <Field id="wc-brand" label="Name beside the logo">
              <Input id="wc-brand" maxLength={40} placeholder={BUILT_IN.brandName} value={draft.brandName} onChange={(e) => set({ brandName: e.target.value })} />
            </Field>
            <ToggleRow id="wc-show" label="Show the name beside the logo" hint="Turn off if your logo already has the name in it." checked={draft.showName} onChange={(showName) => set({ showName })} />
          </Section>

          <Section
            icon={Megaphone}
            title="Announcement bar"
            description="A thin strip above the website's menu."
            action={<Switch aria-label="Show the announcement" checked={announcement.on} onCheckedChange={(on) => setNotice({ on })} />}
          >
            <Field id="wc-news" label="Message (80 letters)" hint={announcement.on && !announcement.text.trim() ? "Write a message, or nothing shows." : undefined}>
              <Input id="wc-news" maxLength={80} placeholder="e.g. Free delivery this weekend" value={announcement.text} onChange={(e) => setNotice({ text: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="wc-news-link" label="Opens (optional)" hint="A website page, like /menu or /events.">
                <Input id="wc-news-link" maxLength={100} placeholder="/menu" value={announcement.link} onChange={(e) => setNotice({ link: e.target.value })} />
              </Field>
              <Field id="wc-news-until" label="Show until (optional)" hint="The last day it shows.">
                <DatePicker id="wc-news-until" clearable placeholder="No end date" value={announcement.until} onChange={(until) => setNotice({ until })} />
              </Field>
            </div>
          </Section>

          <Section icon={ImageIcon} title="Hero" description="The big banner at the top of the home page.">
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Photos, shown in this order (up to 5)</p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {hero.images.map((src, i) => (
                  <div key={src} className="overflow-hidden rounded-xl border border-border/70">
                    <img src={src} alt={`Banner ${i + 1}`} className="h-24 w-full object-cover" />
                    <div className="flex gap-1 p-1.5">
                      <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move earlier"><ArrowLeft className="h-4 w-4" /></Button>
                      <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === hero.images.length - 1} onClick={() => move(i, 1)} aria-label="Move later"><ArrowRight className="h-4 w-4" /></Button>
                      <Button type="button" variant="ghost" size="icon" className="ml-auto h-8 w-8 text-destructive" onClick={() => setHero({ images: hero.images.filter((_, x) => x !== i) })} aria-label="Remove photo"><X className="h-4 w-4" /></Button>
                    </div>
                  </div>
                ))}
                {hero.images.length < 5 && (
                  <label className={cn("flex cursor-pointer", hero.images.length === 0 ? "min-h-[5rem]" : "min-h-[8.5rem]", " flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border bg-muted/20 text-xs text-muted-foreground hover:border-primary/50 focus-within:ring-2 focus-within:ring-ring")}>
                    {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Upload className="h-5 w-5" />Add photo</>}
                    <input type="file" accept="image/*" className="sr-only" aria-label="Add a banner photo" disabled={uploading} onChange={(e) => { addPhoto(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                )}
              </div>
              {hero.images.length === 0 && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    {BUILT_IN_HERO_PHOTOS.map((src, i) => (
                      <div key={src} className="relative overflow-hidden rounded-xl border border-dashed border-border/70">
                        <img src={src} alt={`Built-in banner ${i + 1}`} className="h-20 w-full object-cover opacity-80" />
                        <span className="absolute left-1.5 top-1.5 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-semibold">Built-in</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground">These are the photos the website shows now. Add your own and they replace these.</p>
                </>
              )}
            </div>
            {textField("kicker", "Small line on top", 60)}
            <div className="grid gap-4 sm:grid-cols-2">
              {textField("heading1", "Heading, line 1", 40)}
              {textField("heading2", "Heading, line 2 (accent)", 40)}
            </div>
            <Field id="wc-text" label="Text under the heading">
              <Textarea id="wc-text" rows={2} maxLength={200} placeholder={BUILT_IN.text} value={hero.text} onChange={(e) => setHero({ text: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {textField("primaryLabel", "Main button", 24)}
              {textField("secondaryLabel", "Second button", 24)}
            </div>
          </Section>

          <Section icon={LayoutList} title="Home sections" description="Show, hide, reorder and re-word the sections under the home page banner. A section with nothing to show (no deals, no dishes) stays out by itself.">
            {homeOrder.map((key, i) => {
              const meta = HOME_SECTIONS.find((s) => s.key === key)!;
              const on = !draft.home.hidden.includes(key);
              const text = draft.home.titles[key] ?? { title: "", subtitle: "" };
              return (
                <div key={key} className="space-y-3 rounded-xl border border-border/70 p-3">
                  <div className="flex items-center gap-2">
                    <span className="w-6 text-xs font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                    <span className="min-w-0 flex-1 text-sm font-semibold">{meta.label}</span>
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => moveHome(i, -1)} aria-label={`Move ${meta.label} up`}><ArrowUp className="h-4 w-4" /></Button>
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === homeOrder.length - 1} onClick={() => moveHome(i, 1)} aria-label={`Move ${meta.label} down`}><ArrowDown className="h-4 w-4" /></Button>
                    <Switch aria-label={`Show ${meta.label}`} checked={on} onCheckedChange={(v) => setHome({ hidden: v ? draft.home.hidden.filter((k) => k !== key) : [...draft.home.hidden, key] })} />
                  </div>
                  {meta.title && on && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field id={`wc-h-${key}-t`} label="Heading"><Input id={`wc-h-${key}-t`} maxLength={60} placeholder={meta.title} value={text.title} onChange={(e) => setHomeText(key, { title: e.target.value })} /></Field>
                      {meta.subtitle && <Field id={`wc-h-${key}-s`} label="Line under it"><Input id={`wc-h-${key}-s`} maxLength={160} placeholder={meta.subtitle} value={text.subtitle} onChange={(e) => setHomeText(key, { subtitle: e.target.value })} /></Field>}
                    </div>
                  )}
                </div>
              );
            })}
          </Section>

          {([["privacy", "Privacy policy"], ["terms", "Terms of use"]] as const).map(([k, label]) => {
            const doc = draft.legal[k];
            return (
              <Section
                key={k}
                icon={ScrollText}
                title={label}
                description="Plain text. A blank line starts a new paragraph; lines starting with a dash and a space make a list. With no sections here, the website shows its built-in draft."
                action={<Button type="button" size="sm" variant="outline" disabled={doc.sections.length >= 15} onClick={() => setLegal(k, { sections: [...doc.sections, { title: "", body: "" }] })}><Plus className="mr-1 h-4 w-4" />Add section</Button>}
              >
                <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
                  <Field id={`wc-${k}-up`} label="Last updated"><Input id={`wc-${k}-up`} maxLength={40} placeholder="e.g. 14 October 2026" value={doc.updated} onChange={(e) => setLegal(k, { updated: e.target.value })} /></Field>
                  <Field id={`wc-${k}-intro`} label="Opening line"><Input id={`wc-${k}-intro`} maxLength={500} value={doc.intro} onChange={(e) => setLegal(k, { intro: e.target.value })} /></Field>
                </div>
                {doc.sections.map((s, i) => (
                  <div key={i} className="space-y-3 rounded-xl border border-border/70 p-3">
                    <Field id={`wc-${k}-t-${i}`} label={`Section ${i + 1} title`}><Input id={`wc-${k}-t-${i}`} maxLength={80} value={s.title} onChange={(e) => setLegalSection(k, i, { title: e.target.value })} /></Field>
                    <Field id={`wc-${k}-b-${i}`} label="Text"><Textarea id={`wc-${k}-b-${i}`} rows={5} maxLength={3000} value={s.body} onChange={(e) => setLegalSection(k, i, { body: e.target.value })} /></Field>
                    <div className="flex justify-end gap-1">
                      <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => moveLegal(k, i, -1)} aria-label={`Move ${label} section ${i + 1} up`}><ArrowUp className="h-4 w-4" /></Button>
                      <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === doc.sections.length - 1} onClick={() => moveLegal(k, i, 1)} aria-label={`Move ${label} section ${i + 1} down`}><ArrowDown className="h-4 w-4" /></Button>
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setLegal(k, { sections: doc.sections.filter((_, j) => j !== i) })} aria-label={`Delete ${label} section ${i + 1}`}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </div>
                ))}
                {doc.sections.length === 0 && <p className="text-sm text-muted-foreground">No text of your own yet: the website shows its built-in draft.</p>}
              </Section>
            );
          })}

          <Section icon={ImageIcon} title="Events photos" description="The three pictures beside the Events section on the home page. An empty one keeps the built-in photo.">
            <div className="grid gap-4 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <ImagePick key={i} label={i === 0 ? "Big photo" : `Small photo ${i}`} hint={i === 0 ? "Left, tall." : "Right."} builtIn={BUILT_IN_EVENT_PHOTOS[i]} value={draft.home.eventPhotos[i] || null} onChange={(url) => { const next = [0, 1, 2].map((j) => (j === i ? url ?? "" : draft.home.eventPhotos[j] ?? "")); while (next.length && !next[next.length - 1]) next.pop(); setHome({ eventPhotos: next }); }} />
              ))}
            </div>
          </Section>

          <Section icon={ImageIcon} title="Page banners" description="The photo, heading and line at the top of each page. An empty box keeps what the page already shows.">
            {BANNER_PAGES.map((p) => {
              const b = draft.banners[p.key] ?? { image: null, title: "", subtitle: "" };
              return (
                <div key={p.key} className="grid gap-4 rounded-xl border border-border/70 p-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
                  <ImagePick label={`${p.label} photo`} hint="Wide photo works best." builtIn={BUILT_IN_BANNER_PHOTOS[p.key]} value={b.image} onChange={(image) => setBanner(p.key, { image })} />
                  <div className="space-y-3">
                    <Field id={`wc-b-${p.key}-t`} label="Heading"><Input id={`wc-b-${p.key}-t`} maxLength={40} placeholder={p.title} value={b.title} onChange={(e) => setBanner(p.key, { title: e.target.value })} /></Field>
                    <Field id={`wc-b-${p.key}-s`} label="Line under it"><Input id={`wc-b-${p.key}-s`} maxLength={120} placeholder={p.subtitle} value={b.subtitle} onChange={(e) => setBanner(p.key, { subtitle: e.target.value })} /></Field>
                  </div>
                </div>
              );
            })}
          </Section>

          <Section
            icon={HelpCircle}
            title="Questions and answers"
            description="Shown on the Contact page. With none here, the website keeps its built-in questions."
            action={<Button type="button" size="sm" variant="outline" disabled={faqs.length >= 12} onClick={() => set({ faqs: [...faqs, { q: "", a: "" }] })}><Plus className="mr-1 h-4 w-4" />Add question</Button>}
          >
            {faqs.length === 0 && (
              <div className="space-y-2 rounded-xl border border-dashed border-border/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Built-in questions the website shows now</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => set({ faqs: BUILT_IN_FAQS.map((f) => ({ ...f })) })}>Edit these</Button>
                </div>
                {BUILT_IN_FAQS.map((f) => (
                  <div key={f.q} className="text-sm"><p className="font-medium">{f.q}</p><p className="text-muted-foreground">{f.a}</p></div>
                ))}
              </div>
            )}
            {faqs.map((f, i) => (
              <div key={i} className="space-y-3 rounded-xl border border-border/70 p-3">
                <Field id={`wc-faq-q-${i}`} label="Question"><Input id={`wc-faq-q-${i}`} maxLength={120} value={f.q} onChange={(e) => setFaq(i, { q: e.target.value })} /></Field>
                <Field id={`wc-faq-a-${i}`} label="Answer"><Textarea id={`wc-faq-a-${i}`} rows={2} maxLength={500} value={f.a} onChange={(e) => setFaq(i, { a: e.target.value })} /></Field>
                <div className="flex justify-end gap-1">
                  <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => moveFaq(i, -1)} aria-label="Move question up"><ArrowUp className="h-4 w-4" /></Button>
                  <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={i === faqs.length - 1} onClick={() => moveFaq(i, 1)} aria-label="Move question down"><ArrowDown className="h-4 w-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => set({ faqs: faqs.filter((_, j) => j !== i) })} aria-label="Delete question"><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
            ))}
            {faqs.some((f) => !f.q.trim() || !f.a.trim()) && <p className="text-xs text-muted-foreground">A question without an answer (or the reverse) is not shown on the website.</p>}
          </Section>

          <Section icon={MessageCircle} title="WhatsApp, per branch" description="The website's WhatsApp button follows the branch the customer picked.">
            <div className="grid gap-4 sm:grid-cols-2">
              {outlets.map((o) => (
                <Field key={o.id} id={`wc-wa-${o.id}`} label={o.name} hint="Empty = the current default number.">
                  <Input id={`wc-wa-${o.id}`} inputMode="tel" maxLength={17} placeholder="0300-1234567" value={draft.whatsapp[o.id] ?? ""} onChange={(e) => set({ whatsapp: { ...draft.whatsapp, [o.id]: e.target.value } })} />
                </Field>
              ))}
            </div>
          </Section>

          <Section icon={Share2} title="Social links" description="Icons in the website footer. An empty box hides that icon.">
            <div className="grid gap-4 sm:grid-cols-2">
              {([["facebook", "Facebook"], ["instagram", "Instagram"], ["tiktok", "TikTok"], ["youtube", "YouTube"]] as const).map(([key, label]) => (
                <Field key={key} id={`wc-${key}`} label={label}>
                  <Input id={`wc-${key}`} type="url" maxLength={200} placeholder="https://..." value={draft.social[key]} onChange={(e) => set({ social: { ...draft.social, [key]: e.target.value } })} />
                </Field>
              ))}
            </div>
          </Section>
        </div>

        <Card className="p-3 shadow-sm">
          <p className="text-sm font-semibold">Preview</p>
          <p className="mb-2 text-xs text-muted-foreground">What visitors see after you publish.</p>
          <div className="overflow-hidden rounded-xl border border-border">
            {announcement.on && announcement.text.trim() && <p className="break-words bg-primary px-3 py-1.5 text-center text-[11px] font-semibold text-primary-foreground">{announcement.text}</p>}
            <div className="flex items-center gap-2 bg-card px-3 py-2">
              {draft.logo ? <img src={draft.logo} alt="" className="h-6 max-w-[90px] object-contain" /> : <span className="h-6 w-6 rounded-md bg-primary" />}
              {draft.showName && <span className="text-sm font-bold text-primary">{draft.brandName || BUILT_IN.brandName}</span>}
            </div>
            <div className="relative bg-[#140c08] px-4 py-6 text-white">
              <img src={hero.images[0] || BUILT_IN_HERO_PHOTOS[0]} alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" />
              <div className="relative space-y-1.5">
                <p className="text-[9px] font-semibold uppercase tracking-widest">{hero.kicker || BUILT_IN.kicker}</p>
                <p className="text-2xl font-bold leading-tight">{hero.heading1 || BUILT_IN.heading1}<br /><span className="text-primary">{hero.heading2 || BUILT_IN.heading2}</span></p>
                <p className="text-[11px] leading-relaxed">{hero.text || BUILT_IN.text}</p>
                <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] font-semibold">
                  <span className="rounded-full bg-primary px-3 py-1 text-primary-foreground">{hero.primaryLabel || BUILT_IN.primaryLabel}</span>
                  <span className="rounded-full border border-white px-3 py-1">{hero.secondaryLabel || BUILT_IN.secondaryLabel}</span>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/95 px-4 py-3 shadow-lg backdrop-blur">
        <span className={cn("text-xs font-medium", dirty ? "text-primary" : "text-muted-foreground")}>{dirty ? "Not published yet" : "Website is up to date"}</span>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!dirty || saving} onClick={() => setDraft(JSON.parse(saved))}>Discard</Button>
          <Button className="gradient-primary text-primary-foreground" disabled={!dirty || saving || uploading} onClick={publish}>{saving ? "Publishing…" : "Publish to website"}</Button>
        </div>
      </div>
    </div>
  );
}
