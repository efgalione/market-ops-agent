import { LoaderIcon as LoaderCircleIcon } from "@solar-icons/react/linear/loader";
import * as React from "react";

import { cn } from "cn";

interface AgentStatusProps extends React.ComponentProps<"section"> {
  detail?: string;
  title: string;
}

function AgentStatus({
  className,
  detail,
  title,
  ...props
}: AgentStatusProps) {
  return (
    <section
      data-slot="agent-status"
      className={cn(
        "rounded-[16px] bg-card p-3 font-sans text-sm font-[450] tracking-[-0.05px] text-muted-foreground shadow-card",
        className
      )}
      {...props}
    >
      <header className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-muted text-muted-foreground">
          <LoaderCircleIcon
            aria-hidden="true"
            className="size-4 animate-spin motion-reduce:animate-none"
          />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate card-heading">{title}</h3>
          {detail ? (
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {detail}
            </p>
          ) : null}
        </div>
      </header>
    </section>
  );
}

export { AgentStatus };
export type { AgentStatusProps };
