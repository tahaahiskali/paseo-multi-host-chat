import { useCopy } from "./locales/language";
import { Text, TextInput, View } from "react-native";
import { Button, surfaceColors, type Theme } from "./controls";
import {
  ARRANGEMENT_CHOICES,
  COLUMN_CHOICES,
  MAX_BOARD_NAME,
  type BoardArrangement,
  type Board,
  type NamedBoard,
} from "./layout";

export function LayoutEditor({
  board,
  canDelete,
  busy,
  theme,
  renameDraft,
  setRenameDraft,
  handleRenameBoard,
  handleDeleteBoard,
  clearDragState,
  saveBoard,
  hostColumns,
  selectedMoveKey,
}: {
  board: NamedBoard;
  canDelete: boolean;
  busy: boolean;
  theme: Theme;
  renameDraft: string;
  setRenameDraft: (s: string) => void;
  handleRenameBoard: () => Promise<void>;
  handleDeleteBoard: () => Promise<void>;
  clearDragState: () => void;
  saveBoard: (change: Partial<Board>) => Promise<boolean>;
  hostColumns: boolean;
  selectedMoveKey: string;
}) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  const panels = board.panels ?? [];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
        {tr("Board")}
      </Text>
      <TextInput
        value={renameDraft}
        onChangeText={setRenameDraft}
        onSubmitEditing={() => {
          if (!busy && renameDraft.trim() && renameDraft.trim() !== board.name)
            void handleRenameBoard();
        }}
        maxLength={MAX_BOARD_NAME}
        accessibilityLabel={tr("Rename active board")}
        style={{
          minWidth: 120,
          maxWidth: 180,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 5,
          paddingHorizontal: 7,
          paddingVertical: 3,
          fontSize: 11,
          backgroundColor: colors.surface2,
          color: colors.foreground,
        }}
      />
      <Button
        label={tr("Rename")}
        theme={theme}
        disabled={
          busy || !renameDraft.trim() || renameDraft.trim() === board.name
        }
        action={() => void handleRenameBoard()}
      />
      {canDelete && (
        <Button
          label={tr("Delete board")}
          theme={theme}
          danger
          disabled={busy}
          action={() => void handleDeleteBoard()}
        />
      )}
      <View style={{ flex: 1 }} />
      <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
        {tr("Layout")}
      </Text>
      <Button
        label={tr("Equal sizes")}
        theme={theme}
        disabled={busy || !board.sizes}
        action={() => void saveBoard({ sizes: {} })}
      />
      {ARRANGEMENT_CHOICES.map((arrangement: BoardArrangement) => (
        <Button
          key={arrangement}
          label={
            arrangement === "hosts"
              ? tr("By host")
              : arrangement === "grid"
                ? tr("Grid")
                : arrangement === "tall-left"
                  ? tr("Tall left")
                  : tr("Tall right")
          }
          theme={theme}
          disabled={busy}
          selected={board.arrangement === arrangement}
          action={() => {
            clearDragState();
            void saveBoard({ arrangement });
          }}
        />
      ))}
      {!hostColumns && (
        <>
          {" "}
          <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
            {tr("Columns")}
          </Text>
          {COLUMN_CHOICES.map((choice) => (
            <Button
              key={String(choice)}
              label={choice === "auto" ? tr("Auto") : String(choice)}
              theme={theme}
              disabled={busy}
              selected={board.columns === choice}
              action={() => void saveBoard({ columns: choice })}
            />
          ))}
        </>
      )}
      {panels.length > 1 && !hostColumns && (
        <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
          {selectedMoveKey
            ? tr("Click another card or Place here to swap.")
            : tr("Drag a card header or click two cards to swap.")}
        </Text>
      )}
    </View>
  );
}
