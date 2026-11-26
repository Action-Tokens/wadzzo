"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

import { cn } from "@wadzzo/ui/lib/cn";

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-ar border-ar-danger/40 bg-ar-danger/10 text-ar-danger border px-3.5 py-2.5 text-[12px] leading-5"
    >
      {message}
    </p>
  );
}

const LENGTH = 6;

/** Six boxes over one real input: paste and browser one-time-code autofill fill them all. */
export function CodeInput({
  value,
  onChange,
  onComplete,
  error,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete: (v: string) => void;
  error?: boolean;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => input.current?.focus(), []);

  return (
    <div className="relative" onClick={() => input.current?.focus()}>
      <div className="flex justify-between gap-2" aria-hidden>
        {Array.from({ length: LENGTH }, (_, i) => {
          const active = focused && !disabled && i === Math.min(value.length, LENGTH - 1);
          return (
            <div
              key={i}
              className={cn(
                "rounded-ar bg-ar-surface-2 font-hud text-ar-text flex h-14 flex-1 items-center justify-center border text-[24px] font-bold transition-colors",
                error
                  ? "border-ar-danger/70"
                  : active
                    ? "border-ar-green border-2"
                    : value[i]
                      ? "border-ar-line-bright"
                      : "border-ar-line",
              )}
            >
              {value[i] ?? ""}
            </div>
          );
        })}
      </div>
      <input
        ref={input}
        value={value}
        disabled={disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, LENGTH);
          onChange(digits);
          if (digits.length === LENGTH) onComplete(digits);
        }}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="Verification code, 6 digits"
        maxLength={LENGTH}
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
      />
    </div>
  );
}

/** The "you're in" burst. Nothing with reduced motion. */
export function Celebrate() {
  const reduced = useReducedMotion();
  if (reduced) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      {Array.from({ length: 18 }, (_, i) => {
        const angle = (i / 18) * Math.PI * 2 + (i % 3) * 0.2;
        const distance = 120 + (i % 4) * 30;
        const size = 6 + (i % 3) * 3;
        const color = i % 3 === 0 ? "hsl(var(--rarity-legendary))" : "#ffffff";
        return (
          <motion.span
            key={i}
            className="absolute rounded-full"
            style={{ width: size, height: size, background: color }}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{
              x: Math.cos(angle) * distance,
              y: Math.sin(angle) * distance,
              opacity: 0,
              scale: 0.6,
            }}
            transition={{ duration: 0.9, delay: i * 0.012, ease: [0.22, 1, 0.36, 1] }}
          />
        );
      })}
    </div>
  );
}
