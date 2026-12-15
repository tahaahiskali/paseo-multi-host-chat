import { useCopy } from "./locales/language";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import {
  useAgent,
  useAgents,
  type AgentRef,
  type PluginHostSummary as Host,
} from "@getpaseo/plugin/client";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { MAX_PANELS, panelKey, type Panel } from "./layout";
import { Button, surfaceColors, type Theme } from "./controls";

const toPanel = (ref: AgentRef): Panel => ({
  hostId: ref.hostId,
  agentId: ref.id,
});

function AgentChoice({
  agent,
  theme,
  selected,
  checked,
  choose,
  duplicate,
  disabled,
}: {
  agent: AgentRef;
  theme: Theme;
  duplicate: boolean;
  selected: boolean;
  checked: boolean;
  disabled: boolean;
  choose(title: string): void;
}) {
  const tr = useCopy();
  const a = useAgent(agent);
  if (!a) return null;
  const colors = surfaceColors(theme);
  const title =
    (a.title ?? a.provider) + (duplicate ? " · " + agent.id.slice(0, 8) : "");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${tr("Select")} ${title}`}
      accessibilityState={{ selected: checked }}
      disabled={selected || disabled}
      onPress={() => choose(title)}
      style={{
        padding: 9,
        opacity: selected ? 0.45 : 1,
        borderBottomWidth: 1,
        borderColor: colors.border,
        backgroundColor: checked ? colors.surface2 : colors.surface1,
      }}
    >
      <Text
        style={{
          color: colors.foreground,
          fontSize: 12,
          fontWeight: "600",
        }}
      >
        {checked ? "✓ " : ""}
        {title}
        {selected ? " " + tr("· Added") : ""}
      </Text>
      <Text
        numberOfLines={1}
        style={{ color: colors.foregroundMuted, fontSize: 10 }}
      >
        {a.provider} · {tr(a.status)} · {a.cwd}
      </Text>
    </Pressable>
  );
}

export function Picker({
  revision,
  addMany,
  goal,
  hosts,
  theme,
  existing,
  choose,
  close,
  disabled,
  error,
}: {
  revision: string | number;
  addMany?(items: Panel[], byHost: boolean): Promise<void>;
  goal?: number;
  hosts: readonly Host[];
  theme: Theme;
  existing: readonly Panel[];
  choose(p: Panel): void;
  close(): void;
  disabled: boolean;
  error: string;
}) {
  const tr = useCopy();
  const [multi, setMulti] = useState(false);
  const [pending, setPending] = useState<{ panel: Panel; label: string }[]>([]);
  const [byHost, setByHost] = useState(false);
  const [initialRevision] = useState(revision);
  const [saving, setSaving] = useState(false);
  const changed = initialRevision !== revision;
  const online = hosts.filter((h) => h.status === "online");
  const [hostId, setHostId] = useState(online[0]?.serverId ?? "");
  const [limit, setLimit] = useState(30);
  const [query, setQuery] = useState("");
  const selected = online.find((h) => h.serverId === hostId);
  const q = query.trim().toLowerCase();
  const agents = useAgents({
    hosts: selected ? [selected.serverId] : [],
    where: (a) =>
      a.hostId === selected?.serverId &&
      !a.background &&
      a.parentAgentId === null &&
      (!q ||
        [a.title, a.model, a.provider, a.cwd, a.id].some((v) =>
          v?.toLowerCase().includes(q),
        )),
    orderBy: ["lastActivityAt", "desc"],
  });
  const colors = surfaceColors(theme);
  const byTitle = useAgents({
    hosts: selected ? [selected.serverId] : [],
    where: (a) =>
      a.hostId === selected?.serverId &&
      !a.background &&
      a.parentAgentId === null,
    groupBy: (a) => a.title ?? a.provider,
  });
  const duplicates = new Set(
    byTitle
      .filter((g) => g.items.length > 1)
      .flatMap((g) => g.items.map((a) => a.key)),
  );
  const valid = useAgents({
    hosts: multi ? online.map((h) => h.serverId) : [],
    where: (a) =>
      multi &&
      !a.background &&
      a.parentAgentId === null &&
      a.status !== "closed" &&
      pending.some(
        ({ panel }) => panel.hostId === a.hostId && panel.agentId === a.id,
      ),
  });
  const available = new Set(valid.map((a) => panelKey(toPanel(a))));
  const missing = pending.some(
    ({ panel }) =>
      !online.some((h) => h.serverId === panel.hostId) ||
      !available.has(panelKey(panel)),
  );
  const checkedKeys = new Set(pending.map((x) => panelKey(x.panel)));
  const remaining = MAX_PANELS - existing.length - pending.length;
  const remove = (key: string) =>
    setPending((prev) => prev.filter((x) => panelKey(x.panel) !== key));
  const added = new Set(existing.map(panelKey));
  return (
    <Modal
      title={
        goal
          ? `${tr("Choose chat")} ${existing.length + 1}${tr(" of ")}${goal}`
          : tr("Select existing chat")
      }
      open
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <Modal.Content scrollable={false} style={{ flex: 1 }}>
        <View style={{ gap: 8, flex: 1, minHeight: 0 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
            {online.map((h) => (
              <Button
                key={h.serverId}
                label={
                  multi
                    ? h.label +
                      " · " +
                      pending.filter((x) => x.panel.hostId === h.serverId)
                        .length
                    : h.label
                }
                theme={theme}
                selected={selected?.serverId === h.serverId}
                action={() => {
                  setHostId(h.serverId);
                  setLimit(30);
                }}
              />
            ))}
          </View>
          {addMany && (
            <View
              style={{
                flexDirection: "row",
                gap: 6,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <Button
                theme={theme}
                label={tr("Select multiple")}
                selected={multi}
                disabled={saving || disabled}
                action={() => {
                  setMulti(!multi);
                  setPending([]);
                  setByHost(false);
                }}
              />
              {multi && (
                <>
                  <Button
                    theme={theme}
                    label={tr("By host")}
                    selected={byHost}
                    disabled={saving}
                    action={() => setByHost(!byHost)}
                  />
                  <Text style={{ color: colors.foregroundMuted }}>
                    {remaining} {tr("slots left")}
                  </Text>
                  <Button
                    theme={theme}
                    label={`${tr("Add chats")} (${pending.length})`}
                    variant="primary"
                    disabled={
                      saving ||
                      disabled ||
                      !pending.length ||
                      missing ||
                      changed ||
                      remaining < 0
                    }
                    action={async () => {
                      setSaving(true);
                      try {
                        await addMany(
                          pending.map((x) => x.panel),
                          byHost,
                        );
                      } finally {
                        setSaving(false);
                      }
                    }}
                  />
                </>
              )}
              <Button
                theme={theme}
                label={tr("Cancel")}
                disabled={saving}
                action={close}
              />
            </View>
          )}
          {multi && !!pending.length && (
            <ScrollView horizontal style={{ flexGrow: 0, minHeight: 38 }}>
              {pending.map(({ label, panel }) => (
                <Button
                  theme={theme}
                  key={panelKey(panel)}
                  label={"× " + label}
                  disabled={saving}
                  danger={!available.has(panelKey(panel))}
                  action={() => remove(panelKey(panel))}
                />
              ))}
            </ScrollView>
          )}
          {multi && (changed || missing) && (
            <Text style={{ color: colors.statusDanger }}>
              {changed
                ? tr("The board changed. Reopen the picker.")
                : tr("Remove unavailable chats or reconnect.")}
            </Text>
          )}
          {!!error && (
            <Text style={{ color: colors.statusDanger }}>
              {tr(error || "")}
            </Text>
          )}
          <TextInput
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setLimit(30);
            }}
            placeholder={tr("Search name, model, folder or session ID")}
            placeholderTextColor={colors.foregroundMuted}
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 5,
              padding: 8,
              backgroundColor: colors.surface2,
              color: colors.foreground,
            }}
          />
          <ScrollView style={{ flex: 1, minHeight: 92 }}>
            {agents.slice(0, limit).map((agent) => (
              <AgentChoice
                key={agent.key}
                agent={agent}
                theme={theme}
                duplicate={duplicates.has(agent.key)}
                selected={added.has(panelKey(toPanel(agent)))}
                checked={multi && checkedKeys.has(panelKey(toPanel(agent)))}
                disabled={
                  disabled ||
                  saving ||
                  (multi &&
                    remaining <= 0 &&
                    !checkedKeys.has(panelKey(toPanel(agent))))
                }
                choose={(title) => {
                  const panel = toPanel(agent);
                  if (!multi) return choose(panel);
                  const key = panelKey(panel);
                  setPending((prev) =>
                    prev.some((x) => panelKey(x.panel) === key)
                      ? prev.filter((x) => panelKey(x.panel) !== key)
                      : prev.length + existing.length >= MAX_PANELS
                        ? prev
                        : [
                            ...prev,
                            { panel, label: selected?.label + " · " + title },
                          ],
                  );
                }}
              />
            ))}
            {agents.length > limit && (
              <Button
                label={tr("Show more")}
                theme={theme}
                action={() => setLimit(limit + 30)}
              />
            )}
            {!agents.length && (
              <Text
                style={{ color: theme.colors.foregroundMuted, padding: 12 }}
              >
                {selected
                  ? tr("No matching sessions.")
                  : tr("Select an online host.")}
              </Text>
            )}
          </ScrollView>
        </View>
      </Modal.Content>
    </Modal>
  );
}
