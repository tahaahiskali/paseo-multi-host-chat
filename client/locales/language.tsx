import {
  createContext,
  useEffect,
  useMemo,
  useState,
  useContext,
  type ReactNode,
} from "react";
import { Platform, View, Text, useWindowDimensions } from "react-native";
import { Modal } from "@getpaseo/plugin/client/ui";
import { defineSettings } from "@getpaseo/plugin";
import {
  defineTranslations,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import { z } from "zod";
import { Button, type Theme, surfaceColors } from "../controls";
import { translator } from "./copy";
import { usesBottomSheet } from "./sheet";

const choices = ["auto", "en", "tr", "zh-CN"] as const;
type Choice = (typeof choices)[number];
// Keep display preferences out of exported boards and legacy workspace schemas.
const definition = defineSettings({
  id: "language",
  scope: "device",
  version: 1,
  schema: z.object({ language: z.enum(choices).default("auto") }),
});
const system = defineTranslations({
  resources: {
    en: { language: "Language" },
    tr: { language: "Dil" },
    "zh-CN": { language: "语言" },
  },
});
const Language = createContext<{
  choice: Choice;
  locale: string;
  busy: boolean;
  choose: (choice: Choice) => void;
  error: boolean;
}>({
  choice: "auto",
  locale: "en",
  busy: false,
  choose: () => {},
  error: false,
});
export function LanguageProvider({ children }: { children: ReactNode }) {
  const { locale } = useTranslation(system);
  const settings = useSettings(definition);
  const choice =
    settings.status === "ready" ? settings.values.language : "auto";
  const [error, setError] = useState(false);
  async function choose(language: Choice) {
    if (settings.status !== "ready" || settings.saving) return;
    try {
      const saved = await settings.save({ language }, settings.revision);
      setError(!saved);
      if (!saved) await settings.reload();
    } catch {
      setError(true);
    }
  }
  return (
    <Language.Provider
      value={{
        choice,
        locale: choice === "auto" ? locale : choice,
        busy: settings.status !== "ready" || settings.saving,
        choose,
        error,
      }}
    >
      {children}
    </Language.Provider>
  );
}
// Compact Paseo sheets render the content in a separate React root. Capture
// the board preference before the boundary and restore it inside the body.
export function BoardModal({
  title,
  close,
  busy = false,
  fit = false,
  children,
}: {
  title: string;
  close(): void;
  busy?: boolean;
  fit?: boolean;
  children: ReactNode;
}) {
  const language = useContext(Language);
  const { width } = useWindowDimensions();
  const sheet = usesBottomSheet(Platform.OS, width);
  const [dismissedWhileBusy, setDismissedWhileBusy] = useState(false);
  useEffect(() => {
    if (dismissedWhileBusy && !busy) {
      setDismissedWhileBusy(false);
      close();
    }
  }, [dismissedWhileBusy, busy, close]);
  return (
    <Modal
      title={title}
      open
      onOpenChange={(open) => {
        if (open) return;
        if (!busy) close();
        else if (sheet) setDismissedWhileBusy(true);
      }}
    >
      <Modal.Content scrollable={false} style={fit ? undefined : { flex: 1 }}>
        <Language.Provider value={language}>{children}</Language.Provider>
      </Modal.Content>
    </Modal>
  );
}

export function useCopy() {
  const { locale } = useContext(Language);
  return useMemo(() => translator(locale), [locale]);
}

export function LanguagePicker({ theme }: { theme: Theme }) {
  const { choice, busy, choose, error } = useContext(Language);
  const tr = useCopy();
  const labels = {
    auto: tr("Automatic"),
    en: "English",
    tr: "Türkçe",
    "zh-CN": "简体中文",
  };
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
      }}
    >
      <Text style={{ color: surfaceColors(theme).foreground }}>
        {tr("Language")}
      </Text>
      {choices.map((lang) => (
        <Button
          key={lang}
          theme={theme}
          label={labels[lang]}
          disabled={busy}
          selected={choice === lang}
          action={() => choose(lang)}
        />
      ))}
      {error && (
        <Text style={{ color: surfaceColors(theme).statusDanger }}>
          {tr("Settings changed. Check the board and retry.")}
        </Text>
      )}
    </View>
  );
}
