import { inlineStep } from "./lib/direction";
import { useCallback, useEffect, useRef } from "react";
import { ChoiceStrip } from "./components/ChoiceStrip";
import { IconGripHorizontal, IconPlayerPause } from "@tabler/icons-react";
import { Tooltip } from "./components/Tooltip";
import { SearchBar } from "./components/SearchBar";
import { ClipboardList } from "./components/ClipboardList";
import { EmptyState, InvalidSearch } from "./components/EmptyState";
import { Settings } from "./components/Settings";
import { PreviewPanel } from "./components/PreviewPanel";
import { TransformMenu } from "./components/TransformMenu";
import { ContextMenu } from "./components/ContextMenu";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { activateForOverlay } from "./lib/activation";
import { Onboarding } from "./components/Onboarding";
import { ShortcutsHelp } from "./components/ShortcutsHelp";
import { FooterBar } from "./components/FooterBar";
import { AppFilterDropdown } from "./components/AppFilterDropdown";
import { TagFilterDropdown } from "./components/TagFilterDropdown";
import { TagEditor } from "./components/TagEditor";
import { UpdateBanner } from "./components/UpdateBanner";
import { TagColorsContext } from "./lib/tagColors";
import { I18nContext } from "./lib/i18n";
import { useNoFocusView } from "./hooks/useKeyboardNav";
import { useAppState } from "./hooks/useAppState";
import "./styles/FilterBar.css";

