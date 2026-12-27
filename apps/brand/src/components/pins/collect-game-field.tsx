import {
  collectGameLabel,
  type CollectGameChoice,
  PIN_GAMES,
  SURPRISE_GAME,
} from "@wadzzo/ar-core/ar/games";
import { Button } from "@wadzzo/ui/poster/button";
import { Dialog, DialogContent, DialogTitle } from "@wadzzo/ui/poster/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Gamepad2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Controller, useFormContext } from "react-hook-form";
import toast from "react-hot-toast";

import { CollectGameIcon } from "./collect-game-icon";

type GameForm = { collectGame?: CollectGameChoice | null; title?: string; image?: string | null };

type Choice = { value: CollectGameChoice | null; label: string; text: string };

/** The dropdown's sections. */
const GROUPS: { title: string; choices: Choice[] }[] = [
  {
    title: "",
    choices: [
      {
        value: null,
        label: "No game",
        text: "Fans tap Collect in the camera view.",
      },
      {
        value: SURPRISE_GAME,
        label: "Surprise me",
        text: "Each pin gets one of the games.",
      },
    ],
  },
  ...(
    [
      ["tap", "Quick taps"],
      ["skill", "Steady hand"],
      ["puzzle", "Puzzles and memory"],
    ] as const
  ).map(([kind, title]) => ({
    title,
    choices: PIN_GAMES.filter((g) => g.kind === kind).map((g) => ({
      value: g.id,
      label: g.name,
      text: g.how,
    })),
  })),
];
const CHOICES = GROUPS.flatMap((g) => g.choices);

/** The dropdown needs a word for "nothing picked". */
const NONE = "none";

function ChoiceRow({ value, label, text }: Choice) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <CollectGameIcon game={value} />
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs font-normal whitespace-normal opacity-75">{text}</span>
      </span>
    </span>
  );
}

/** How a pin is collected, for the summaries: "Auto", "Manual · Tap to collect" or "Manual · Net launcher". */
export const collectionLabel = (mode: "manual" | "auto", game?: string | null) =>
  mode === "auto" ? "Auto" : `Manual · ${collectGameLabel(game)}`;

/** The dropdown of games, for the forms here and the assistant's cards. */
export function CollectGameSelect({
  value,
  onChange,
  disabled,
  labelledBy,
}: {
  value: string | null | undefined;
  onChange: (game: CollectGameChoice | null) => void;
  disabled?: boolean;
  labelledBy: string;
}) {
  const shown = CHOICES.find((c) => c.value === (value ?? null)) ?? CHOICES[0]!;
  return (
    <Select
      value={shown.value ?? NONE}
      onValueChange={(v) => onChange(CHOICES.find((c) => (c.value ?? NONE) === v)?.value ?? null)}
      disabled={disabled}
    >
      <SelectTrigger
        aria-labelledby={labelledBy}
        className="w-full px-2.5 py-2 data-[size=default]:h-auto"
      >
        <SelectValue>
          <ChoiceRow {...shown} />
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {GROUPS.map(({ title, choices }) => (
          <SelectGroup key={title}>
            {title && (
              <>
                <SelectSeparator />
                <SelectLabel>{title}</SelectLabel>
              </>
            )}
            {choices.map((c) => (
              <SelectItem key={c.label} value={c.value ?? NONE} textValue={c.label}>
                <ChoiceRow {...c} />
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The game a brand can add to a pin (docs/collect-games): fans then win it in the AR view to
 * collect the pin. Left alone, a tap on Collect takes it.
 */
export function CollectGameField() {
  const { control, watch } = useFormContext<GameForm>();
  const [trying, setTrying] = useState(false);
  return (
    <Controller
      name="collectGame"
      control={control}
      render={({ field }) => {
        const chosen = field.value ?? null;
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span id="collect-game-label" className="text-sm font-medium">
                Collect game
              </span>
              {chosen && (
                <Button type="button" variant="outline" size="sm" onClick={() => setTrying(true)}>
                  <Gamepad2 /> Try it
                </Button>
              )}
            </div>
            <CollectGameSelect
              labelledBy="collect-game-label"
              value={chosen}
              onChange={field.onChange}
            />
            <p className="text-muted-foreground text-xs">
              {chosen
                ? "Fans play this in the camera view to collect the pin. They can try as often as they like."
                : "Want it to be more fun? Add a game fans win to collect the pin."}
            </p>
            {trying && chosen && (
              <TryGame
                choice={chosen}
                title={watch("title")?.trim() || "Your pin"}
                image={watch("image") || null}
                onClose={() => setTrying(false)}
              />
            )}
          </div>
        );
      }}
    />
  );
}

/** The chosen game with this pin in it, as a fan plays it. Nothing is collected. */
function TryGame({
  choice,
  title,
  image,
  onClose,
}: {
  choice: CollectGameChoice;
  title: string;
  image: string | null;
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  // "Surprise me" shows any one of them.
  const [game] = useState(() =>
    choice === SURPRISE_GAME ? PIN_GAMES[Math.floor(Math.random() * PIN_GAMES.length)]!.id : choice,
  );
  const first = useRef({ title, image, onClose });
  useEffect(() => {
    const { title, image, onClose } = first.current;
    let gone = false;
    let close: (() => void) | undefined;
    import("@wadzzo/pin-games")
      .then(({ playPinGame }) => {
        if (gone || !host.current) return;
        const played = playPinGame(host.current, {
          game,
          pin: { title, imageUrl: image },
          sound: true,
          wonText: "Caught! This was only a try, nothing was collected.",
          onWin: () => undefined,
          onClose,
        });
        close = () => played.close();
      })
      .catch(() => {
        if (gone) return;
        toast.error("Couldn't open the game. Try again.");
        onClose();
      });
    return () => {
      gone = true;
      close?.();
    };
  }, [game]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="h-[min(760px,88dvh)] max-w-[420px] overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">Try the collect game</DialogTitle>
        <div ref={host} className="absolute inset-0 bg-[#0b0f0d]" />
      </DialogContent>
    </Dialog>
  );
}
