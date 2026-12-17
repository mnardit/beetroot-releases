import { inlineStep } from "../lib/direction";
import { onFontChange } from "../lib/textMetrics";
import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { IconSparkles, IconKeyboard, IconSearch, IconWand, IconRocket } from "@tabler/icons-react";
import { useTranslation } from "../lib/i18n";
import { DEFAULT_HOTKEY, displayHotkey } from "../lib/hotkey-utils";
import { useRestoreFocus } from "../hooks/useRestoreFocus";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { Kbd } from "./Kbd";
import "../styles/Onboarding.css";

const steps = [
  { Icon: IconSparkles, titleKey: "onboarding.step1.title", descKey: "onboarding.step1.desc" },
  { Icon: IconKeyboard, titleKey: "onboarding.step2.title", descKey: "onboarding.step2.desc" },
  { Icon: IconSearch, titleKey: "onboarding.step3.title", descKey: "onboarding.step3.desc" },
  { Icon: IconWand, titleKey: "onboarding.step4.title", descKey: "onboarding.step4.desc" },
  { Icon: IconRocket, titleKey: "onboarding.step5.title", descKey: "onboarding.step5.desc" },
] as const;

interface OnboardingProps {
  onDone: () => void;
  hotkey?: string;
}

export function Onboarding({ onDone, hotkey }: OnboardingProps) {
  const t = useTranslation();
  useRestoreFocus();
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const trapFocus = useFocusTrap(dialogRef);

  function handleNext() {
    if (step < steps.length - 1) {
      setStep(step + 1);
    } else {
      onDone();
    }
  }

  function handleSkip() {
    onDone();
  }

  useLayoutEffect(() => {
    const card = dialogRef.current!;
    const overlay = card.parentElement!;
    const fit = () => {
      // Only short windows give up the shared title and description heights.
      const short = overlay.clientHeight < 320;
      card.toggleAttribute("data-short", short);
      card.removeAttribute("data-tight");
      // The card's client height accounts for the scrim padding and both borders.
      card.toggleAttribute("data-tight", short || card.scrollHeight > card.clientHeight);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(overlay);
    const unsubscribe = onFontChange(fit);
    fit();
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [step, hotkey, t]);

  // Auto-focus the Next button on mount and step change
  useEffect(() => {
    nextBtnRef.current?.focus();
  }, [step]);

  // Focus trap + arrow key navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onDone();
        return;
      }
      if (inlineStep(e.key) === 1) {
        e.preventDefault();
        if (step < steps.length - 1) {
          setStep(step + 1);
        } else {
          onDone();
        }
        return;
      }
      if (inlineStep(e.key) === -1) {
        e.preventDefault();
        setStep((s) => (s > 0 ? s - 1 : s));
        return;
      }
      trapFocus(e);
    },
    [onDone, step, trapFocus],
  );

  const { Icon, titleKey, descKey } = steps[step];
  function title(key: (typeof steps)[number]["titleKey"]) {
    const [before, after] = t(key).split("{hotkey}");
    return (
      <>
        {before}
        {after !== undefined && (
          <span className="onboarding__keys" dir="ltr">
            {displayHotkey(hotkey ?? DEFAULT_HOTKEY)
              .split("+")
              .map((key) => (
                <Kbd key={key}>{key}</Kbd>
              ))}
          </span>
        )}
        {after}
      </>
    );
  }
  const lastStep = step === steps.length - 1;

  return (
    <div className="onboarding-overlay" onClick={handleSkip}>
      <div
        className="onboarding"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-description"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="onboarding__icon" aria-hidden>
          <Icon stroke={1.5} />
        </div>
        <div className="onboarding__content" aria-live="polite" aria-atomic="true">
          {/* Reset the scroll position for each step without replacing the live region. */}
          <div key={descKey} className="onboarding__text">
            {/* Reserve the tallest translated title, including the actual shortcut. */}
            <div className="onboarding__titles">
              <h2 id="onboarding-title" className="onboarding__title">
                {title(titleKey)}
              </h2>
              {steps.map(
                ({ titleKey: key }) =>
                  key !== titleKey && (
                    <span key={key} className="onboarding__title" aria-hidden="true">
                      {title(key)}
                    </span>
                  ),
              )}
            </div>
            <p id="onboarding-description" className="onboarding__desc">
              {t(descKey)}
            </p>
          </div>
          <div
            className="onboarding__dots"
            role="img"
            aria-label={t("onboarding.position", { index: step + 1, total: steps.length })}
          >
            {steps.map((_, i) => (
              <span
                key={i}
                className={`onboarding__dot${i === step ? " onboarding__dot--active" : ""}`}
              />
            ))}
          </div>
        </div>
        <div className="onboarding__actions">
          {!lastStep && (
            <button type="button" className="onboarding__skip" onClick={handleSkip}>
              {t("onboarding.skip")}
            </button>
          )}
          <button type="button" className="onboarding__next" ref={nextBtnRef} onClick={handleNext}>
            {lastStep ? t("onboarding.getStarted") : t("onboarding.next")}
          </button>
        </div>
      </div>
    </div>
  );
}
