import {
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";
import { humanizeKey } from "@/pages/admin/ui/friendly";

/**
 * Admin design-system primitives — shadcn/ui structure (Radix + Tailwind + CVA)
 * styled against the existing Boss Clinician brand tokens rather than shadcn's
 * default CSS variables. That keeps the admin visually part of the same product
 * as the marketing site and avoids a second, competing token layer.
 */

/* ------------------------------------------------------------------ Button */

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-all duration-150 disabled:pointer-events-none disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-gold-foil font-bold text-night-deep hover:bg-[var(--accent-hover)] active:brightness-95",
        secondary:
          "border border-hairline bg-white/[0.04] text-ink hover:border-gold/45 hover:bg-white/[0.08]",
        ghost: "text-ink-soft hover:bg-white/[0.06] hover:text-ink",
        gold: "bg-gold-foil font-bold text-night-deep hover:brightness-105",
        danger: "bg-red-500/90 text-white shadow-[0_6px_18px_-8px_rgba(220,38,38,0.7)] hover:bg-red-500",
        dangerGhost: "text-red-400 hover:bg-red-500/10",
        dark: "border border-hairline bg-night-deep text-ink hover:bg-white/[0.05]",
      },
      size: {
        sm: "min-h-11 px-3.5 py-2 text-xs [&_svg]:size-4",
        md: "h-11 px-5 text-sm [&_svg]:size-[1.05rem]",
        lg: "h-12 px-7 text-[0.95rem] [&_svg]:size-5",
        icon: "size-10 [&_svg]:size-[1.05rem]",
        iconSm: "size-11 [&_svg]:size-4",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
    );
  },
);
Button.displayName = "Button";

/**
 * For a primary button whose disabled label still has to be read ("Saved"): a
 * neutral fill at full opacity, because `disabled:opacity-55` leaves the label at
 * 3.6:1 on Dark and 2.1:1 on White. `!` beats `.theme-console .bg-gold-foil`.
 */
export const legibleDisabledStyles = "disabled:opacity-100 disabled:!bg-sand disabled:!text-ink-soft";

/* -------------------------------------------------------------------- Card */

export const Card = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        // Console card: a flat raised surface with a hairline, not the public
        // theme's frosted glass. Backdrop blur behind a 200-row table costs a
        // full-viewport repaint on every scroll frame.
        "rounded-2xl border border-hairline bg-surface shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_18px_40px_-24px_rgba(0,0,0,0.8)]",
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = "Card";

/**
 * The frame a decorative icon sits in beside a heading or a figure: a hairline
 * square in the neutral ink, not a tinted tile. A gold wash behind every icon
 * made the accent mean nothing — gold is kept for the things she can press.
 * Sizes whatever glyph it is handed, so `<Zap />` and `<Zap className="size-4" />`
 * come out the same.
 */
export const iconFrameStyles =
  "grid size-9 shrink-0 place-items-center rounded-[0.65rem] border border-hairline text-ink-soft [&_svg]:size-[1.05rem]";

export function CardHeader({
  title,
  subtitle,
  action,
  icon,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-b border-hairline/60 px-5 py-4",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon && <span className={iconFrameStyles}>{icon}</span>}
        <div className="min-w-0">
          <h2 className="truncate font-display text-base text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 truncate text-xs text-ink-soft">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------- Badge */

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.08em]",
  {
    variants: {
      tone: {
        neutral: "border-hairline bg-white/[0.05] text-ink-soft",
        plum: "border-plum-bright/40 bg-plum-bright/[0.16] text-lilac",
        gold: "border-gold/40 bg-gold/[0.14] text-gold",
        green: "border-green-bright/35 bg-green-bright/[0.14] text-green-bright",
        red: "border-red-400/35 bg-red-500/[0.14] text-red-300",
        blue: "border-sky-400/35 bg-sky-500/[0.14] text-sky-300",
        slate: "border-white/12 bg-white/[0.05] text-orchid-dim",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

/** Enquiry lifecycle → colour. Kept next to Badge so the mapping has one home. */
export const LEAD_STATUS_TONE: Record<string, NonNullable<BadgeProps["tone"]>> = {
  new: "blue",
  contacted: "gold",
  qualified: "green",
  closed: "plum",
  archived: "slate",
};

/**
 * The same lifecycle in the owner's words. The stored values are one-word
 * machine states; she thinks in terms of what she has done about the person,
 * so the badge, the dropdown and the filter pills all read from here rather
 * than capitalising the raw value.
 */
export const LEAD_STATUS_LABEL: Record<string, string> = {
  new: "New enquiry",
  contacted: "I've replied",
  qualified: "Good fit",
  closed: "Won",
  archived: "Archived",
};

/** Falls back to a readable version of anything the list above doesn't cover. */
export function leadStatusLabel(status: string): string {
  return LEAD_STATUS_LABEL[status] ?? humanizeKey(status);
}

/* ------------------------------------------------------------- Form fields */

export const fieldStyles =
  "w-full rounded-xl border border-hairline bg-white/[0.04] px-4 text-sm text-ink outline-none transition-all placeholder:text-ink-soft/55 hover:border-white/20 focus-visible:border-gold/60 focus-visible:bg-white/[0.07] focus-visible:ring-4 focus-visible:ring-gold/15 disabled:bg-white/[0.02] disabled:text-ink-soft";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(fieldStyles, "h-11", className)} {...props} />
  ),
);
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea ref={ref} className={cn(fieldStyles, "py-3 leading-relaxed", className)} {...props} />
  ),
);
Textarea.displayName = "Textarea";

