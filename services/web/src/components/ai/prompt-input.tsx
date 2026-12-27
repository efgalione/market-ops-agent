import { ArrowUpIcon } from '@solar-icons/react/linear/arrow-up'
import { LoaderIcon as LoaderCircleIcon } from '@solar-icons/react/linear/loader'
import * as React from 'react'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from 'cn'

interface PromptInputProps extends Omit<React.ComponentProps<'form'>, 'onSubmit'> {
  defaultValue?: string
  onSubmit?: (value: string) => void
  onValueChange?: (value: string) => void
  disabled?: boolean
  pending?: boolean
  placeholder?: string
  value?: string
}

function PromptInput({
  className,
  defaultValue = '',
  onValueChange,
  value: valueProp,
  onSubmit,
  disabled = false,
  pending = false,
  placeholder = 'Ask a question about household shopping…',
  ...props
}: PromptInputProps) {
  const [internalValue, setInternalValue] = useState(defaultValue)
  const value = valueProp ?? internalValue
  const setValue = (next: string) => {
    if (valueProp === undefined) setInternalValue(next)
    onValueChange?.(next)
  }
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  function resizeTextarea(element: HTMLTextAreaElement) {
    element.style.height = '0px'
    element.style.height = `${Math.min(element.scrollHeight, 240)}px`
  }

  function submitPrompt() {
    const prompt = value.trim()
    if (!prompt || pending) return
    onSubmit?.(prompt)
    setValue('')
    if (textareaRef.current) textareaRef.current.style.height = '0px'
  }

  return (
    <form
      data-slot="prompt-input"
      className={cn(
        'w-full rounded-[16px] border-[0.5px] border-border bg-card p-2.5 shadow-[0_1px_0_rgb(0_0_0/0.04),0_6px_8px_-6px_rgb(0_0_0/0.08)] dark:border-transparent',
        className,
      )}
      onSubmit={(event) => {
        event.preventDefault()
        submitPrompt()
      }}
      {...props}
    >
      <Textarea
        ref={textareaRef}
        aria-label="Message"
        disabled={disabled || pending}
        className="min-h-18 resize-none rounded-md border-0 bg-transparent px-2 py-1.5 text-[15px]/6 font-[450] tracking-normal shadow-none placeholder:font-normal focus-visible:ring-0 md:text-[15px]/6 dark:bg-transparent"
        onChange={(event) => {
          setValue(event.target.value)
          resizeTextarea(event.target)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            submitPrompt()
          }
        }}
        placeholder={placeholder}
        rows={1}
        value={value}
      />
      <div className="flex items-center justify-between gap-2 pt-2">
        <p className="px-2 text-xs text-muted-foreground">
          Replies are based on available household price information.
        </p>
        <Button
          aria-label={pending ? 'Sending message' : 'Send message'}
          className="rounded-full border-0 bg-primary bg-linear-to-b from-[color-mix(in_oklch,var(--primary),var(--primary-foreground)_30%)] to-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_2px_rgba(0,0,0,0.18)] shadow-none hover:brightness-110 dark:bg-none"
          variant="default"
          disabled={disabled || pending || !value.trim()}
          size="icon-lg"
          type="submit"
        >
          {pending ? (
            <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <ArrowUpIcon aria-hidden="true" className="size-4" />
          )}
        </Button>
      </div>
    </form>
  )
}

export { PromptInput }
export type { PromptInputProps }
