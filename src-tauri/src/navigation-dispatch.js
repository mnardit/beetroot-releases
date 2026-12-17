function dispatchNoFocusNavigation(handler, action, vk, generation, allowRetry, escape) {
  // Resume after Enter if the popup stayed open. An unhandled Escape still hides it.
  var finish = function (deleted) {
    try {
      if (action === "enter" && window.__beetrootPopup === generation) {
        window.__TAURI_INTERNALS__
          .invoke("confirm_no_focus", { generation, enterDone: true })
          .catch(function () {});
      } else if (action === "delete") {
        window.__TAURI_INTERNALS__
          .invoke("confirm_no_focus", { generation, deleteDone: deleted === true })
          .catch(function () {});
      } else if (action === "escape") {
        window.__TAURI_INTERNALS__.invoke("hide_window", { generation }).catch(function () {});
      }
    } catch (_) {}
  };
  // A reloaded page may have lost the popup id. Only the native side can
  // tell whether this Escape still belongs to the visible popup.
  if (window.__beetrootPopup !== generation) return finish();
  try {
    if (typeof window[handler] === "function") {
      var result = window[handler](action);
      if (action === "enter" || action === "delete")
        Promise.resolve(result).then(finish, function () {
          finish();
        });
      if (escape) {
        window.__TAURI_INTERNALS__
          .invoke("confirm_no_focus", { generation, escape })
          .catch(function () {});
      }
      return;
    } else if (allowRetry) {
      var retry = { vk, generation };
      if (action.startsWith("search:")) retry.text = action.slice("search:".length);
      window.__TAURI_INTERNALS__.invoke("retry_no_focus_navigation", retry).catch(finish);
      return;
    }
  } catch (_) {
    // A handler that threw may have done part of its work. Never retry it.
  }
  finish();
}
