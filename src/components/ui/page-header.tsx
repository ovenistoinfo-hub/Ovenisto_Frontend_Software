import * as React from "react";

interface PageHeaderProps {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ icon, title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="flex grow flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-6">
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
        {icon && (
          <div className="h-11 w-11 rounded-xl bg-primary/10 ring-1 ring-primary/20 flex items-center justify-center text-primary shrink-0">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight leading-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto max-sm:[&>:is(a,button,div)]:grow max-sm:[&>:is(a,div)>:is(a,button)]:grow max-sm:[&>a>button]:w-full">{actions}</div>}
    </div>
  );
}
