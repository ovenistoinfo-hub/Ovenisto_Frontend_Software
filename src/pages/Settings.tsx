import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Settings as SettingsIcon } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/ui/page-header";
import { WebsiteSettingsTab } from "@/components/settings/WebsiteSettingsTab";
import { GeneralSettingsTab } from "@/components/settings/GeneralSettingsTab";
import { CrmSettingsTab } from "@/components/settings/CrmSettingsTab";
import { WebsiteContentEditor } from "@/components/settings/WebsiteContentEditor";
import { BranchWifiTab } from "@/components/settings/BranchWifiTab";
import { TaxTab } from "@/components/settings/TaxTab";
import { WarehousesTab } from "@/components/settings/WarehousesTab";
import KitchenPosts from "@/pages/KitchenPosts";

const tabSlugMap: Record<string, string> = {
  general: "",
  "self-order": "self-order",
  warehouses: "warehouses",
  website: "website",
  crm: "crm",
  wifi: "wifi",
  tax: "tax",
};
const slugTabMap: Record<string, string> = {
  "": "general",
  "website/content": "website",
  "website/posts": "website",
  "self-order": "self-order",
  warehouses: "warehouses",
  website: "website",
  crm: "crm",
  wifi: "wifi",
  tax: "tax",
};

const INTRO: Record<string, string> = {
  general: "How this branch appears on bills and takes payment.",
  warehouses: "Where stock is kept.",
  website: "What customers see and do on the website.",
  crm: "Customer groups and loyalty points.",
  wifi: "Where staff can sign in from.",
  tax: "Sending this branch's bills to the tax authority.",
};

const SettingsPage = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const pathSlug = location.pathname.split("/settings/")[1] || "";
  const initialTab = slugTabMap[pathSlug] || "general";
  const { user, hasPermission } = useAuth();
  const canWifi = hasPermission("branch-network");
  const canTax = hasPermission("tax-authority");

  const [tab, setTab] = useState(initialTab);

  // AppLayout's <main> is overflow-auto but as tall as the page, so a sticky save bar sticks to it and never
  // follows the window. Letting it overflow here makes the bars on these tabs stay at the bottom of the screen.
  useEffect(() => {
    const main = document.querySelector("main");
    main?.classList.add("overflow-visible");
    return () => main?.classList.remove("overflow-visible");
  }, []);

  useEffect(() => {
    if (user?.role === "Super Admin") {
      if (location.pathname === '/settings' || location.pathname === '/settings/' || location.pathname === '/settings/website' || location.pathname.startsWith('/settings/crm')) {
        navigate('/settings/warehouses', { replace: true });
      }
    }
    if (user && !canWifi && location.pathname.startsWith('/settings/wifi')) navigate('/settings', { replace: true });
    if (user && !canTax && location.pathname.startsWith('/settings/tax')) navigate('/settings', { replace: true });
  }, [user, canWifi, canTax, location.pathname, navigate]);

  useEffect(() => {
    const slug = location.pathname.split("/settings/")[1] || "";
    const mapped = slugTabMap[slug] || "general";
    setTab(mapped);
  }, [location.pathname]);

  const handleTabChange = (newTab: string) => {
    setTab(newTab);
    // Super Admin has no branch, so the only website page for them is the chain-wide content.
    const slug = newTab === "website" && user?.role === "Super Admin" ? "website/content" : tabSlugMap[newTab] || "";
    navigate(`/settings${slug ? "/" + slug : ""}`, { replace: true });
  };

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={handleTabChange} className="space-y-6">
        <PageHeader
          icon={<SettingsIcon className="h-5 w-5" />}
          title="Settings"
          subtitle={pathSlug === "website/posts" ? "Website, then Blog posts." : INTRO[tab]}
          actions={
          <TabsList className="h-auto flex-wrap justify-start">
            {user?.role !== "Super Admin" && <TabsTrigger value="general">General</TabsTrigger>}
            <TabsTrigger value="warehouses">Warehouses</TabsTrigger>
            <TabsTrigger value="website">Website</TabsTrigger>
            {user?.role !== "Super Admin" && <TabsTrigger value="crm">CRM</TabsTrigger>}
            {canTax && <TabsTrigger value="tax">Tax</TabsTrigger>}
            {canWifi && <TabsTrigger value="wifi">Branch Wi-Fi</TabsTrigger>}
          </TabsList>
          }
        />

        {/* General Tab */}
        {user?.role !== "Super Admin" && (
          <TabsContent value="general"><GeneralSettingsTab /></TabsContent>
        )}

        {/* Warehouses Tab */}
        <TabsContent value="warehouses"><WarehousesTab /></TabsContent>
        <TabsContent value="website">
          {pathSlug === "website/content" ? <WebsiteContentEditor /> : pathSlug === "website/posts" ? <KitchenPosts /> : user?.role !== "Super Admin" && <WebsiteSettingsTab />}
        </TabsContent>
        {user?.role !== "Super Admin" && <TabsContent value="crm"><CrmSettingsTab /></TabsContent>}
        {canTax && <TabsContent value="tax"><TaxTab /></TabsContent>}
        {canWifi && <TabsContent value="wifi"><BranchWifiTab /></TabsContent>}
      </Tabs>
    </div>
  );
};
export default SettingsPage;