export default function App() {
  const state = useAppState();
  const {
    query,
    setQuery,
    searchRef,
    searchMode,
    setSearchMode,
    regexError,
    loading,
    isNoFocus,
    hasActiveOverlay,
    filtered,
    matchMap,
    titleMatchMap,
    noteMatchMap,
    filters,
    typeFilter,
    setTypeFilter,
    selectedIndex,
    setSelectedIndex,
    showSettings,
    setShowSettings,
    previewItem,
    setPreviewItem,
    transformItem,
    setTransformItem,
    contextMenu,
    setContextMenu,
    showShortcuts,
    setShowShortcuts,
    tagEditorItems,
    setTagEditorItems,
    handleEditTags,
    handleExcludeApp,
    refreshList,
    tagFilter,
    setTagFilter,
    handleTagRenamed,
    handleEditSelectedTags,
    showTagHint,
    tagFilterOpenSignal,
    tagColors,
    tagKeys,
    handleOpenTagFromSettings,
    handleEditPreviewTags,
    handlePreviewDelete,
    handlePreviewStar,
    handlePreviewPasteAlternate,
    handlePreviewReveal,
    handleTagsChanged,
    handleFilterByTag,
    handleTagDeleted,
    clearFilters,
    tagCounts,
    onboardingVisible,
    setOnboardingVisible,
    markOnboardingDone,
    newItemId,
    pastingItemId,
    multiSelected,
    setMultiSelected,
    monitorPaused,
    setMonitorPaused,
    settings,
    aiConfig,
    keyStatuses,
    keysReady,
    keysError,
    refreshKeyStatuses,
    retryKeyMigration,
    handleSaveSettings,
    handleSelect,
    handleCopyToClipboard,
    handleDelete,
    deleteConfirmation,
    handleStar,
    handlePreview,
    handleTransform,
    handleApplyTransform,
    submitJob,
    handleItemContextMenu,
    handleOpenInViewer,
    handleShowInExplorer,
    handleOcr,
    handlePreviewOcr,
    handleUpdateNote,
    handleToggleMultiSelect,
    handleBatchDelete,
    handleBatchCopy,
    handleTogglePin,
    handleToggleFollowCursor,
    filterCounts,
    appIcons,
    appFilter,
    setAppFilter,
    appCounts,
    appLastUsed,
    t,
    showError,
    updater,
  } = state;

  const unclosedGroup = /unterminated group|unclosed group/i.test(regexError ?? "");
  const unclosedClass = /unterminated character class|unclosed character class/i.test(
    regexError ?? "",
  );
  const reason = unclosedGroup
    ? t("search.unclosedGroup")
    : unclosedClass
      ? t("search.unclosedClass")
      : regexError;
  const correction = t(
    unclosedGroup ? "search.closeGroup" : unclosedClass ? "search.closeClass" : "search.fixRegex",
  );

  const viewerShortcut = ![
    settings.shortcutPinWindow,
    settings.shortcutFollowCursor,
    settings.hotkey,
    settings.plainTextHotkey,
  ].includes("Alt+KeyO");

  useNoFocusView(
    "undo",
    isNoFocus && state.canUndo && (!hasActiveOverlay || state.previewOnTop),
    state.noFocusGeneration,
  );

  // The welcome dialog mounts while hidden. Give it keyboard input on the first show.
  useEffect(() => {
    if (isNoFocus && onboardingVisible && !showSettings) activateForOverlay();
  }, [isNoFocus, onboardingVisible, showSettings]);

  // Activate window on search bar click — transitions from no-focus to focused mode.
  // Only wraps SearchBar, not the whole container — item clicks work without activation.
  // Its focus event must not reset the view: a click in the search field keeps the tag and
  // app filters and the selection.
  const handleMouseDown = useCallback(() => {
    activateForOverlay();
  }, []);

  // Settings has text fields: without activation, keys typed into them go to the app behind.
  const handleShowSettings = useCallback(() => {
    // Marks the focus event as ours: it can arrive before Settings has rendered, and an
    // unmarked focus event resets the view.
    activateForOverlay();
    setShowSettings(true);
  }, [setShowSettings]);

  // "5 of 23": the previewed clip's place in the list as filtered now.
  const previewIndex = previewItem ? filtered.findIndex((i) => i.id === previewItem.id) : -1;
  const previewPosition =
    previewIndex >= 0 ? { index: previewIndex + 1, total: filtered.length } : undefined;

  const typeTabsRef = useRef<HTMLDivElement>(null);

  if (showSettings) {
    return (
      <I18nContext.Provider value={t}>
        <TagColorsContext.Provider value={tagColors}>
          <div className="app-container">
            <Settings
              settings={settings}
              keyStatuses={keyStatuses}
              keysReady={keysReady}
              keysError={keysError}
              onKeysChanged={refreshKeyStatuses}
              onRetryKeys={retryKeyMigration}
              onSave={handleSaveSettings}
              onClose={() => setShowSettings(false)}
              onShowOnboarding={() => {
                setShowSettings(false);
                setOnboardingVisible(true);
              }}
              updater={updater}
              onDataChanged={refreshList}
              onTagRenamed={handleTagRenamed}
              onTagDeleted={handleTagDeleted}
              onOpenTag={handleOpenTagFromSettings}
            />
          </div>
        </TagColorsContext.Provider>
      </I18nContext.Provider>
    );
  }

  return (
    <I18nContext.Provider value={t}>
      <TagColorsContext.Provider value={tagColors}>
        <div className="app-container popup">
          {settings.windowMode === "pinned" && (
            <div className="drag-handle" role="presentation" data-tauri-drag-region>
              <IconGripHorizontal aria-hidden />
            </div>
          )}
          {!updater.storeBuild && !updater.isolatedBuild && (
            <UpdateBanner
              status={updater.status}
              onDownload={updater.downloadAndInstall}
              onRestart={updater.restartApp}
              onDismiss={updater.dismiss}
            />
          )}
          {onboardingVisible && (
            <Onboarding
              hotkey={settings.hotkey}
              onDone={() => {
                markOnboardingDone();
                setOnboardingVisible(false);
              }}
            />
          )}
          {previewItem && (
            <PreviewPanel
              noFocusKeys={isNoFocus && state.previewOnTop}
              item={previewItem}
              onClose={() => setPreviewItem(null)}
              onUpdateNote={handleUpdateNote}
              onPaste={handleSelect}
              onCopy={handleCopyToClipboard}
              onPasteAlternate={handlePreviewPasteAlternate}
              onStar={handlePreviewStar}
              isCopyOnly={settings.windowMode === "pinned" || settings.pasteMode === "copy"}
              pasteFormat={settings.pasteFormat ?? "plain"}
              position={previewPosition}
              onDelete={handlePreviewDelete}
              onOpenInViewer={handleOpenInViewer}
              viewerShortcut={viewerShortcut}
              onOcr={handlePreviewOcr}
              onTransform={handleTransform}
              onRevealChange={handlePreviewReveal}
              onEditTags={handleEditPreviewTags}
              onFilterTag={handleFilterByTag}
              appIcons={appIcons}
            />
          )}
          {deleteConfirmation && (
            <ConfirmDialog
              title={t(
                deleteConfirmation.total === 1
                  ? "confirm.deleteClipTitle"
                  : "confirm.deleteClipsTitle",
                { total: deleteConfirmation.total },
              )}
              message={t(
                deleteConfirmation.total === 1
                  ? "confirm.deleteTagged"
                  : deleteConfirmation.tagged === 1
                    ? "confirm.deleteTaggedOne"
                    : "confirm.deleteTaggedMany",
                { total: deleteConfirmation.total, tagged: deleteConfirmation.tagged },
              )}
              confirmLabel={t(
                deleteConfirmation.total === 1
                  ? "confirm.deleteClipButton"
                  : "confirm.deleteClipsButton",
                { total: deleteConfirmation.total },
              )}
              onConfirm={deleteConfirmation.onConfirm}
              onCancel={deleteConfirmation.onCancel}
            />
          )}
          {transformItem && (
            <TransformMenu
              item={transformItem}
              contentType={transformItem.content_type === "image" ? "image" : "text"}
              onApply={(text: string) => handleApplyTransform(text, transformItem.id)}
              onClose={() => setTransformItem(null)}
              aiPrompts={settings.customAIPrompts ?? []}
              aiConfig={aiConfig}
              submitJob={submitJob}
            />
          )}
          {showShortcuts && (
            <ShortcutsHelp
              onClose={() => setShowShortcuts(false)}
              shortcutPinWindow={settings.shortcutPinWindow}
              shortcutFollowCursor={settings.shortcutFollowCursor}
              globalHotkeys={[settings.hotkey, settings.plainTextHotkey]}
              viewerShortcut={viewerShortcut}
              windowMode={settings.windowMode}
              pasteMode={settings.pasteMode}
            />
          )}
          {tagEditorItems && (
            <TagEditor
              items={tagEditorItems}
              onClose={() => setTagEditorItems(null)}
              onChanged={handleTagsChanged}
              onError={showError}
            />
          )}
          {contextMenu && (
            <ContextMenu
              x={contextMenu.x}
              y={contextMenu.y}
              item={contextMenu.item}
              onClose={() => setContextMenu(null)}
              onPaste={handleSelect}
              onCopy={handleCopyToClipboard}
              isCopyOnly={settings.windowMode === "pinned" || settings.pasteMode === "copy"}
              onStar={handleStar}
              onDelete={handleDelete}
              onPreview={handlePreview}
              onOpenInViewer={handleOpenInViewer}
              onShowInExplorer={handleShowInExplorer}
              onOcr={handleOcr}
              onTransform={handleTransform}
              onEditTags={handleEditTags}
              onExcludeApp={handleExcludeApp}
              excludedApps={settings.excludedApps}
              appIcons={appIcons}
              quickAccessPrompts={
                settings.customAIPrompts?.filter((p) => p.quickAccess && p.name && p.prompt) ?? []
              }
              aiConfig={aiConfig}
              submitJob={submitJob}
              onError={showError}
            />
          )}
          <div onMouseDown={handleMouseDown}>
            <SearchBar
              blocked={hasActiveOverlay}
              ref={searchRef}
              value={query}
              onChange={setQuery}
              listId={!regexError && !loading && filtered.length ? "clip-list" : undefined}
              activeDescendant={
                !loading && filtered[selectedIndex]
                  ? `clip-item-${filtered[selectedIndex].id}`
                  : undefined
              }
              tags={tagKeys}
              searchMode={searchMode}
              onToggleMode={() => setSearchMode((m) => (m === "fuzzy" ? "regex" : "fuzzy"))}
              regexError={reason}
              correction={correction}
              // The count also shows while a tag or app filter narrows the list.
              resultCount={loading ? undefined : filtered.length}
              showCount={!!(query || tagFilter || appFilter)}
            />
          </div>
          <div className="popup-bar filter-bar" role="toolbar" aria-label={t("filter.label")}>
            <ChoiceStrip
              kind="filters"
              strip={typeTabsRef}
              selected={filters.indexOf(typeFilter)}
              contentKey={JSON.stringify([
                filters,
                filterCounts,
                appFilter,
                tagFilter,
                Object.keys(appCounts).length > 0,
                Object.keys(tagCounts).length > 0,
              ])}
            >
              <div
                className="filter-bar__types"
                role="group"
                aria-label={t("filter.type")}
                ref={typeTabsRef}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  const idx = filters.indexOf(typeFilter);
                  const step = inlineStep(e.key);
                  let next = -1;
                  if (step) next = (idx + step + filters.length) % filters.length;
                  else if (e.key === "Home") next = 0;
                  else if (e.key === "End") next = filters.length - 1;
                  if (next >= 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    setTypeFilter(filters[next]);
                    setSelectedIndex(0);
                    const buttons = e.currentTarget.querySelectorAll("button");
                    buttons[next]?.focus();
                  }
                }}
              >
                {filters.map((f) => {
                  const [label, count] =
                    f === "all"
                      ? [t("filter.all"), filterCounts.all]
                      : f === "starred"
                        ? [t("filter.pinned"), filterCounts.starred]
                        : f === "text"
                          ? [t("filter.text"), filterCounts.text]
                          : f === "image"
                            ? [t("filter.images"), filterCounts.image]
                            : [t("filter.notes"), filterCounts.notes];
                  return (
                    <button
                      key={f}
                      className={`filter-bar__chip ${
                        typeFilter !== f
                          ? ""
                          : f === "all" && (tagFilter || appFilter)
                            ? "filter-bar__chip--scoped"
                            : "filter-bar__chip--active"
                      }`}
                      aria-pressed={typeFilter === f}
                      // Narrow windows hide the visible count; the name keeps it.
                      aria-label={`${label}, ${t(count === 1 ? "filter.oneClip" : "aria.listCount", { count })}`}
                      tabIndex={typeFilter === f ? 0 : -1}
                      onClick={() => {
                        setTypeFilter(f);
                        setSelectedIndex(0);
                      }}
                    >
                      <span>{label}</span>
                      <span className="filter-bar__count tabular-nums">{count}</span>
                    </button>
                  );
                })}
              </div>
            </ChoiceStrip>
            <span className="filter-bar__separator" aria-hidden="true" />
            <div className="filter-bar__dropdowns">
              {Object.keys(appCounts).length > 0 && (
                <AppFilterDropdown
                  appFilter={appFilter}
                  setAppFilter={setAppFilter}
                  appCounts={appCounts}
                  appLastUsed={appLastUsed}
                  appIcons={appIcons}
                />
              )}
              <TagFilterDropdown
                tagFilter={tagFilter}
                setTagFilter={setTagFilter}
                tagCounts={tagCounts}
                openSignal={tagFilterOpenSignal}
              />
            </div>
          </div>
          {monitorPaused && (
            <div className="popup-bar paused-banner" role="status">
              <IconPlayerPause aria-hidden="true" />
              <Tooltip text={t("footer.monitorPaused")} overflowOnly describe>
                <span data-tooltip-label>{t("footer.monitorPaused")}</span>
              </Tooltip>
              <button className="bar-button" onClick={() => setMonitorPaused(false)}>
                {t("footer.resume")}
              </button>
            </div>
          )}
          {reason ? (
            <InvalidSearch reason={reason} correction={correction} />
          ) : loading ? (
            <div className="empty-state">
              <div className="empty-state__inner">{t("loading")}</div>
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              hasQuery={!!query}
              failure={state.searchFailure}
              filter={tagFilter ? "tag" : appFilter || typeFilter !== "all" ? "other" : null}
              onClearFilters={clearFilters}
            />
          ) : (
            <ClipboardList
              items={filtered}
              isNoFocus={isNoFocus}
              noFocusGeneration={state.noFocusGeneration}
              hasActiveOverlay={hasActiveOverlay}
              selectedIndex={selectedIndex}
              selectionVersion={state.selectionVersion}
              onSelect={handleSelect}
              onStar={handleStar}
              onDelete={handleDelete}
              onItemContextMenu={handleItemContextMenu}
              matchMap={matchMap}
              titleMatchMap={titleMatchMap}
              noteMatchMap={noteMatchMap}
              newItemId={newItemId}
              pastingItemId={pastingItemId}
              multiSelected={multiSelected}
              onToggleMultiSelect={handleToggleMultiSelect}
              onSelectedIndexChange={setSelectedIndex}
              appIcons={appIcons}
            />
          )}
          <FooterBar
            multiSelectedCount={multiSelected.size}
            separator={state.batchSeparator}
            onBatchCopy={handleBatchCopy}
            onBatchDelete={handleBatchDelete}
            onBatchTags={handleEditSelectedTags}
            showTagHint={showTagHint}
            onCancelSelection={() => setMultiSelected(new Set())}
            onShowShortcuts={() => setShowShortcuts(true)}
            monitorPaused={monitorPaused}
            onTogglePause={() => setMonitorPaused((p) => !p)}
            onTogglePin={handleTogglePin}
            windowMode={settings.windowMode ?? "normal"}
            pasteMode={settings.pasteMode ?? "auto"}
            onToggleFollowCursor={handleToggleFollowCursor}
            onShowSettings={handleShowSettings}
            hasSearchQuery={!!query}
            hasTarget={!loading && !reason && !!filtered[selectedIndex]}
            isPreviewOpen={!!previewItem}
          />
        </div>
      </TagColorsContext.Provider>
    </I18nContext.Provider>
  );
}
