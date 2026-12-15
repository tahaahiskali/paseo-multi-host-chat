import { useState, useSyncExternalStore } from "react";
import { Text, TextInput, View } from "react-native";
import { Button, surfaceColors, type Theme } from "./controls";
import type { Journal } from "./journal";

export function Recovery({
  journal,
  theme,
}: {
  journal: Journal;
  theme: Theme;
}) {
  const working = useSyncExternalStore(
    journal.subscribe,
    journal.isWorking,
    journal.isWorking,
  );
  const [password, set] = useState("");
  const [confirm, ask] = useState(false);
  const c = surfaceColors(theme);
  const text = { color: c.foreground, fontSize: 13 };
  const unlock = journal.locked;
  const entry = unlock || !journal.protected;
  const ready = journal.available && !!globalThis.crypto?.subtle;
  return (
    <View
      style={{
        gap: 8,
        padding: 12,
        borderRadius: 8,
        backgroundColor: c.surface2,
      }}
    >
      <Text style={{ ...text, fontWeight: "600" }}>
        {unlock
          ? "Unlock local recovery"
          : journal.protected
            ? "Encrypted local recovery"
            : journal.enabled
              ? "Protect existing recovery"
              : "Local recovery"}
      </Text>
      {entry && ready && (
        <>
          <Text style={text}>
            Drafts, attachments, task summaries and templates stay in this
            browser profile. Reopening requires your passphrase. A lost
            passphrase cannot be recovered.
          </Text>
          <TextInput
            value={password}
            onChangeText={set}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={c.foregroundMuted}
            placeholder="Recovery passphrase"
            accessibilityLabel="Recovery passphrase"
            style={{
              ...text,
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 6,
              padding: 9,
            }}
          />
          <Button
            theme={theme}
            label={unlock ? "Unlock" : "Enable local recovery"}
            disabled={working || password.length < (unlock ? 1 : 10)}
            action={() => {
              void journal.write(unlock ? "unlock" : "enable", password);
              set("");
            }}
          />
        </>
      )}
      {!ready && (
        <Text style={text}>
          Use a secure browser context with storage enabled for recovery.
        </Text>
      )}
      {unlock && (
        <Button
          theme={theme}
          label="Use memory only"
          disabled={working}
          action={() => journal.skip()}
        />
      )}
      {(journal.enabled || unlock) && (
        <Button
          theme={theme}
          label={confirm ? "Confirm erase" : "Erase local recovery"}
          disabled={working}
          danger
          action={() => {
            if (journal.isWorking()) return;
            if (confirm) {
              void journal.write("erase");
              ask(false);
            } else ask(true);
          }}
        />
      )}
      {confirm && (
        <Button
          theme={theme}
          label="Keep saved copy"
          action={() => ask(false)}
        />
      )}
      {!!journal.issue && (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: c.statusWarning }}
        >
          {journal.issue}
        </Text>
      )}
    </View>
  );
}
