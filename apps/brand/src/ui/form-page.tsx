"use client";

import { ChevronLeft, ChevronRight, Loader2, X, type LucideIcon } from "lucide-react";
import {
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { PageHeader } from "@wadzzo/ui/poster/page-header";
import { AiInBox } from "./ai/in-box";
import { fieldState } from "./field-state";
import { useFormCard } from "./form-card";
import { canOpenStep, justOpened, progressText, stepNav, type Step } from "./steps";

/** The tab showing in a map card (null: the card has no tabs, everything shows). */
const CardTabContext = createContext<string | null>(null);

/** In a map card with tabs, whether something on `tab` is showing. Always true elsewhere. */
function useCardTabShown(tab?: string) {
  const active = useContext(CardTabContext);
  return !tab || active === null || active === tab;
}

/**
 * Something that isn't a FormSection (a banner, the AI box) that belongs to one tab of the map
 * card. Hidden rather than unmounted, so its fields keep their values and their validation.
 */
export function CardTab({ tab, children }: { tab: string; children: ReactNode }) {
  const shown = useCardTabShown(tab);
  return (
    <div data-card-tab={tab} className={shown ? undefined : "hidden"}>
      {children}
    </div>
  );
}

/**
 * Layout for the create/edit pages (pins, hotspots, bounties, posts, assets).
 * Desktop: form on the left, a sticky side column (map, preview, summary) on
 * the right. Phone: one column with the actions pinned above the tab bar.
 */
export function FormPage({
  title,
  description,
  icon: Icon,
  cardTabs,
  cardHeaderAction,
  validateStep,
  saveOnEveryStep,
  back,
  aside,
  actions,
  children,
  onSubmit,
}: {
  title: string;
  description?: string;
  /** Shown beside the title in card mode (as the hunt builder's header). */
  icon?: LucideIcon;
  /**
   * In a map card, the form is split into these tabs (as the hunt builder). Sections pick
   * theirs with `tab`; anything without one shows on every tab. The first tab opens first.
   */
  cardTabs?: { id: string; label: string }[];
  /** In a map card, a small control beside the close button (the template picker). */
  cardHeaderAction?: ReactNode;
  /**
   * In a map card: checks the boxes on one step before Next moves on (react-hook-form
   * `trigger` on that step's fields). Without it Next always moves on; Create still checks all.
   */
  validateStep?: (stepId: string) => Promise<boolean>;
  /** In a map card: show the actions on every step, not only the last (edit panels). */
  saveOnEveryStep?: boolean;
  back: { href: string; label: string };
  aside?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
  onSubmit?: (e: React.FormEvent) => void;
}) {
  const card = useFormCard();
  if (card)
    return (
      <FormCardLayout
        title={title}
        description={description}
        icon={Icon}
        tabs={cardTabs}
        headerAction={cardHeaderAction}
        validateStep={validateStep}
        saveOnEveryStep={saveOnEveryStep}
        actions={actions}
        onSubmit={onSubmit}
        onClose={card.onClose}
      >
        {children}
      </FormCardLayout>
    );
  return (
    <form
      onSubmit={onSubmit}
      className="mx-auto w-full max-w-6xl px-4 pt-5 pb-40 sm:px-6 lg:px-8 lg:pt-8 lg:pb-12"
      noValidate
    >
      <PageHeader
        title={title}
        description={description}
        back={back}
        actions={<div className="hidden items-center gap-2 lg:flex">{actions}</div>}
      />
      <div className={cn("mt-6 grid gap-6", aside && "lg:grid-cols-[minmax(0,1fr)_380px]")}>
        <div className="@container min-w-0 space-y-5">{children}</div>
        {aside && <aside className="space-y-5 lg:sticky lg:top-6 lg:self-start">{aside}</aside>}
      </div>
      {/* Phone: actions stay reachable above the tab bar. */}
      <div className="bg-card fixed inset-x-0 bottom-[calc(3.375rem+max(0.375rem,var(--safe-bottom)))] z-30 flex items-center justify-end gap-2 border-t-2 px-4 py-3 lg:hidden">
        {actions}
      </div>
    </form>
  );
}

/**
 * A form as a floating panel on the base map, step by step: header, the step bar, the step's
 * fields scrolling, then Back / Next. The form's own actions (Create, Save draft) show on the
 * last step, or on every step for an edit panel (`saveOnEveryStep`). Every step stays mounted
 * (only hidden), so nothing typed is lost; when Create finds a problem on another step, that
 * step opens.
 *
 * The scroll area is `relative` so hidden absolutely-placed inputs (native selects, file
 * inputs) stay inside it instead of stretching the page, and `overscroll-contain` keeps a
 * scroll that reaches the end from moving the page.
 */
function FormCardLayout({
  title,
  description,
  icon: Icon,
  tabs,
  headerAction,
  validateStep,
  saveOnEveryStep,
  actions,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  tabs?: Step[];
  headerAction?: ReactNode;
  validateStep?: (stepId: string) => Promise<boolean>;
  saveOnEveryStep?: boolean;
  actions: ReactNode;
  onSubmit?: (e: React.FormEvent) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const [tab, setTab] = useState(tabs?.[0]?.id ?? null);
  // An edit panel's steps are all filled in already: every one opens straight away.
  const [reached, setReached] = useState(
    (saveOnEveryStep ? tabs?.[tabs.length - 1]?.id : tabs?.[0]?.id) ?? "",
  );
  const [checking, setChecking] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const nav = tabs && tab ? stepNav(tabs, tab) : null;

  // When the open step was opened: a double-click on Next must not press Create on the next one.
  const openedAt = useRef<number | null>(null);
  const show = (id: string) => {
    openedAt.current = Date.now();
    setTab(id);
    if (tabs) setReached((r) => (canOpenStep(tabs, r, id) ? r : id));
    body.current?.scrollTo({ top: 0 });
  };

  // Scroll to the first box with a problem on the open step.
  const scrollToProblem = () => {
    const root = body.current;
    const first = root
      ? [...root.querySelectorAll<HTMLElement>('[aria-invalid="true"], p.text-destructive')].find(
          (el) => el.offsetParent !== null,
        )
      : undefined;
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
    if (first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement) first.focus();
  };

  const goNext = async () => {
    if (!tab || !nav?.next) return;
    setChecking(true);
    const ok = await (validateStep?.(tab) ?? Promise.resolve(true)).catch(() => false);
    setChecking(false);
    if (ok) show(nav.next);
    else window.setTimeout(scrollToProblem, 60);
  };

  // After Create: if the problems are all on other steps, open the first of them.
  const openProblemTab = () => {
    const root = body.current;
    if (!root || !tabs) return;
    const errors = [...root.querySelectorAll<HTMLElement>("p.text-destructive")];
    const tabOf = (el: HTMLElement) =>
      el.closest<HTMLElement>("[data-card-tab]")?.dataset.cardTab ?? null;
    if (!errors.length) return;
    if (errors.some((el) => tabOf(el) === tab || tabOf(el) === null)) return scrollToProblem();
    const first = tabOf(errors[0]!);
    if (first) {
      show(first);
      window.setTimeout(scrollToProblem, 60);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        if (justOpened(openedAt.current, Date.now())) {
          e.preventDefault();
          return;
        }
        // Enter in a box before the last step means Next, not Create.
        if (nav && !nav.isLast && !saveOnEveryStep) {
          e.preventDefault();
          void goNext();
          return;
        }
        onSubmit?.(e);
        // Validation is async: look once the messages have rendered.
        window.setTimeout(openProblemTab, 120);
      }}
      noValidate
      aria-label={title}
      className="bg-card border-foreground/10 relative flex max-h-full w-full flex-col overflow-hidden rounded-[1.2rem] border-2 shadow-lg lg:w-[380px]"
    >
      <div className="border-foreground/10 border-b-2 p-3">
        {/* Title row: name, then the header control (Template) and close. */}
        <div className="flex items-center gap-2">
          {Icon && <Icon className="text-primary size-4 shrink-0" aria-hidden />}
          <p className="font-hud min-w-0 flex-1 truncate text-sm font-semibold">{title}</p>
          {headerAction && (
            <div className="shrink-0 [&_button]:h-8 [&_button]:px-2.5 [&_button]:text-xs">
              {headerAction}
            </div>
          )}
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </div>
        {description && (
          <p className="text-muted-foreground mt-1 line-clamp-2 text-xs">{description}</p>
        )}
      </div>

      <CardTabContext.Provider value={tabs ? tab : null}>
        <div
          ref={body}
          className="@container relative min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-3"
        >
          {children}
        </div>
      </CardTabContext.Provider>

      <StepFooter
        isFirst={nav?.isFirst ?? true}
        isLast={nav?.isLast ?? true}
        onBack={() => nav?.prev && show(nav.prev)}
        onNext={() => void goNext()}
        nextBusy={checking}
        saveOnEveryStep={saveOnEveryStep}
        actions={actions}
        progress={
          tabs && tab ? (
            <StepProgress steps={tabs} current={tab} reached={reached} onOpen={show} />
          ) : null
        }
      />
    </form>
  );
}

/**
 * Where a step-by-step panel is, at its bottom above Back / Next: one segment per step, filled up
 * to the open one, with the step's name under it. A finished step's segment opens it again.
 */
export function StepProgress({
  steps,
  current,
  reached,
  onOpen,
}: {
  steps: Step[];
  current: string;
  reached: string;
  onOpen: (id: string) => void;
}) {
  const nav = stepNav(steps, current);
  return (
    <nav aria-label="Steps">
      <p className="sr-only" aria-live="polite">
        {progressText(steps, current)}
      </p>
      <ol className="flex gap-1.5">
        {steps.map((s, i) => {
          const here = i === nav.index;
          const done = i < nav.index;
          const open = !here && canOpenStep(steps, reached, s.id);
          return (
            <li key={s.id} className="min-w-0 flex-1">
              <button
                type="button"
                disabled={!open}
                aria-current={here ? "step" : undefined}
                aria-label={`Step ${i + 1}: ${s.label}`}
                onClick={() => onOpen(s.id)}
                className="group focus-visible:ring-primary/40 flex w-full flex-col items-stretch gap-1.5 rounded-md pt-1 text-left outline-none focus-visible:ring-2 disabled:cursor-default"
              >
                <span
                  className={cn(
                    "h-1.5 rounded-full transition-colors duration-300 motion-reduce:transition-none",
                    here || done ? "bg-primary" : "bg-foreground/10",
                    open && "group-hover:bg-primary/70",
                  )}
                />
                <span
                  className={cn(
                    "truncate text-[11px] leading-none transition-colors",
                    here
                      ? "text-foreground font-semibold"
                      : done || open
                        ? "text-muted-foreground group-hover:text-foreground"
                        : "text-muted-foreground/60",
                  )}
                >
                  {s.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * The bottom of a step-by-step panel: Back and Next, and the panel's own actions on the last step
 * (or on every step with `saveOnEveryStep`). Buttons marked `data-cancel` are left out: the X
 * and Back already do that.
 */
export function StepFooter({
  isFirst,
  isLast,
  onBack,
  onNext,
  nextBusy,
  saveOnEveryStep,
  actions,
  progress,
}: {
  isFirst: boolean;
  isLast: boolean;
  onBack: () => void;
  onNext: () => void;
  nextBusy?: boolean;
  saveOnEveryStep?: boolean;
  actions: ReactNode;
  /** The step bar (StepProgress), shown above the buttons. */
  progress?: ReactNode;
}) {
  const showActions = isLast || saveOnEveryStep;
  return (
    <div className="border-foreground/10 space-y-3 border-t-2 p-3">
      {progress}
      {/* One row, always in the same places: Back (an arrow) on the left, the main button on
          the right, a second one (Save draft, Save as template) just before it. Nothing wraps. */}
      <div className="flex items-center gap-2 [&_button]:h-8 [&_button]:text-xs [&_button]:whitespace-nowrap">
        {!isFirst && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Back"
            title="Back"
            className="w-8 shrink-0"
            onClick={onBack}
          >
            <ChevronLeft />
          </Button>
        )}
        <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5 [&_[data-cancel]]:hidden [&>button]:px-3">
          {showActions && actions}
          {!isLast && (
            <Button
              type="button"
              variant={saveOnEveryStep ? "outline" : "default"}
              disabled={nextBusy}
              onClick={onNext}
            >
              Next {nextBusy ? <Loader2 className="animate-spin" /> : <ChevronRight />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** One titled block of a form page. */
export function FormSection({
  title,
  description,
  icon: Icon,
  children,
  className,
  tab,
}: {
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
  /** Which tab of a map card it's on (see FormPage `cardTabs`). Ignored on a page. */
  tab?: string;
}) {
  const card = useFormCard();
  const shown = useCardTabShown(tab);
  if (card)
    // Flat in the card (as the hunt builder's sections): a small label, no box of its own.
    return (
      <section data-card-tab={tab} className={cn(className, !shown && "hidden")}>
        {/* A heading that only repeats the tab's name ("Schedule", "Pin look") is left out. */}
        {tab && title.toLowerCase().endsWith(tab) ? (
          description && <div className="text-muted-foreground mb-3 text-xs">{description}</div>
        ) : (
          <div className="mb-3">
            <h2 className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase">
              {Icon && <Icon className="size-3.5" strokeWidth={2.4} aria-hidden />}
              {title}
            </h2>
            {description && <div className="text-muted-foreground mt-1 text-xs">{description}</div>}
          </div>
        )}
        <div className="space-y-3">{children}</div>
      </section>
    );
  return (
    <section
      className={cn("bg-card border-foreground/10 rounded-[1.4rem] border-2 p-5", className)}
    >
      <div className="mb-4">
        <h2 className="display flex items-center gap-2.5 text-2xl">
          {Icon && (
            <span className="bg-primary text-primary-foreground flex size-8 shrink-0 -rotate-6 items-center justify-center rounded-lg">
              <Icon className="size-4" strokeWidth={2.4} />
            </span>
          )}
          {title}
        </h2>
        {description && <div className="text-muted-foreground mt-1 text-sm">{description}</div>}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

/**
 * The boxes inside a Field (not checkboxes, radios or file pickers), by tone. Written out in full
 * so Tailwind finds the classes.
 */
const TONE = {
  required:
    "[&_:is(textarea,[data-slot=select-trigger],input:not([type=checkbox]):not([type=radio]):not([type=file]))]:border-foreground/40",
  optional: "",
  invalid:
    "[&_:is(textarea,[data-slot=select-trigger],input:not([type=checkbox]):not([type=radio]):not([type=file]))]:border-destructive [&_:is(textarea,[data-slot=select-trigger],input:not([type=checkbox]):not([type=radio]):not([type=file]))]:ring-3 [&_:is(textarea,[data-slot=select-trigger],input:not([type=checkbox]):not([type=radio]):not([type=file]))]:ring-destructive/15",
} as const;

/**
 * Two boxes side by side whose boxes line up even when one label wraps onto a second line: each
 * `Field` (a direct child) shares the row's label, box and hint rows, labels sitting on the box.
 */
export const FIELD_ROW =
  "grid grid-cols-2 items-start gap-x-3 gap-y-1.5 [&>[data-field]]:row-span-3 [&>[data-field]]:grid [&>[data-field]]:grid-rows-subgrid [&>[data-field]]:gap-y-0 [&>[data-field]]:space-y-0 [&>[data-field]>:first-child]:items-end";

/**
 * Room inside a box for an AI button sitting in it: a single line keeps its text clear of the
 * button on the right (more for the wide "Write with AI" pill), a text area of the row at the
 * bottom.
 */
const AI_ROOM =
  "relative [&_input]:pr-11 [&:has([data-ai=two])_input]:pr-[4.75rem] [&:has([data-ai=wide])_input]:pr-[8.25rem] [&_textarea]:pb-10";

/** An AI text button (marked `inBox`) for plain text goes inside the box, not beside the label. */
function sitsInBox(action: ReactNode) {
  if (!isValidElement(action)) return false;
  const type = action.type as { inBox?: boolean };
  const props = action.props as { format?: string };
  return type.inBox === true && props.format !== "html";
}

/**
 * Label + control + error, the same everywhere. A required box has a strong border and a
 * "Required" tag; an optional one is light with "(optional)"; one with a problem turns red with
 * the message under it. Pass `optional={false}` for a control that always has a value.
 */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  optional,
  action,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  /** Defaults to `!required`. */
  optional?: boolean;
  /** Shown at the end of the label row (e.g. the AI button). */
  action?: ReactNode;
  children: ReactNode;
}) {
  const { tag, tone } = fieldState({ required, optional, error });
  const inBox = sitsInBox(action);

  // Screen readers (and the step check's scroll) learn the box has a problem.
  useEffect(() => {
    const el = htmlFor ? document.getElementById(htmlFor) : null;
    if (!el) return;
    if (error) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }, [htmlFor, error]);

  return (
    <div className="min-w-0 space-y-1.5" data-field data-tone={tone}>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="text-sm leading-snug font-medium">
          {label}
          {tag === "Required" ? (
            <span
              className={cn(
                "ml-1.5 inline-block rounded-full px-1.5 py-px align-[1px] text-[10px] leading-tight font-semibold tracking-wide whitespace-nowrap uppercase",
                tone === "invalid"
                  ? "bg-destructive/10 text-destructive"
                  : "bg-foreground/8 text-foreground/70",
              )}
            >
              Required
            </span>
          ) : tag ? (
            <span className="text-muted-foreground ml-1 text-xs font-normal whitespace-nowrap">
              {tag}
            </span>
          ) : null}
        </label>
        {!inBox && action}
      </div>
      {inBox ? (
        <div className={cn(TONE[tone], AI_ROOM)}>
          {children}
          {/* Bottom-right of a text area; centred in a one-line box. */}
          <div
            data-ai-slot
            className="absolute right-1.5 bottom-1.5 z-10 [:not(:has(textarea))>&]:top-1/2 [:not(:has(textarea))>&]:bottom-auto [:not(:has(textarea))>&]:-translate-y-1/2"
          >
            <AiInBox.Provider value={true}>{action}</AiInBox.Provider>
          </div>
        </div>
      ) : (
        <div className={TONE[tone]}>{children}</div>
      )}
      {error ? (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  );
}
