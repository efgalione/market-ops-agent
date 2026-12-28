import { CheckCircleIcon as CheckIcon } from "@solar-icons/react/linear/check-circle";
import * as React from "react";

import { cn } from "cn";

interface AgentActivityItem {
  id: string;
  label: string;
  status: "complete";
}

interface AgentActivityProps extends React.ComponentProps<"ol"> {
  items: AgentActivityItem[];
}

function AgentActivity({
  className,
  items,
  ...props
}: AgentActivityProps) {
  return (
    <ol
      data-slot="agent-activity"
      className={cn(
        "flex flex-col gap-1 rounded-[16px] bg-card p-3 font-sans text-sm font-[450] tracking-[-0.05px] text-muted-foreground shadow-card",
        className
      )}
      {...props}
    >
      {items.map((item) => (
        <li key={item.id} className="flex items-start gap-2 rounded-md px-2 py-1.5">
          <CheckIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
          />
          <span className="min-w-0 break-words">{item.label}</span>
          <span className="sr-only">Completado</span>
        </li>
      ))}
    </ol>
  );
}

export { AgentActivity };
export type { AgentActivityItem, AgentActivityProps };
