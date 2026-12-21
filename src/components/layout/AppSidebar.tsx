import { useCallback, useState } from "react";
import { useLocation, Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Flame, LogOut } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarGroupContent,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem,
  SidebarHeader, SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { useModuleEvents } from "@/hooks/use-module-events";
import { cancellationRequestService } from "@/services/cancellationRequest.service";
import { api } from "@/services/api";
import { useWebsiteOrders } from "@/hooks/useWebsiteOrders";
import { usePendingWebsiteReservations } from "@/hooks/usePendingWebsiteReservations";
import { isNavActive, useNavFolders, visibleNavSections } from "./navSections";

const CANCELLATION_REQUEST_EVENTS = ["cancellationRequest:created", "cancellationRequest:updated"] as const;

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const { logout, hasPermission, user } = useAuth();

  const canReviewCancellations = hasPermission("cancellation-requests");
  const [pendingCancelCount, setPendingCancelCount] = useState(0);
  const refreshPendingCancelCount = useCallback(() => {
    // useModuleEvents has no enabled flag, so the permission check lives here — a user
    // who can't review cancellations must not fire this request from the event path.
    if (!canReviewCancellations) return;
    api.clearCache('/cancellation-requests');
    cancellationRequestService.list({ status: "pending" })
      .then(r => setPendingCancelCount(r.length))
      .catch(() => {});
  }, [canReviewCancellations]);

  // The badge tracks the same push events as the approver inbox, so it moves the moment
  // a request is raised or reviewed rather than lagging a poll interval behind. The poll
  // stays as the floor for a socket that never connects, but can now be much slower.
  useModuleEvents(CANCELLATION_REQUEST_EVENTS, refreshPendingCancelCount);
  useVisiblePolling(refreshPendingCancelCount, 120000, canReviewCancellations);

  const { pendingCount: websitePendingCount } = useWebsiteOrders();
  const { pendingCount: reservationRequestCount } = usePendingWebsiteReservations();

  const isActive = (url?: string) => isNavActive(location.pathname, url);
  const sections = visibleNavSections(user?.role, hasPermission);
  const folders = useNavFolders(sections, location.pathname);

  return (
    <Sidebar collapsible="icon" className="border-r border-border bg-card">
      <SidebarHeader className={cn("sticky top-0 z-20 bg-card border-b border-border", collapsed ? "justify-center px-2 py-5" : "px-4 py-5")}>
        <Link
          to="/"
          className={cn("flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90", collapsed && "justify-center")}
        >
          <Flame className="h-7 w-7 text-primary shrink-0" />
          {!collapsed && <span className="text-xl font-bold text-primary tracking-tight">Ovenisto</span>}
        </Link>
      </SidebarHeader>

      <SidebarContent className="overflow-y-auto">
        {sections.map((section) => {
          // The icon-only rail has no room for folder names, so it lists every item.
          const open = collapsed || folders.isOpen(section);
          return (
            <SidebarGroup key={section.label} className="py-1">
              {!collapsed && (
                <SidebarGroupLabel asChild className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                  <button type="button" aria-expanded={open} onClick={() => folders.toggle(section)} className="w-full justify-between hover:text-foreground hover:bg-muted/60 motion-safe:transition-all motion-safe:active:scale-[0.98]">
                    {section.label}
                    <ChevronDown className={cn("h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-200", !open && "-rotate-90")} />
                  </button>
                </SidebarGroupLabel>
              )}
              {open && (
              <SidebarGroupContent>
                <SidebarMenu>
                  {section.items.map((item: any) =>
                    "children" in item && item.children ? (
                      <CollapsibleMenuItem key={item.title} item={item} collapsed={collapsed} isActive={isActive} />
                    ) : (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton asChild className={cn(
                          "transition-all rounded-md motion-safe:active:scale-[0.98]",
                          isActive(item.url) && "bg-sidebar-accent text-sidebar-accent-foreground font-medium border-l-[3px] border-primary"
                        )}>
                          <Link to={item.url!} className="flex items-center gap-2">
                            <item.icon className="h-4 w-4 shrink-0" />
                            {!collapsed && <span className="flex-1">{item.title}</span>}
                            {item.isNew && !collapsed && <Badge className="h-4 px-1.5 text-[10px] leading-none">New</Badge>}
                            {item.url === "/cancellation-requests" && pendingCancelCount > 0 && !collapsed && (
                              <Badge variant="destructive" className="h-4 min-w-4 px-1 text-[10px] leading-none">
                                {pendingCancelCount}
                              </Badge>
                            )}
                            {item.url === "/order-status" && websitePendingCount > 0 && !collapsed && (
                              <Badge variant="destructive" className="h-4 min-w-4 px-1 text-[10px] leading-none" title="Website orders waiting for approval">
                                {websitePendingCount}
                              </Badge>
                            )}
                            {item.url === "/reservations" && reservationRequestCount > 0 && !collapsed && (
                              <Badge variant="destructive" className="h-4 min-w-4 px-1 text-[10px] leading-none" title="Website booking requests waiting">
                                {reservationRequestCount}
                              </Badge>
                            )}
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )
                  )}
                </SidebarMenu>
              </SidebarGroupContent>
              )}
            </SidebarGroup>
          );
        })}
      </SidebarContent>

      <SidebarFooter className="sticky bottom-0 z-20 bg-card border-t border-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={logout} className="text-destructive hover:bg-destructive/10 rounded-md">
              <LogOut className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Logout</span>}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

function CollapsibleMenuItem({ item, collapsed, isActive }: { item: any; collapsed: boolean; isActive: (url?: string) => boolean }) {
  const { hasPermission } = useAuth();
  const visibleChildren = item.children?.filter((c: any) => !c.module || hasPermission(c.module)) || [];
  const hasActiveChild = visibleChildren.some((c: any) => isActive(c.url));
  const [open, setOpen] = useState(hasActiveChild);
  const Icon = item.icon;

  if (visibleChildren.length === 0) return null;

  if (collapsed) {
    return (
      <SidebarMenuItem>
        <HoverCard openDelay={100} closeDelay={200}>
          <HoverCardTrigger asChild>
            <SidebarMenuButton className={cn(hasActiveChild && "bg-sidebar-accent text-sidebar-accent-foreground")}>
              <Icon className="h-4 w-4 shrink-0" />
            </SidebarMenuButton>
          </HoverCardTrigger>
          <HoverCardContent side="right" align="start" className="w-48 p-1">
            <p className="text-xs font-semibold text-muted-foreground px-2 py-1">{item.title}</p>
            {visibleChildren.map((child: any) => (
              <Link
                key={child.title}
                to={child.url}
                className={cn(
                  "block px-2 py-1.5 text-sm rounded-md hover:bg-muted transition-colors",
                  isActive(child.url) && "bg-sidebar-accent text-primary font-medium"
                )}
              >
                {child.title}
              </Link>
            ))}
          </HoverCardContent>
        </HoverCard>
      </SidebarMenuItem>
    );
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton className={cn("justify-between", hasActiveChild && "text-primary font-medium")}>
            <span className="flex items-center gap-2">
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.title}</span>
            </span>
            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {visibleChildren.map((child: any) => (
              <SidebarMenuSubItem key={child.title}>
                <SidebarMenuSubButton asChild className={cn(
                  isActive(child.url) && "bg-sidebar-accent text-primary font-medium"
                )}>
                  <Link to={child.url}>{child.title}</Link>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}
