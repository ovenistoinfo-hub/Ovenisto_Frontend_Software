import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Camera } from "lucide-react";
import { kitchenPostService } from "@/services/siteContent.service";

/** Opens the kitchen posts page inside Website settings. */
export function KitchenPostsCard() {
  const { data: posts } = useQuery({ queryKey: ["kitchen-posts"], queryFn: () => kitchenPostService.list() });
  const shown = posts?.filter((p) => p.isPublished).length ?? 0;
  return (
    <Link to="/settings/website/posts" className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card px-4 py-3 shadow-sm transition-colors hover:border-primary/50">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20"><Camera className="h-4 w-4" /></span>
      <span className="min-w-[60%] flex-1">
        <span className="block text-sm font-semibold">Kitchen posts</span>
        <span className="block text-xs text-muted-foreground">Photos, videos and stories under “Inside our kitchen”, for every branch.</span>
      </span>
      {posts && <span className="text-xs text-muted-foreground">{shown} on the website, {posts.length - shown} hidden</span>}
      <span className="text-sm font-semibold text-primary">Manage</span>
    </Link>
  );
}
