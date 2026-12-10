"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, CornerDownLeft, Delete, KeyboardOff } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";

type KeyboardLayoutMode = "alpha" | "symbols" | "numeric";

interface VirtualKeyboardProps {
  /** Allow turning the virtual keyboard on/off externally */
  enabled?: boolean;
  /** Called whenever the virtual keyboard opens or closes */
  onVisibilityChange?: (isOpen: boolean) => void;
}

const FR_ALPHA_ROWS = [
  ["a", "z", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["q", "s", "d", "f", "g", "h", "j", "k", "l", "m"],
  ["w", "x", "c", "v", "b", "n"],
];

const EN_ALPHA_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
];

const SYMBOL_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["-", "/", ":", ";", "(", ")", "€", "&", "@", '"'],
  [".", ",", "?", "!", "'", "_", "+", "#"],
];

const NUMERIC_ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
];

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "date",
  "datetime-local",
  "file",
  "hidden",
  "image",
  "month",
  "radio",
  "range",
  "reset",
  "submit",
  "time",
  "week",
]);

function isTextEditableElement(
  el: Element | null,
): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.disabled && !el.readOnly;
  }
  if (el instanceof HTMLInputElement) {
    if (el.disabled || el.readOnly) return false;
    const type = (el.type || "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function setReactInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const valueSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (valueSetter) {
    valueSetter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function detectInitialMode(
  el: HTMLInputElement | HTMLTextAreaElement,
): KeyboardLayoutMode {
  if (el instanceof HTMLInputElement) {
    const inputMode = (el.getAttribute("inputmode") || "").toLowerCase();
    const type = (el.type || "").toLowerCase();
    if (
      inputMode === "numeric" ||
      inputMode === "decimal" ||
      inputMode === "tel" ||
      type === "number" ||
      type === "tel"
    ) {
      return "numeric";
    }
  }
  return "alpha";
}

export function VirtualKeyboard({
  enabled = true,
  onVisibilityChange,
}: VirtualKeyboardProps) {
  const { locale, t } = useI18n();

  const [canActivate, setCanActivate] = useState(false);
  const [visible, setVisible] = useState(false);
  const [layoutMode, setLayoutMode] = useState<KeyboardLayoutMode>("alpha");
  const [shift, setShift] = useState(false);
  const [isEmailField, setIsEmailField] = useState(false);

  const activeInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(
    null,
  );
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Enable strictly on smartphone-sized screens (< 640px) and never on desktop (>= 640px)
  useEffect(() => {
    if (!enabled) {
      setCanActivate(false);
      setVisible(false);
      return;
    }

    const mql = window.matchMedia("(max-width: 639px)");
    const updateCapability = () => {
      const active = mql.matches;
      setCanActivate(active);
      if (!active) setVisible(false);
    };

    updateCapability();
    mql.addEventListener("change", updateCapability);
    window.addEventListener("resize", updateCapability);
    return () => {
      mql.removeEventListener("change", updateCapability);
      window.removeEventListener("resize", updateCapability);
    };
  }, [enabled]);

  // Notify parent whenever keyboard open state changes (e.g. to hide mobile bottom nav)
  useEffect(() => {
    onVisibilityChange?.(canActivate && visible);
  }, [canActivate, visible, onVisibilityChange]);

  useEffect(() => {
    if (!canActivate) return;

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (!isTextEditableElement(target)) return;

      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }

      activeInputRef.current = target;
      const mode = detectInitialMode(target);
      setLayoutMode(mode);
      setIsEmailField(
        target instanceof HTMLInputElement && target.type === "email",
      );
      setShift(
        mode === "alpha" &&
          target.value.length === 0 &&
          !(target instanceof HTMLInputElement && (target.type === "email" || target.type === "password")),
      );
      setVisible(true);

      // Keep focused field cleanly visible above the sliding virtual keyboard
      window.setTimeout(() => {
        try {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
        } catch {
          // Ignore scroll errors
        }
      }, 80);
    };

    const handleFocusOut = () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
      blurTimerRef.current = setTimeout(() => {
        const current = document.activeElement;
        if (!isTextEditableElement(current)) {
          activeInputRef.current = null;
          setVisible(false);
        }
      }, 120);
    };

    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);
    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    };
  }, [canActivate]);

  const insertText = useCallback(
    (char: string) => {
      const el = activeInputRef.current;
      if (!el || !document.contains(el)) return;

      const value = el.value ?? "";
      const maxLength = el.maxLength > 0 ? el.maxLength : Infinity;

      let nextValue = value;
      let nextCaret: number | null = null;

      try {
        const start = el.selectionStart ?? value.length;
        const end = el.selectionEnd ?? value.length;
        const candidate = value.slice(0, start) + char + value.slice(end);
        if (candidate.length > maxLength) return;
        nextValue = candidate;
        nextCaret = start + char.length;
      } catch {
        // Inputs like type="email" or type="number" don't support selectionStart
        const candidate = value + char;
        if (candidate.length > maxLength) return;
        nextValue = candidate;
      }

      setReactInputValue(el, nextValue);
      if (nextCaret !== null) {
        try {
          el.setSelectionRange(nextCaret, nextCaret);
        } catch {
          // Ignore
        }
      }

      if (shift && layoutMode === "alpha") {
        setShift(false);
      }
    },
    [layoutMode, shift],
  );

  const handleBackspace = useCallback(() => {
    const el = activeInputRef.current;
    if (!el || !document.contains(el)) return;

    const value = el.value ?? "";
    if (!value) return;

    let nextValue = value;
    let nextCaret: number | null = null;

    try {
      const start = el.selectionStart ?? value.length;
      const end = el.selectionEnd ?? value.length;
      if (start !== end) {
        nextValue = value.slice(0, start) + value.slice(end);
        nextCaret = start;
      } else if (start > 0) {
        nextValue = value.slice(0, start - 1) + value.slice(end);
        nextCaret = start - 1;
      } else {
        return;
      }
    } catch {
      nextValue = value.slice(0, -1);
    }

    setReactInputValue(el, nextValue);
    if (nextCaret !== null) {
      try {
        el.setSelectionRange(nextCaret, nextCaret);
      } catch {
        // Ignore
      }
    }
  }, []);

  const handleDismiss = useCallback(() => {
    const el = activeInputRef.current;
    if (el) {
      el.blur();
    }
    activeInputRef.current = null;
    setVisible(false);
  }, []);

  const handleReturn = useCallback(() => {
    const el = activeInputRef.current;
    if (!el) return;

    if (el instanceof HTMLTextAreaElement) {
      insertText("\n");
      return;
    }

    const form = el.form;
    if (form) {
      try {
        form.requestSubmit();
      } catch {
        // Ignore
      }
    }
    handleDismiss();
  }, [handleDismiss, insertText]);

  if (!canActivate || !visible) {
    return null;
  }

  const alphaRows = locale === "fr" ? FR_ALPHA_ROWS : EN_ALPHA_ROWS;

  const preventFocusLoss = (e: React.PointerEvent | React.MouseEvent) => {
    e.preventDefault();
  };

  const bindKey = (action: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      action();
    },
    onMouseDown: (e: React.MouseEvent) => {
      e.preventDefault();
    },
  });

  return (
    <div
      data-virtual-keyboard="true"
      onPointerDown={preventFocusLoss}
      onMouseDown={preventFocusLoss}
      className="z-30 shrink-0 select-none border-t border-neutral-200 bg-[#d1d5db] pt-1 pb-2 text-neutral-950 shadow-[0_-8px_24px_rgba(0,0,0,0.12)] dark:border-neutral-800 dark:bg-[#1c1c1e] dark:text-white sm:hidden"
    >
      {/* Accessory bar */}
      <div className="mb-1.5 flex items-center justify-between border-b border-black/5 px-3 pb-1 text-[11px] dark:border-white/10">
        <span className="font-medium text-neutral-600 dark:text-neutral-400">
          {layoutMode === "numeric"
            ? "123"
            : locale === "fr"
              ? "AZERTY • FR"
              : "QWERTY • EN"}
        </span>
        <button
          type="button"
          {...bindKey(handleDismiss)}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold text-[#00A4EB] transition hover:bg-black/5 dark:text-[#14C0EB] dark:hover:bg-white/10"
        >
          <KeyboardOff className="h-3.5 w-3.5" />
          <span>{t("desktop.keyboardDone")}</span>
        </button>
      </div>

      {/* Numeric keypad (e.g. postal code) */}
      {layoutMode === "numeric" ? (
        <div className="space-y-1.5 px-2">
          {NUMERIC_ROWS.map((row, rowIdx) => (
            <div key={rowIdx} className="grid grid-cols-3 gap-1.5">
              {row.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  {...bindKey(() => insertText(digit))}
                  className="flex h-11 items-center justify-center rounded-lg bg-white text-[19px] font-medium shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 active:bg-neutral-200 dark:bg-[#3a3a3c] dark:text-white dark:active:bg-[#525255]"
                >
                  {digit}
                </button>
              ))}
            </div>
          ))}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              {...bindKey(() => setLayoutMode("alpha"))}
              className="flex h-11 items-center justify-center rounded-lg bg-[#aeb4be] text-xs font-semibold text-neutral-900 shadow-[0_1px_0_rgba(0,0,0,0.25)] active:scale-95 dark:bg-[#2c2c2e] dark:text-neutral-200"
            >
              ABC
            </button>
            <button
              type="button"
              {...bindKey(() => insertText("0"))}
              className="flex h-11 items-center justify-center rounded-lg bg-white text-[19px] font-medium shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 active:bg-neutral-200 dark:bg-[#3a3a3c] dark:text-white dark:active:bg-[#525255]"
            >
              0
            </button>
            <button
              type="button"
              {...bindKey(handleBackspace)}
              aria-label="Effacer"
              className="flex h-11 items-center justify-center rounded-lg bg-[#aeb4be] text-neutral-900 shadow-[0_1px_0_rgba(0,0,0,0.25)] active:scale-95 dark:bg-[#2c2c2e] dark:text-white"
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>
        </div>
      ) : (
        /* Alpha (AZERTY / QWERTY) or Symbols keyboard */
        <div className="space-y-1.5 px-1.5">
          {/* Row 1 */}
          <div className="flex justify-center gap-1">
            {(layoutMode === "symbols" ? SYMBOL_ROWS[0] : alphaRows[0]).map(
              (key) => {
                const label =
                  layoutMode === "alpha" && shift ? key.toUpperCase() : key;
                return (
                  <button
                    key={key}
                    type="button"
                    {...bindKey(() => insertText(label))}
                    className="flex h-10 flex-1 items-center justify-center rounded-md bg-white text-[16px] font-normal shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 active:bg-neutral-200 dark:bg-[#3a3a3c] dark:text-white dark:active:bg-[#525255]"
                  >
                    {label}
                  </button>
                );
              },
            )}
          </div>

          {/* Row 2 */}
          <div
            className={`flex justify-center gap-1 ${
              layoutMode === "alpha" && locale !== "fr" ? "px-3.5" : ""
            }`}
          >
            {(layoutMode === "symbols" ? SYMBOL_ROWS[1] : alphaRows[1]).map(
              (key) => {
                const label =
                  layoutMode === "alpha" && shift ? key.toUpperCase() : key;
                return (
                  <button
                    key={key}
                    type="button"
                    {...bindKey(() => insertText(label))}
                    className="flex h-10 flex-1 items-center justify-center rounded-md bg-white text-[16px] font-normal shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 active:bg-neutral-200 dark:bg-[#3a3a3c] dark:text-white dark:active:bg-[#525255]"
                  >
                    {label}
                  </button>
                );
              },
            )}
          </div>

          {/* Row 3 with Shift + Backspace */}
          <div className="flex items-center justify-center gap-1">
            {layoutMode === "alpha" ? (
              <button
                type="button"
                {...bindKey(() => setShift((prev) => !prev))}
                aria-label="Majuscule"
                aria-pressed={shift}
                className={`flex h-10 w-11 shrink-0 items-center justify-center rounded-md shadow-[0_1px_0_rgba(0,0,0,0.25)] active:scale-95 ${
                  shift
                    ? "bg-white text-neutral-950 dark:bg-white dark:text-black"
                    : "bg-[#aeb4be] text-neutral-900 dark:bg-[#2c2c2e] dark:text-white"
                }`}
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
              </button>
            ) : (
              <button
                type="button"
                {...bindKey(() => setLayoutMode("numeric"))}
                className="flex h-10 w-11 shrink-0 items-center justify-center rounded-md bg-[#aeb4be] text-[11px] font-semibold text-neutral-900 shadow-[0_1px_0_rgba(0,0,0,0.25)] active:scale-95 dark:bg-[#2c2c2e] dark:text-white"
              >
                0-9
              </button>
            )}

            <div className="flex flex-1 justify-center gap-1">
              {(layoutMode === "symbols" ? SYMBOL_ROWS[2] : alphaRows[2]).map(
                (key) => {
                  const label =
                    layoutMode === "alpha" && shift ? key.toUpperCase() : key;
                  return (
                    <button
                      key={key}
                      type="button"
                      {...bindKey(() => insertText(label))}
                      className="flex h-10 flex-1 items-center justify-center rounded-md bg-white text-[16px] font-normal shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 active:bg-neutral-200 dark:bg-[#3a3a3c] dark:text-white dark:active:bg-[#525255]"
                    >
                      {label}
                    </button>
                  );
                },
              )}
            </div>

            <button
              type="button"
              {...bindKey(handleBackspace)}
              aria-label="Effacer"
              className="flex h-10 w-11 shrink-0 items-center justify-center rounded-md bg-[#aeb4be] text-neutral-900 shadow-[0_1px_0_rgba(0,0,0,0.25)] active:scale-95 dark:bg-[#2c2c2e] dark:text-white"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>

          {/* Row 4: 123/ABC, (@ / . for email), Space, Return */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              {...bindKey(() =>
                setLayoutMode((prev) =>
                  prev === "symbols" ? "alpha" : "symbols",
                ),
              )}
              className="flex h-10 w-14 shrink-0 items-center justify-center rounded-md bg-[#aeb4be] text-xs font-semibold text-neutral-900 shadow-[0_1px_0_rgba(0,0,0,0.25)] active:scale-95 dark:bg-[#2c2c2e] dark:text-white"
            >
              {layoutMode === "symbols" ? "ABC" : "123"}
            </button>

            {isEmailField && (
              <button
                type="button"
                {...bindKey(() => insertText("@"))}
                className="flex h-10 w-9 shrink-0 items-center justify-center rounded-md bg-white text-sm font-medium shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 dark:bg-[#3a3a3c] dark:text-white"
              >
                @
              </button>
            )}

            <button
              type="button"
              {...bindKey(() => insertText(" "))}
              className="flex h-10 flex-1 items-center justify-center rounded-md bg-white text-xs font-medium text-neutral-600 shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 active:bg-neutral-200 dark:bg-[#3a3a3c] dark:text-neutral-300 dark:active:bg-[#525255]"
            >
              {locale === "fr" ? "espace" : "space"}
            </button>

            {isEmailField && (
              <button
                type="button"
                {...bindKey(() => insertText("."))}
                className="flex h-10 w-9 shrink-0 items-center justify-center rounded-md bg-white text-base font-semibold shadow-[0_1px_0_rgba(0,0,0,0.28)] active:scale-95 dark:bg-[#3a3a3c] dark:text-white"
              >
                .
              </button>
            )}

            <button
              type="button"
              {...bindKey(handleReturn)}
              aria-label="Valider"
              className="flex h-10 w-16 shrink-0 items-center justify-center gap-1 rounded-md bg-[#00A4EB] text-xs font-semibold text-white shadow-[0_1px_0_rgba(0,0,0,0.25)] active:scale-95 dark:bg-[#14C0EB] dark:text-black"
            >
              <CornerDownLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
