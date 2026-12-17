import { describe, expect, it } from "vitest";
import { en, LANGUAGES, loadLanguage, type TranslationKey } from "../i18n";

function placeholders(value: string): string[] {
  return [...new Set([...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort();
}

describe("locale audit", () => {
  for (const { id: value } of LANGUAGES) {
    it(`${value}: keeps onboarding focused and punctuates Settings descriptions`, async () => {
      const dictionary = await loadLanguage(value);
      expect(dictionary["onboarding.step3.desc"]).not.toContain(".*");
      expect(dictionary["onboarding.step5.desc"]).not.toContain("OCR");
      for (const [key, text] of Object.entries(dictionary)) {
        // The model hint is an input placeholder and select option.
        if (key === "settings.localModelHint") continue;
        if (/^settings\..+(Hint|Desc|Description)$/.test(key)) {
          expect(text, key).toMatch(/[.。।]$/u);
        }
      }
    });
    if (value === "en") continue;
    it(`${value}: has all keys and matching parameters`, async () => {
      const dictionary = await loadLanguage(value);
      const keys = Object.keys(en) as TranslationKey[];
      const missing = keys.filter((key) => dictionary[key] === undefined);
      expect(missing).toEqual([]);
      for (const [key, translated] of Object.entries(dictionary)) {
        expect(Object.prototype.hasOwnProperty.call(en, key), `${value}: unknown key ${key}`).toBe(
          true,
        );
        expect(placeholders(translated), `${value}: parameters in ${key}`).toEqual(
          placeholders(en[key as TranslationKey]),
        );
      }
    });
  }
});
