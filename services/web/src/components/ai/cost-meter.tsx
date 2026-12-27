import { DollarMinimalisticIcon as CoinsIcon } from '@solar-icons/react/linear/dollar-minimalistic'
import * as React from 'react'

import { cn } from 'cn'

interface CostMeterProps extends React.ComponentProps<'section'> {
  amount: string
  currency: string
}

function CostMeter({ amount, className, currency, ...props }: CostMeterProps) {
  return (
    <section
      aria-label={`Estimated shopping total: ${amount} ${currency}`}
      data-slot="cost-meter"
      className={cn(
        'rounded-[16px] bg-card p-5 font-sans text-sm font-[450] tracking-[-0.05px] text-muted-foreground shadow-card',
        className,
      )}
      {...props}
    >
      <header className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-foreground/6 text-muted-foreground">
          <CoinsIcon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm leading-5 font-medium text-muted-foreground">
            Estimated shopping total
          </h3>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
            <span className="text-[22px] leading-7 font-medium tracking-[-0.02em] text-foreground">
              {amount}
            </span>
            <span className="text-sm text-muted-foreground">{currency}</span>
          </p>
        </div>
      </header>
    </section>
  )
}

export { CostMeter }
export type { CostMeterProps }
