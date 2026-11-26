import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { Text } from "~/components/ui/Text";
import { useColors } from "~/theme/theme";

const LENGTH = 6;

/**
 * Six code boxes driven by one hidden input, so paste, the iOS "From Mail"
 * suggestion and Android's autofill all fill every box at once. Calls
 * `onComplete` as soon as the sixth digit lands.
 */
export function CodeInput({
  value,
  onChange,
  onComplete,
  error,
  disabled,
}: {
  value: string;
  onChange: (code: string) => void;
  onComplete: (code: string) => void;
  error?: boolean;
  disabled?: boolean;
}) {
  const { c, theme } = useColors();
  const input = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => input.current?.focus(), 250);
    return () => clearTimeout(id);
  }, []);

  const set = (text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, LENGTH);
    onChange(digits);
    if (digits.length === LENGTH) onComplete(digits);
  };

  return (
    <Pressable
      onPress={() => input.current?.focus()}
      accessibilityLabel="Verification code"
      accessibilityHint="Six digits from the email we sent"
    >
      <View className="flex-row justify-between gap-2">
        {Array.from({ length: LENGTH }, (_, i) => {
          const digit = value[i] ?? "";
          const active = focused && !disabled && i === Math.min(value.length, LENGTH - 1);
          return (
            <View
              key={i}
              className="h-14 flex-1 items-center justify-center rounded-ar border bg-ar-surface-2"
              style={{
                borderColor: error
                  ? c("ar-danger", 0.7)
                  : active
                    ? c("ar-green", 0.8)
                    : digit
                      ? c("ar-line-bright")
                      : c("ar-line"),
                borderWidth: active ? 2 : 1,
              }}
            >
              <Text className="font-hud text-[24px] font-bold text-ar-text">{digit}</Text>
            </View>
          );
        })}
      </View>
      <TextInput
        keyboardAppearance={theme}
        ref={input}
        value={value}
        onChangeText={set}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        editable={!disabled}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={LENGTH}
        caretHidden
        // Off-screen but focusable: the boxes above are what people see.
        style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
      />
    </Pressable>
  );
}
