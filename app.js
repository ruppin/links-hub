/* Links Hub - single-file app logic (vanilla JS)
   - Persist under localStorage key "linksHub:data"
   - Data model: { categories: [...], links: [...] }
*/
(() => {
  const STORAGE_KEY = "linksHub:data";
  // DOM references
  const categoriesList = document.getElementById("categoriesList");
  const linksContainer = document.getElementById("linksContainer");
  const emptyState = document.getElementById("emptyState");
  const newLinkBtn = document.getElementById("newLinkBtn");
  const addCatBtn = document.getElementById("addCatBtn");
  const modal = document.getElementById("modal");
  const modalClose = document.getElementById("modalClose");
  const linkForm = document.getElementById("linkForm");
  const modalTitle = document.getElementById("modalTitle");
  const linkCategorySelect = document.getElementById("linkCategory");
  const saveLinkBtn = document.getElementById("saveLinkBtn");
  const cancelLinkBtn = document.getElementById("cancelLinkBtn");
  const toast = document.getElementById("toast");
  const toastMsg = document.getElementById("toastMsg");
  const undoBtn = document.getElementById("undoBtn");
  const searchInput = document.getElementById("searchInput");
  const tagFilter = document.getElementById("tagFilter");
  const sortSelect = document.getElementById("sortSelect");
  const importBtn = document.getElementById("importBtn");
  const importPanel = document.getElementById("importPanel");
  const importText = document.getElementById("importText");
  const importFile = document.getElementById("importFile");
  const applyImport = document.getElementById("applyImport");
  const cancelImport = document.getElementById("cancelImport");
  const exportBtn = document.getElementById("exportBtn");
  const quickLinksContainer = document.getElementById("quickLinksContainer");

  // in-memory
  let state = { categories: [], links: [] };
  let selectedCategoryId = null;
  let undoStack = null; // store last deleted item for undo
  let editingLinkId = null;
  // quick view always shown at right; no toggle needed

  // ---------- Utilities ----------
  const uid = (prefix = "") => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}`;
  const nowIso = () => new Date().toISOString();

  // simple debounce helper
  function debounce(fn, wait = 200) {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(()=> fn.apply(this, args), wait); };
  }

  // load/save
  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) state = JSON.parse(raw);
      // ensure arrays
      state.categories = state.categories || [];
      state.links = state.links || [];
    } catch (e) {
      console.error("Failed to parse storage", e);
      state = { categories: [], links: [] };
    }
  }
  function saveData() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // find helpers
  const getCategory = id => state.categories.find(c => c.id === id);
  const getLinksFor = id => state.links.filter(l => l.categoryId === id).sort((a,b) => (a.order||0)-(b.order||0));

  // ---------- Search UI helpers ----------
  // create search count badge and clear button next to search input (if not already)
  let searchCountEl = null;
  let clearSearchBtn = null;
  function ensureSearchControls() {
    const wrap = searchInput.parentElement;
    if (!wrap) return;
    if (!searchCountEl) {
      searchCountEl = document.createElement("span");
      searchCountEl.className = "small";
      searchCountEl.style.marginLeft = "8px";
      searchCountEl.style.opacity = "0.9";
      wrap.appendChild(searchCountEl);
    }
    if (!clearSearchBtn) {
      clearSearchBtn = document.createElement("button");
      clearSearchBtn.type = "button";
      clearSearchBtn.title = "Clear search (Esc)";
      clearSearchBtn.textContent = "✕";
      clearSearchBtn.style.marginLeft = "8px";
      clearSearchBtn.style.padding = "6px 8px";
      clearSearchBtn.style.borderRadius = "6px";
      clearSearchBtn.style.border = "none";
      clearSearchBtn.style.cursor = "pointer";
      clearSearchBtn.addEventListener("click", () => {
        updateSearch("");
        searchInput.focus();
      });
      wrap.appendChild(clearSearchBtn);
    }
  }

  // count matches for current query and tag in selected category (or all if none)
  function countMatches() {
    const q = (searchInput.value || "").trim().toLowerCase();
    const tag = tagFilter.value;
    const catId = selectedCategoryId;

    // if there's a query, search across all links; otherwise limit to category if selected
    const source = q ? state.links : (catId ? getLinksFor(catId) : state.links);
    let items = source;
    if (q) {
      items = items.filter(l => 
        (l.title||"").toLowerCase().includes(q) ||
        (l.url||"").toLowerCase().includes(q) ||
        (l.notes||"").toLowerCase().includes(q) ||
        ((l.tags||[]).join(" ").toLowerCase().includes(q))
      );
    }
    if (tag) items = items.filter(l => (l.tags||[]).includes(tag));
    return items.length;
  }

  // update search input value and trigger renders
  const _doSearchUpdate = () => {
    renderLinks();
    renderQuickLinksPanel();
    if (!searchCountEl) ensureSearchControls();
    const n = countMatches();
    searchCountEl.textContent = n === 0 ? "0 matches" : `${n} match${n===1?"":"es"}`;
    clearSearchBtn.style.display = (searchInput.value.trim() ? "inline-block" : "none");
  };
  const updateSearch = debounce(() => _doSearchUpdate(), 180);

  // ---------- Rendering ----------
  function renderCategories() {
    categoriesList.innerHTML = "";
    // ensure at least one default category
    if (state.categories.length === 0) {
      const defaultId = uid("cat-");
      state.categories.push({ id: defaultId, name: "General", collapsed: false });
      selectedCategoryId = defaultId;
      saveData();
    }
    // if selectedCategoryId missing pick first
    if (!selectedCategoryId || !getCategory(selectedCategoryId)) selectedCategoryId = state.categories[0].id;

    state.categories.forEach(cat => {
      const li = document.createElement("li");
      li.className = "cat-item";
      li.setAttribute("role","listitem");
      li.setAttribute("aria-selected", String(cat.id === selectedCategoryId));
      li.tabIndex = 0;

      const left = document.createElement("div");
      left.style.display = "flex"; left.style.alignItems = "center"; left.style.gap = "8px";

      const name = document.createElement("span");
      name.textContent = cat.name;
      name.style.fontWeight = cat.id === selectedCategoryId ? "600" : "500";
      left.appendChild(name);

      li.appendChild(left);

      const actions = document.createElement("div");
      actions.className = "cat-actions";
      actions.innerHTML = `
        <button class="small" data-action="edit" title="Edit category">✎</button>
        <button class="small" data-action="del" title="Delete category">🗑</button>
      `;
      li.appendChild(actions);

      // events
      li.addEventListener("click", (e) => {
        if (e.target && e.target.dataset && e.target.dataset.action) return; // action handled below
        selectedCategoryId = cat.id;
        // repopulate tag filter with tags for this category
        populateTagFilter(selectedCategoryId);
        renderAll();
      });
      li.addEventListener("keydown", (e) => { if (e.key === "Enter") { selectedCategoryId = cat.id; populateTagFilter(selectedCategoryId); renderAll(); } });

      actions.addEventListener("click", (e) => {
        const a = e.target.dataset.action;
        if (a === "edit") editCategoryPrompt(cat.id);
        if (a === "del") deleteCategoryConfirm(cat.id);
        e.stopPropagation();
      });

      categoriesList.appendChild(li);
    });

    // populate category select in modal
    linkCategorySelect.innerHTML = "";
    state.categories.forEach(c => {
      const opt = document.createElement("option");
      opt.value = c.id; opt.textContent = c.name;
      linkCategorySelect.appendChild(opt);
    });

    // populate tag filter for currently selected category (or all if none)
    populateTagFilter(selectedCategoryId);
  }

  function populateTagFilter(categoryId = null) {
    // collect tags from either all links or links in the given category
    const tags = new Set();
    const sources = categoryId ? state.links.filter(l => l.categoryId === categoryId) : state.links;
    sources.forEach(l => (l.tags||[]).forEach(t => tags.add(t)));
    const prev = tagFilter.value; // preserve selection if possible
    tagFilter.innerHTML = '<option value="">All tags</option>';
    Array.from(tags).sort().forEach(t => {
      const o = document.createElement("option");
      o.value = t;
      o.textContent = t;
      tagFilter.appendChild(o);
    });
    // restore previous selection if still present
    if (prev && Array.from(tagFilter.options).some(o => o.value === prev)) tagFilter.value = prev;
  }

  function renderLinks() {
    const q = (searchInput.value || "").trim().toLowerCase();
    const tag = tagFilter.value;
    const sortBy = sortSelect.value;
    const container = linksContainer;
    container.innerHTML = "";

    // detailed card rendering for middle column (cards list)

    // when searching, show matches across all categories
    if (!selectedCategoryId && !q) { emptyState.style.display = "block"; return; }

    let items = q ? state.links.slice() : getLinksFor(selectedCategoryId);

    // filtering
    if (q) {
      items = items.filter(l =>
        (l.title||"").toLowerCase().includes(q) ||
        (l.url||"").toLowerCase().includes(q) ||
        (l.notes||"").toLowerCase().includes(q) ||
        ((l.tags||[]).join(", ").toLowerCase().includes(q))
      );
    }
    if (tag) items = items.filter(l => (l.tags||[]).includes(tag));

    // sorting
    if (sortBy === "recent") items = items.slice().sort((a,b)=> (b.createdAt||"") > (a.createdAt||"") ? 1 : -1);
    if (sortBy === "alpha") items = items.slice().sort((a,b)=> (a.title||"").localeCompare(b.title||""));

    if (items.length === 0) {
      emptyState.style.display = "block";
      return;
    } else emptyState.style.display = "none";

    items.forEach(link => {
      const card = document.createElement("article");
      card.className = "card";
      card.draggable = true;
      card.dataset.linkId = link.id;

      // drag events for ordering (only meaningful when showing one category)
      card.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/plain", link.id);
        card.classList.add("dragging");
      });
      card.addEventListener("dragend", () => card.classList.remove("dragging"));
      card.addEventListener("dragover", (e) => e.preventDefault());
      card.addEventListener("drop", (e) => {
        e.preventDefault();
        const draggedId = e.dataTransfer.getData("text/plain");
        if (!draggedId || draggedId === link.id) return;
        // only reorder when not in cross-category search mode
        if (!q) reorderLinksWithinCategory(selectedCategoryId, draggedId, link.id);
      });

      const h3 = document.createElement("h3");
      h3.textContent = link.title || link.url;

      const meta = document.createElement("div");
      meta.className = "meta";
      const parts = [
        `<div class="small">${new Date(link.createdAt).toLocaleString()}</div>`,
        `<div class="small">${link.url.replace(/^https?:\/\//,"")}</div>`
      ];
      // when showing cross-category results include category name for context
      if (q) {
        const cat = getCategory(link.categoryId);
        if (cat) parts.push(`<div class="small">Category: ${cat.name}</div>`);
      }
      meta.innerHTML = parts.join("");

      const tagsWrap = document.createElement("div");
      tagsWrap.className = "tags";
      (link.tags||[]).forEach(t => {
        const s = document.createElement("span");
        s.className = "tag"; s.textContent = t;
        // clicking a tag sets the tag filter and updates views
        s.addEventListener("click", (ev) => {
          ev.stopPropagation();
          tagFilter.value = t;
          renderLinks();
          renderQuickLinksPanel();
        });
        tagsWrap.appendChild(s);
      });

      const notes = document.createElement("div");
      notes.className = "small"; notes.textContent = link.notes || "";

      const actions = document.createElement("div");
      actions.className = "actions";
      actions.innerHTML = `
        <button data-action="open" title="Open link">Open</button>
        <button data-action="copy" title="Copy URL">Copy</button>
        <button data-action="edit" title="Edit">Edit</button>
        <button data-action="del" title="Delete">Delete</button>
      `;

      actions.addEventListener("click", (e) => {
        const act = e.target.dataset.action;
        if (act === "open") openLink(link);
        if (act === "copy") copyToClipboard(link.url);
        if (act === "edit") openEditLink(link.id);
        if (act === "del") deleteLinkConfirm(link.id);
      });

      card.appendChild(h3);
      card.appendChild(meta);
      if ((link.tags||[]).length) card.appendChild(tagsWrap);
      if (link.notes) card.appendChild(notes);
      card.appendChild(actions);

      container.appendChild(card);
    });
  }

  // Inserted: render quick-links panel (shows title-only stacked links for selected category)
  function renderQuickLinksPanel() {
    const container = quickLinksContainer;
    if (!container) return;
    container.innerHTML = "";

    const q = (searchInput.value || "").trim().toLowerCase();
    const tag = tagFilter.value;

    // if searching, show matches across all categories; otherwise show links in selected category
    let items = q ? state.links.slice() : (selectedCategoryId ? getLinksFor(selectedCategoryId) : []);

    // apply search filter when present
    if (q) {
      items = items.filter(l =>
        (l.title || "").toLowerCase().includes(q) ||
        (l.url || "").toLowerCase().includes(q) ||
        (l.notes || "").toLowerCase().includes(q) ||
        ((l.tags || []).join(" ").toLowerCase().includes(q))
      );
    }

    // apply tag filter
    if (tag) {
      items = items.filter(l => (l.tags || []).includes(tag));
    }

    if (items.length === 0) {
      container.innerHTML = "<div class='small'>No links</div>";
      return;
    }

    // create stacked title-only links
    items.forEach(l => {
      const a = document.createElement("a");
      a.className = "quick-item";
      a.href = l.url;
      a.textContent = l.title || l.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      container.appendChild(a);
    });
  }

  function renderAll() {
    renderCategories();
    renderLinks();
    renderQuickLinksPanel(); // always update right panel
  }

  // ---------- Actions ----------
  function openLink(link) {
    if (link.openInNewTab) window.open(link.url, "_blank");
    else window.location.href = link.url;
  }
  function copyToClipboard(text) {
    navigator.clipboard?.writeText(text).then(()=> showToast("URL copied"));
  }

  // reorder by placing draggedId before targetId
  function reorderLinksWithinCategory(catId, draggedId, beforeId) {
    const list = state.links.filter(l => l.categoryId === catId).sort((a,b)=> (a.order||0)-(b.order||0));
    const dragged = list.find(l=>l.id===draggedId);
    if (!dragged) return;
    const without = list.filter(l => l.id !== draggedId);
    const idx = without.findIndex(l=>l.id===beforeId);
    if (idx === -1) without.push(dragged); else without.splice(idx,0,dragged);
    // reassign order
    without.forEach((l,i)=>{ l.order = i; });
    // replace in state.links
    state.links = state.links.filter(l => l.categoryId !== catId).concat(without);
    saveData(); renderAll();
    showToast("Order updated");
  }

  // Category management
  function addCategoryPrompt() {
    const name = prompt("Category name:");
    if (!name) return;
    const id = uid("cat-");
    state.categories.push({ id, name: name.trim(), collapsed:false });
    saveData();
    selectedCategoryId = id;
    renderAll();
  }
  function editCategoryPrompt(catId) {
    const cat = getCategory(catId); if (!cat) return;
    const name = prompt("Edit category name:", cat.name); if (!name) return;
    cat.name = name.trim();
    saveData();
    renderAll();
  }
  function deleteCategoryConfirm(catId) {
    const cat = getCategory(catId); if (!cat) return;
    if (!confirm(`Delete category "${cat.name}" and all its links?`)) return;
    // save for undo
    const removedLinks = state.links.filter(l=>l.categoryId===catId);
    undoStack = { type: "delete-category", category: {...cat}, links: removedLinks };
    state.categories = state.categories.filter(c=>c.id!==catId);
    state.links = state.links.filter(l=>l.categoryId!==catId);
    if (selectedCategoryId === catId) selectedCategoryId = state.categories[0]?.id || null;
    saveData(); renderAll();
    showUndoToast(`Deleted category "${cat.name}"`);
  }

  // Links management
  function openNewLinkModal() {
    editingLinkId = null;
    modalTitle.textContent = "New Link";
    linkForm.reset();
    // set category select to selectedCategoryId
    linkCategorySelect.value = selectedCategoryId || (state.categories[0] && state.categories[0].id);
    showModal();
  }

  function openEditLink(id) {
    const link = state.links.find(l=>l.id===id); if (!link) return;
    editingLinkId = id;
    modalTitle.textContent = "Edit Link";
    linkForm.title.value = link.title || "";
    linkForm.url.value = link.url || "";
    linkForm.categoryId.value = link.categoryId;
    linkForm.tags.value = (link.tags||[]).join(", ");
    linkForm.notes.value = link.notes || "";
    linkForm.openInNewTab.checked = !!link.openInNewTab;
    showModal();
  }

  function saveLinkFromForm(e) {
    e.preventDefault();
    const f = linkForm;
    const payload = {
      title: f.title.value.trim(),
      url: f.url.value.trim(),
      categoryId: f.categoryId.value,
      tags: (f.tags.value || "").split(",").map(s=>s.trim()).filter(Boolean),
      notes: f.notes.value.trim(),
      openInNewTab: f.openInNewTab.checked
    };
    if (!payload.title || !payload.url) { alert("Title and URL are required"); return; }

    if (editingLinkId) {
      // update
      const link = state.links.find(l=>l.id===editingLinkId);
      Object.assign(link, payload, { updatedAt: nowIso() });
      saveData();
      renderAll();
      showToast("Link updated");
    } else {
      // create
      const id = uid("lnk-");
      const createdAt = nowIso();
      const order = (getLinksFor(payload.categoryId).length);
      const newLink = { id, createdAt, updatedAt: createdAt, order, ...payload };
      state.links.push(newLink);
      saveData();
      selectedCategoryId = payload.categoryId;
      renderAll();
      showToast("Link added");
    }
    hideModal();
  }

  function deleteLinkConfirm(id) {
    const link = state.links.find(l=>l.id===id); if (!link) return;
    if (!confirm(`Delete link "${link.title}"?`)) return;
    undoStack = { type: "delete-link", link: {...link} };
    state.links = state.links.filter(l=>l.id!==id);
    saveData();
    renderAll();
    showUndoToast(`Deleted "${link.title}"`);
  }

  // Undo / toast
  function showToast(msg) {
    toastMsg.textContent = msg;
    toast.hidden = false;
    undoBtn.hidden = true;
    setTimeout(()=> { toast.hidden = true; }, 2500);
  }
  function showUndoToast(msg) {
    toastMsg.textContent = msg;
    toast.hidden = false;
    undoBtn.hidden = false;
    // auto hide after 6s and drop undo
    const t = setTimeout(()=> { toast.hidden = true; undoStack = null; }, 6000);
    undoBtn.onclick = () => {
      if (!undoStack) return;
      if (undoStack.type === "delete-link") {
        state.links.push(undoStack.link);
      } else if (undoStack.type === "delete-category") {
        state.categories.push(undoStack.category);
        state.links = state.links.concat(undoStack.links || []);
      }
      saveData(); renderAll();
      toast.hidden = true;
      undoStack = null;
      clearTimeout(t);
    };
  }

  // Import/Export
  function openImportPanel() { importPanel.hidden = false; importText.value = ""; importFile.value = ""; }
  function closeImportPanel() { importPanel.hidden = true; }
  function applyImportData(obj) {
    // validate shape: { categories:[], links:[] } or legacy array
    if (!obj) { alert("Invalid JSON"); return; }
    if (Array.isArray(obj)) {
      // assume array of links with category field - create single category
      const catId = uid("cat-");
      state.categories.push({ id: catId, name: "Imported", collapsed:false });
      obj.forEach((l,i) => {
        const id = uid("lnk-");
        state.links.push({
          id,
          title: l.title||l.name||l.url||"Untitled",
          url: l.url||"",
          tags: l.tags||[],
          notes: l.notes||"",
          categoryId: catId,
          createdAt: l.createdAt||nowIso(),
          updatedAt: l.updatedAt||nowIso(),
          order: i
        });
      });
    } else {
      // merge categories and links, assign ids if missing
      (obj.categories || []).forEach(c => {
        if (!state.categories.find(x=>x.name === c.name)) {
          state.categories.push({ id: c.id || uid("cat-"), name: c.name || "Category", collapsed: !!c.collapsed });
        }
      });
      (obj.links || []).forEach((l,i) => {
        const cat = state.categories.find(c => c.id === (l.categoryId) ) || state.categories[0];
        const id = l.id || uid("lnk-");
        state.links.push({
          id,
          title: l.title || l.url || "Untitled",
          url: l.url || "",
          tags: l.tags || [],
          notes: l.notes || "",
          categoryId: cat && cat.id,
          createdAt: l.createdAt || nowIso(),
          updatedAt: l.updatedAt || nowIso(),
          order: l.order || i
        });
      });
    }
    saveData(); renderAll(); closeImportPanel(); showToast("Import applied");
  }
  function handleImportFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try { const obj = JSON.parse(r.result); applyImportData(obj); }
      catch (err) { alert("Invalid JSON file"); }
    };
    r.readAsText(f);
  }
  function exportData() {
    const payload = JSON.stringify(state, null, 2);
    const a = document.createElement("a");
    const blob = new Blob([payload], {type: "application/json"});
    a.href = URL.createObjectURL(blob);
    a.download = `links-hub-export-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- Modal helpers ----------
  function showModal() { modal.removeAttribute("aria-hidden"); modal.style.display = "flex"; }
  function hideModal() { modal.setAttribute("aria-hidden","true"); modal.style.display = "none"; }

  // ---------- Edit/Add category via prompt invoked by button */
  function addCategoryFlow() {
    const name = prompt("New category name:");
    if (!name) return;
    state.categories.push({ id: uid("cat-"), name: name.trim(), collapsed:false });
    saveData(); renderAll();
  }

  // ---------- Keyboard shortcuts ----------
  function setupShortcuts() {
    window.addEventListener("keydown", (e) => {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
      if (e.key === "n") { e.preventDefault(); openNewLinkModal(); }
      if (e.key === "c") { e.preventDefault(); addCategoryFlow(); }
      if (e.key === "/") { e.preventDefault(); searchInput.focus(); }
    });
  }

  // ---------- Initialization ----------
  function init() {
    loadData();
    renderAll();
    // wire events
    newLinkBtn.addEventListener("click", openNewLinkModal);
    addCatBtn.addEventListener("click", addCategoryFlow);
    modalClose.addEventListener("click", hideModal);
    cancelLinkBtn.addEventListener("click", hideModal);
    linkForm.addEventListener("submit", saveLinkFromForm);
    undoBtn.addEventListener("click", () => {}); // set dynamically on showUndoToast

    // ensure both main links and quick panel update on search/tag changes
    // wire search with debounce and extra controls
    ensureSearchControls();
    searchInput.addEventListener("input", () => updateSearch());
    // Esc clears search when focus is on search input
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { updateSearch.cancel && updateSearch.cancel(); updateSearch.immediate ? updateSearch.immediate() : null; searchInput.value = ""; _doSearchUpdate(); searchInput.blur(); }
      if (e.key === "Enter") { // focus first link in quick panel or main list
        const firstAnchor = document.querySelector(".quick-item, .links-grid .card a, .links-grid .card button[data-action='open']");
        if (firstAnchor) firstAnchor.focus ? firstAnchor.focus() : null;
      }
    });

    tagFilter.addEventListener("change", () => { renderLinks(); renderQuickLinksPanel(); populateTagFilter(selectedCategoryId); });
    sortSelect.addEventListener("change", renderLinks);
    importBtn.addEventListener("click", openImportPanel);
    cancelImport.addEventListener("click", closeImportPanel);
    applyImport.addEventListener("click", () => {
      try {
        const parsed = JSON.parse(importText.value);
        applyImportData(parsed);
      } catch (err) {
        alert("Invalid JSON in text area");
      }
    });
    importFile.addEventListener("change", handleImportFile);
    exportBtn.addEventListener("click", exportData);

    // file-drag import support on document
    document.addEventListener("dragover", e => e.preventDefault());
    document.addEventListener("drop", e => {
      e.preventDefault();
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && f.type.includes("json")) {
        const r = new FileReader();
        r.onload = () => { try { applyImportData(JSON.parse(r.result)); } catch (err){ alert("Invalid JSON") } };
        r.readAsText(f);
      }
    });

    setupShortcuts();

    // accessibility: focus management for modal
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.getAttribute("aria-hidden") !== "true") hideModal();
    });
  }

  // expose minimal API to window for debugging
  window.linksHub = { init, state, loadData, saveData };

  // run
  init();
})();