/**
 * The one dropdown look, exported because plenty of screens build their options
 * from a list and want a plain `<select>` rather than a component.
 *
 * It used to be declared once per screen — eleven copies, three of which had
 * drifted off the shared field styling and left the chosen value hard to read.
 * A control that appears on twenty screens cannot be a constant at the top of
 * each of them. `.select-field` (index.css) is the part Tailwind cannot express:
 * dropping the native appearance, drawing the arrow back, and colouring the
 * option list the OS renders.
 */
export const selectStyles = cn(fieldStyles, "h-11 cursor-pointer select-field");

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select ref={ref} className={cn(selectStyles, className)} {...props} />
  ),
);
Select.displayName = "Select";

/**
 * Label + hint + one input.
 *
 * `error` is per-field on purpose: a form-wide "invalid input" banner leaves
 * the owner hunting for which box she got wrong, so screens attach the
 * correction to the box it belongs to and say what to do about it.
 */
/**
 * A labelled form control.
 *
 * The label is associated with its control here rather than at the call site.
 * `htmlFor` was optional and almost nobody passed it, which left every label in
 * the admin console pointing at nothing: visually correct, and silent to a
 * screen reader, on every screen. Fixing it per caller would have meant an id on
 * roughly two hundred controls and would have regressed the first time somebody
 * added one without.
 *
 * So the id is generated when it is not given and injected into the child. A
 * caller that already sets its own `id` keeps it — `htmlFor` still wins, and a
 * control that manages its own identity is not overwritten.
 *
 * The injection only reaches a single element child. A `Field` wrapping several
 * controls (a date range, a pair of radios) has no single thing to point at, and
 * for those the label is rendered as a group caption instead, which is the
 * honest markup for that shape.
 */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  const generatedId = useId();
  const errorId = `${generatedId}-error`;

  const single = isValidElement(children) ? (children as ReactElement<Record<string, unknown>>) : null;
  const existingId = single?.props?.id;
  const controlId = htmlFor ?? (typeof existingId === "string" ? existingId : generatedId);

  const control =
    single && !htmlFor
      ? cloneElement(single, {
          id: controlId,
          // Pointed at the error text so a screen reader reads the reason along
          // with the field, rather than announcing an invalid control and
          // leaving the user to hunt for why.
          ...(error ? { "aria-invalid": true, "aria-describedby": errorId } : {}),
        })
      : children;

  return (
    <div className={className}>
      <label
        htmlFor={single || htmlFor ? controlId : undefined}
        className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[0.8rem] font-semibold text-ink"
      >
        {label}
        {hint && <span className="font-normal text-ink-soft/80">{hint}</span>}
      </label>
      {control}
      {error && (
        <p id={errorId} className="mt-1.5 text-xs font-medium text-red-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------- Page header / misc */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-gold/85">
            {eyebrow}
          </p>
        )}
        <h1 className="break-words font-display text-[1.75rem] leading-tight text-ink">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl break-words text-sm text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-white/[0.06]", className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {/* A bare, finer icon rather than a tinted tile stacked over the heading:
          the tile is the most recognisable template tell there is, and an
          empty list is the one screen with nothing else to look at. */}
      <span aria-hidden="true" className="text-ink-soft/70 [&_svg]:size-7 [&_svg]:[stroke-width:1.25]">
        {icon}
      </span>
      <p className="mt-3 font-display text-lg text-ink">{title}</p>
      {description && <p className="mt-1.5 max-w-sm text-sm text-ink-soft">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
    >
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-red-500 text-xs font-bold text-white">
        !
      </span>
      <span>{message}</span>
    </div>
  );
}

/**
 * A pill-shaped toggle — status filters, tag pickers, anything that reads as a
 * row of choices rather than a form control.
 *
 * It exists because the look was copied into four screens as
 * `rounded-full px-3.5 py-1.5 text-xs`, which computes to a 28px-tall target.
 * Four rounds of testing produced repeated false "it's broken" readings, and
 * every one of them was a click that landed a few pixels outside a chip and was
 * silently swallowed. `min-h-10` is the floor (40px), the padding is what grows
 * to meet it, and `active:` gives the press somewhere to show.
 *
 * `selected` drives `aria-pressed` as well as the fill, so the state is not
 * carried by colour alone.
 */
export function chipStyles(selected: boolean): string {
  return cn(
    "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 py-2",
    "text-xs font-semibold transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-plum/40",
    selected
      ? "bg-brand-gradient text-white active:brightness-95"
      : "border border-hairline bg-surface text-ink-soft hover:border-plum/40 hover:text-plum active:bg-cream",
  );
}

/** The row a set of `Chip`s sits in — `gap-2` so 40px targets never touch. */
export const chipRowStyles = "flex flex-wrap gap-2";

export function Chip({
  selected,
  onClick,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { selected: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(chipStyles(selected), className)}
      {...rest}
    >
      {children}
    </button>
  );
}
