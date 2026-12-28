import * as React from "react";

import { cn } from "cn";

interface MessageBubbleProps extends React.ComponentProps<"div"> {
  from?: "assistant" | "user";
}

function MessageBubble({
  children,
  className,
  from = "assistant",
  ...props
}: MessageBubbleProps) {
  const isUser = from === "user";

  return (
    <div
      data-slot="message-bubble"
      className={cn(
        "flex w-full",
        isUser ? "justify-end" : "justify-start",
        className
      )}
      {...props}
    >
      <div
        className={cn(
          "min-w-0 max-w-[94%] sm:max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 shadow-card break-words",
          isUser
            ? "bg-primary text-primary-foreground"
            : "bg-card text-foreground"
        )}
      >
        {children}
      </div>
    </div>
  );
}

export { MessageBubble };
export type { MessageBubbleProps };
