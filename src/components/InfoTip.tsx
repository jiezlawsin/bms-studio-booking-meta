import { cn } from "@/lib/utils";

/** Small ⓘ with the explanation in a hover bubble, so cards carry no instruction text. */
export function InfoTip({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn("group relative inline-flex shrink-0", className)} tabIndex={0}>
      <span className="grid h-[15px] w-[15px] cursor-help place-items-center rounded-full border border-current font-mono text-[9px] font-semibold leading-none opacity-60">i</span>
      <span className="pointer-events-none absolute right-0 top-[calc(100%+6px)] z-30 w-56 rounded-[10px] bg-ink px-2.5 py-2 text-[11.5px] font-medium normal-case leading-snug tracking-normal text-bg opacity-0 shadow-lift transition group-hover:opacity-100 group-focus:opacity-100">
        {text}
      </span>
    </span>
  );
}
