// ============================================================
// GLOBAL SEARCH
// ============================================================

function syncGlobalSearchInput() {
  const input = document.getElementById('globalSearchInput');
  if (!input) return;
  const nextValue = currentView === 'search' ? (viewState.query || '') : '';
  if (input.value !== nextValue) input.value = nextValue;
}

function openGlobalSearch(query) {
  navigate('search', { query });
}

function restoreOverviewSearchFocus() {
  if (currentView !== 'overview' || !pendingOverviewSearchSelection) return;
  const input = document.getElementById('overviewSearchInput');
  if (!input) return;
  const { start, end } = pendingOverviewSearchSelection;
  input.focus({ preventScroll: true });
  input.setSelectionRange(start ?? input.value.length, end ?? input.value.length);
  pendingOverviewSearchSelection = null;
}

function restoreMeetingSearchFocus() {
  if (!currentView.startsWith('meetings') || !pendingMeetingSearchSelection) return;
  const input = document.getElementById('meetingSearchInput');
  if (!input) return;
  const { start, end } = pendingMeetingSearchSelection;
  pendingMeetingSearchSelection = null;
  requestAnimationFrame(() => {
    const nextInput = document.getElementById('meetingSearchInput');
    if (!nextInput) return;
    nextInput.focus({ preventScroll: true });
    nextInput.setSelectionRange(start ?? nextInput.value.length, end ?? nextInput.value.length);
  });
}
