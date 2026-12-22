(() => {
  const DRAFT_KEY = "haveli_gh_menu_draft_v2";
  const TOKEN_KEY = "haveli_gh_pat_v1";

  // Pure-JS SHA-256 (works everywhere, including HTTP/HTTPS/mobile)
  function sha256(ascii) {
    function r(v, a) { return (v >>> a) | (v << (32 - a)); }
    const mp = Math.pow, mw = mp(2, 32);
    let res = "";
    const w = [];
    const abl = ascii.length * 8;
    let h = (sha256.h = sha256.h || []);
    const k = (sha256.k = sha256.k || []);
    let pc = k.length;
    const ic = {};
    for (let c = 2; pc < 64; c++) {
      if (!ic[c]) {
        for (let i = 0; i < 313; i += c) ic[i] = c;
        h[pc] = (mp(c, 0.5) * mw) | 0;
        k[pc++] = (mp(c, 1 / 3) * mw) | 0;
      }
    }
    ascii += "\x80";
    while ((ascii.length % 64) - 56) ascii += "\x00";
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      w[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    w[w.length] = (abl / mw) | 0;
    w[w.length] = abl;
    h = h.slice(0, 8);
    for (let j = 0; j < w.length; ) {
      const ww = w.slice(j, (j += 16));
      const oh = h;
      h = h.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = ww[i - 15], w2 = ww[i - 2];
        const a = h[0], e = h[4];
        const t1 =
          h[7] +
          (r(e, 6) ^ r(e, 11) ^ r(e, 25)) +
          ((e & h[5]) ^ (~e & h[6])) +
          k[i] +
          (ww[i] =
            i < 16
              ? ww[i]
              : (ww[i - 16] +
                  (r(w15, 7) ^ r(w15, 18) ^ (w15 >>> 3)) +
                  ww[i - 7] +
                  (r(w2, 17) ^ r(w2, 19) ^ (w2 >>> 10))) |
                0);
        const t2 = (r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
        h = [(t1 + t2) | 0].concat(h);
        h[4] = (h[4] + t1) | 0;
      }
      for (let i = 0; i < 8; i++) h[i] = (h[i] + oh[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (h[i] >> (j * 8)) & 255;
        res += (b < 16 ? "0" : "") + b.toString(16);
      }
    }
    return res;
  }

  function hashPassword(password, salt) {
    return sha256(unescape(encodeURIComponent(`${salt}:${password}`)));
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    bytes.forEach((b) => { binary += String.fromCharCode(b); });
    return btoa(binary);
  }

  const STATE = {
    data: null,
    activeTab: "all",
    search: "",
    isAdmin: sessionStorage.getItem("haveli_gh_admin") === "1",
    ghToken: localStorage.getItem(TOKEN_KEY) || "",
    hasUnsyncedDraft: false,
    categoryOrderDirty: false,
    syncing: false
  };

  const el = (id) => document.getElementById(id);

  function formatINR(num) {
    const cur = STATE.data?.restaurant?.currency || "₹";
    return `${cur}${Number(num || 0).toLocaleString("en-IN")}`;
  }

  function escapeHTML(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function slugify(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || `id-${Date.now()}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const t = el("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
  }

  // --- Modals ---
  function openModal(id) {
    const m = el(id);
    if (!m) return;
    m.classList.add("open");
    m.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeModal(id) {
    const m = el(id);
    if (!m) return;
    m.classList.remove("open");
    m.setAttribute("aria-hidden", "true");
    if (!document.querySelector(".modal-backdrop.open")) {
      document.body.style.overflow = "";
    }
  }

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop.open").forEach((m) => closeModal(m.id));
    }
  });

  // --- Load Live menu.json (cache-busted so customers always see latest live menu) ---
  async function loadLiveMenu(ignoreDraft = false) {
    const res = await fetch(`./menu.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to fetch menu.json");
    const liveData = await res.json();

    if (!ignoreDraft && STATE.isAdmin) {
      try {
        const draftRaw = localStorage.getItem(DRAFT_KEY);
        if (draftRaw) {
          const draft = JSON.parse(draftRaw);
          if (draft && draft.items && draft.categories) {
            STATE.data = draft;
            STATE.hasUnsyncedDraft = true;
            return;
          }
        }
      } catch {}
    }

    STATE.data = liveData;
    STATE.hasUnsyncedDraft = false;
  }

  // --- GitHub Contents API Auto-Publish ---
  async function publishToGitHub(commitMessage = "Update Haveli Restaurant menu") {
    if (!STATE.ghToken) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(STATE.data));
      STATE.hasUnsyncedDraft = true;
      updateSyncUI();
      showToast("Saved locally. Add your GitHub token in Live Auto-Sync to publish to all customers.");
      return false;
    }

    const gh = STATE.data.github || {
      owner: "abinsuresh618-ai",
      repo: "haveli-digital-menu",
      branch: "main",
      path: "menu.json"
    };

    STATE.syncing = true;
    updateSyncUI();

    try {
      const apiUrl = `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/${gh.path}`;
      const headers = {
        Authorization: `Bearer ${STATE.ghToken}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json"
      };

      // Fetch current file SHA
      let sha = undefined;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(gh.branch)}&t=${Date.now()}`, {
        headers: { Authorization: headers.Authorization, Accept: headers.Accept }
      });
      if (getRes.ok) {
        const meta = await getRes.json();
        sha = meta.sha;
      } else if (getRes.status === 401 || getRes.status === 403) {
        throw new Error("GitHub token invalid or missing Contents read/write permission.");
      }

      const contentStr = JSON.stringify(STATE.data, null, 2) + "\n";
      const putRes = await fetch(apiUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify({
          message: commitMessage,
          content: utf8ToBase64(contentStr),
          branch: gh.branch,
          ...(sha ? { sha } : {})
        })
      });

      if (!putRes.ok) {
        const errBody = await putRes.json().catch(() => ({}));
        throw new Error(errBody.message || `GitHub publish failed (${putRes.status})`);
      }

      localStorage.removeItem(DRAFT_KEY);
      STATE.hasUnsyncedDraft = false;
      STATE.categoryOrderDirty = false;
      updateCatOrderBar();
      showToast("Published live to GitHub! Updates appear for customers in ~30–60s.");
      return true;
    } catch (err) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(STATE.data));
      STATE.hasUnsyncedDraft = true;
      showToast(err.message || "Could not publish to GitHub");
      return false;
    } finally {
      STATE.syncing = false;
      updateSyncUI();
    }
  }

  async function saveAndMaybeSync(commitMessage) {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(STATE.data));
    STATE.hasUnsyncedDraft = true;
    updateSyncUI();
    if (STATE.ghToken) {
      await publishToGitHub(commitMessage);
    } else {
      showToast("Saved locally. Connect GitHub token in Live Auto-Sync to publish live.");
    }
  }

  function updateSyncUI() {
    const pill = el("syncStatusPill");
    const banner = el("ghSyncBanner");
    const text = el("ghSyncBannerText");
    const btn = el("ghSyncBannerBtn");
    if (!pill || !banner) return;

    if (STATE.syncing) {
      pill.textContent = "Publishing...";
      banner.classList.remove("unconfigured");
      text.innerHTML = `<strong>Publishing menu update to GitHub...</strong>Please wait a second.`;
      btn.style.display = "none";
      return;
    }

    if (STATE.ghToken) {
      pill.textContent = STATE.hasUnsyncedDraft ? "Draft Pending" : "Live Auto-Sync ON";
      banner.classList.remove("unconfigured");
      if (STATE.hasUnsyncedDraft) {
        text.innerHTML = `<strong>Unsynced local edits waiting</strong>Click <b>Publish Now</b> to push your changes live to GitHub Pages.`;
        btn.textContent = "Publish Now";
        btn.style.display = "inline-flex";
      } else {
        text.innerHTML = `<strong>Live Auto-Sync Active</strong>Every edit you save automatically updates the live menu for all customers (~30–60s).`;
        btn.style.display = "none";
      }
    } else {
      pill.textContent = "Local Draft Only";
      banner.classList.add("unconfigured");
      text.innerHTML = `<strong>Live GitHub Auto-Sync not connected on this device</strong>Paste your GitHub token once under <b>Live Auto-Sync &amp; Password</b> so edits auto-update the live site.`;
      btn.textContent = "Setup Auto-Sync";
      btn.style.display = "inline-flex";
    }
  }

  function updateAdminTriggerUI() {
    const btn = el("openAdminBtn");
    const lbl = el("adminTriggerLabel");
    btn.classList.toggle("authenticated", STATE.isAdmin);
    lbl.textContent = STATE.isAdmin ? "Admin" : "Owner";
  }

  // --- Render Brand, Tabs & Scannable Arabian Menu Sheets ---
  function renderBrand() {
    const r = STATE.data.restaurant;
    el("heroName").textContent = (r.name || "HAVELI RESTAURANT").toUpperCase();
    el("navBrandSub").textContent = (r.subtitle || "ARABIAN CUISINE").toUpperCase();
    el("heroTagline").textContent = r.tagline || "";
    el("heroAddress").textContent = r.address || "";
    el("footerBrandName").textContent = (r.name || "HAVELI RESTAURANT").toUpperCase();
    el("footerStory").textContent = r.story || "";

    const mapsUrl = r.mapsUrl || "https://maps.app.goo.gl/eCWRurxh1HLYGcT99";
    el("navMapsLink").href = mapsUrl;
    el("heroAddressLink").href = mapsUrl;
    el("footerMapsBtn").href = mapsUrl;
  }

  function renderTabs() {
    const tabsBar = el("tabsBar");
    const allBtn = `<button type="button" class="tab-btn ${STATE.activeTab === "all" ? "active" : ""}" data-tab="all">All</button>`;
    const catBtns = STATE.data.categories
      .map(
        (c) =>
          `<button type="button" class="tab-btn ${STATE.activeTab === c.id ? "active" : ""}" data-tab="${escapeHTML(
            c.id
          )}">${escapeHTML(c.tab || c.title)}</button>`
      )
      .join("");

    tabsBar.innerHTML = allBtn + catBtns;
    tabsBar.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        STATE.activeTab = btn.dataset.tab;
        renderTabs();
        renderMenu();
        window.scrollTo({ top: el("stickyControls").offsetTop - 4, behavior: "smooth" });
      });
    });
  }

  function detectGroupColumns(list) {
    const portionItems = list.filter((it) => it.pricingType === "portions" && Array.isArray(it.prices));
    if (!portionItems.length) return null;
    const allLabels = new Set();
    portionItems.forEach((it) => it.prices.forEach((p) => allLabels.add(p.label.toLowerCase())));
    if (allLabels.has("quarter") || (allLabels.has("half") && allLabels.has("full") && allLabels.size >= 3)) {
      return [
        { key: "quarter", short: "Qtr" },
        { key: "half", short: "Half" },
        { key: "full", short: "Full" }
      ];
    }
    if (allLabels.has("half") && allLabels.has("full")) {
      return [
        { key: "half", short: "Half" },
        { key: "full", short: "Full" }
      ];
    }
    return null;
  }

  function renderGroupItemRow(item, cols) {
    const dietClass = item.diet === "veg" ? "veg" : item.diet === "egg" ? "egg" : "non-veg";
    const soldOut = item.available === false;
    const sigHtml = item.signature ? `<span class="sig-star">★ Special</span>` : "";
    const soldHtml = soldOut ? `<span class="soldout-pill">Unavailable</span>` : "";

    if (item.pricingType === "variants") {
      return `
        <div class="day-special-block ${soldOut ? "sold-out" : ""}">
          ${item.day ? `<span class="day-pill">${escapeHTML(item.day)}</span>` : ""}
          <div class="row-title-line">
            <span class="diet-dot ${dietClass}"></span>
            <span class="row-name">${escapeHTML(item.name)}</span>
            ${soldHtml}
          </div>
          ${item.note ? `<div class="row-note">${escapeHTML(item.note)}</div>` : ""}
          <div class="variant-mini-table">
            <div class="variant-mini-row head">
              <span>Option</span>
              <div class="table-col-heads"><span>Qtr</span><span>Half</span><span>Full</span></div>
            </div>
            ${(item.variants || [])
              .map((v) => {
                const map = Object.fromEntries((v.prices || []).map((p) => [p.label.toLowerCase(), p.price]));
                return `
                  <div class="variant-mini-row">
                    <span class="variant-mini-label">${escapeHTML(v.label)}</span>
                    <div class="row-prices">
                      <span class="p-cell">${map.quarter !== undefined ? formatINR(map.quarter) : "–"}</span>
                      <span class="p-cell">${map.half !== undefined ? formatINR(map.half) : "–"}</span>
                      <span class="p-cell">${map.full !== undefined ? formatINR(map.full) : "–"}</span>
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
        </div>`;
    }

    if (cols) {
      if (item.pricingType === "market") {
        return `
          <div class="menu-row ${item.signature ? "signature" : ""} ${soldOut ? "sold-out" : ""}">
            <div class="row-main">
              <div class="row-title-line">
                <span class="diet-dot ${dietClass}"></span>
                <span class="row-name">${escapeHTML(item.name)}</span>
                ${sigHtml}${soldHtml}
              </div>
              ${item.note ? `<div class="row-note">${escapeHTML(item.note)}</div>` : ""}
            </div>
            <span class="market-price-tag">${escapeHTML(item.priceLabel || "Market Price")}</span>
          </div>`;
      }

      const map = {};
      if (item.pricingType === "portions") {
        (item.prices || []).forEach((p) => { map[p.label.toLowerCase()] = p.price; });
      } else if (item.pricingType === "single") {
        map["full"] = item.price;
      }

      return `
        <div class="menu-row ${item.signature ? "signature" : ""} ${soldOut ? "sold-out" : ""}">
          <div class="row-main">
            <div class="row-title-line">
              <span class="diet-dot ${dietClass}"></span>
              <span class="row-name">${escapeHTML(item.name)}</span>
              ${sigHtml}${soldHtml}
            </div>
            ${item.note ? `<div class="row-note">${escapeHTML(item.note)}</div>` : ""}
          </div>
          <div class="row-prices ${cols.length === 2 ? "two" : ""}">
            ${cols
              .map((c) =>
                map[c.key] !== undefined
                  ? `<span class="p-cell">${formatINR(map[c.key])}</span>`
                  : `<span class="p-cell empty">–</span>`
              )
              .join("")}
          </div>
        </div>`;
    }

    const rightPrice =
      item.pricingType === "market"
        ? `<span class="market-price-tag">${escapeHTML(item.priceLabel || "Market Price")}</span>`
        : item.pricingType === "portions"
        ? `<span class="single-price">${(item.prices || [])
            .map((p) => `${escapeHTML(p.label)} ${formatINR(p.price)}`)
            .join(" · ")}</span>`
        : `<span class="single-price">${formatINR(item.price)}</span>`;

    return `
      <div class="menu-row ${item.signature ? "signature" : ""} ${soldOut ? "sold-out" : ""}">
        <div class="row-main">
          <div class="row-title-line">
            <span class="diet-dot ${dietClass}"></span>
            <span class="row-name">${escapeHTML(item.name)}</span>
            ${sigHtml}${soldHtml}
          </div>
          ${item.note ? `<div class="row-note">${escapeHTML(item.note)}</div>` : ""}
        </div>
        ${rightPrice}
      </div>`;
  }

  function renderMenu() {
    const container = el("menuContainer");
    const emptyState = el("emptyState");
    const q = STATE.search.trim().toLowerCase();
    el("clearSearch").style.display = q ? "flex" : "none";

    let html = "";
    let totalMatches = 0;

    STATE.data.categories.forEach((cat) => {
      if (STATE.activeTab !== "all" && STATE.activeTab !== cat.id) return;

      const catItems = STATE.data.items.filter((it) => {
        if (it.categoryId !== cat.id) return false;
        if (!q) return true;
        const hay = [it.name, it.note || "", it.day || "", it.group || "", cat.title, cat.tab].join(" ").toLowerCase();
        return hay.includes(q);
      });

      if (!catItems.length) return;
      totalMatches += catItems.length;

      const groupsMap = new Map();
      catItems.forEach((it) => {
        const g = it.group || "Specials";
        if (!groupsMap.has(g)) groupsMap.set(g, []);
        groupsMap.get(g).push(it);
      });

      let sheetBody = "";
      groupsMap.forEach((list, grpName) => {
        const cols = detectGroupColumns(list);
        const colHeadsHtml = cols
          ? `<div class="table-col-heads ${cols.length === 2 ? "two" : ""}">${cols.map((c) => `<span>${c.short}</span>`).join("")}</div>`
          : "";
        sheetBody += `
          <div class="group-header-bar">
            <span class="group-title">${escapeHTML(grpName)}</span>
            ${colHeadsHtml}
          </div>
          ${list.map((it) => renderGroupItemRow(it, cols)).join("")}`;
      });

      html += `
        <section class="menu-section" id="sec-${escapeHTML(cat.id)}">
          <div class="section-ribbon">
            <h2 class="section-title">${escapeHTML(cat.title)}</h2>
            <span class="section-badge">${escapeHTML(cat.badge || "Haveli")}</span>
          </div>
          <div class="menu-sheet">${sheetBody}</div>
        </section>`;
    });

    container.innerHTML = html;
    emptyState.style.display = totalMatches === 0 ? "block" : "none";
  }

  // --- Client-Side QR Standee ---
  async function generateQrCode(customUrl) {
    const targetUrl = (customUrl || window.location.href).trim();
    el("qrUrlInput").value = targetUrl;
    try {
      const dataUrl = await window.HaveliQR.toDataURL(targetUrl, {
        width: 520,
        margin: 2,
        color: { dark: "#063b27", light: "#fffdf8" },
        errorCorrectionLevel: "M"
      });
      el("qrCodeImage").src = dataUrl;
      el("downloadQrBtn").href = dataUrl;
    } catch {
      showToast("Could not generate QR code");
    }
  }

  // --- Admin Panel ---
  function switchAdminTab(tabName) {
    document.querySelectorAll(".admin-tab").forEach((t) => t.classList.toggle("active", t.dataset.adminTab === tabName));
    document.querySelectorAll(".admin-pane").forEach((p) => p.classList.toggle("active", p.id === `adminPane-${tabName}`));
  }

  function populateAdminPanel() {
    updateSyncUI();
    const cats = STATE.data.categories || [];
    const curFilter = el("adminCategoryFilter").value || "all";
    el("adminCategoryFilter").innerHTML =
      `<option value="all">All Categories (${STATE.data.items.length})</option>` +
      cats.map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.title)}</option>`).join("");
    el("adminCategoryFilter").value = curFilter;

    el("editItemCategory").innerHTML = cats
      .map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.title)}</option>`)
      .join("");

    renderAdminItemsList();
    renderAdminCategoriesList();

    const r = STATE.data.restaurant;
    el("hotelNameInput").value = r.name || "";
    el("hotelSubInput").value = r.subtitle || "";
    el("hotelTaglineInput").value = r.tagline || "";
    el("hotelAddressInput").value = r.address || "";
    el("hotelMapsInput").value = r.mapsUrl || "";
    el("hotelStoryInput").value = r.story || "";
    el("ghTokenInput").value = STATE.ghToken ? "••••••••••••••••••••" : "";
  }

  function summarizePrice(it) {
    if (it.pricingType === "single") return formatINR(it.price);
    if (it.pricingType === "market") return it.priceLabel || "Market Price";
    if (it.pricingType === "portions") return (it.prices || []).map((p) => `${p.label}: ${formatINR(p.price)}`).join(" | ");
    if (it.pricingType === "variants") {
      return (it.variants || []).map((v) => `${v.label} (${v.prices.map((p) => formatINR(p.price)).join("/")})`).join(" • ");
    }
    return "";
  }

  function renderAdminItemsList() {
    const q = (el("adminItemSearch").value || "").trim().toLowerCase();
    const catFilter = el("adminCategoryFilter").value || "all";
    const catMap = Object.fromEntries(STATE.data.categories.map((c) => [c.id, c.title]));

    const filtered = STATE.data.items.filter((it) => {
      if (catFilter !== "all" && it.categoryId !== catFilter) return false;
      if (!q) return true;
      return `${it.name} ${it.group || ""} ${catMap[it.categoryId] || ""}`.toLowerCase().includes(q);
    });

    const list = el("adminItemsList");
    if (!filtered.length) {
      list.innerHTML = `<p style="text-align:center;color:var(--muted);padding:24px;">No items match your filter.</p>`;
      return;
    }

    list.innerHTML = filtered
      .map(
        (it) => `
        <div class="admin-item-row">
          <div class="admin-item-info">
            <div class="admin-item-name">${escapeHTML(it.name)} ${it.signature ? `<span class="sig-tag">★</span>` : ""}</div>
            <div class="admin-item-meta">${escapeHTML(catMap[it.categoryId] || it.categoryId)} › ${escapeHTML(it.group || "Specials")} • ${escapeHTML(summarizePrice(it))}</div>
          </div>
          <div class="admin-item-actions">
            <button type="button" class="avail-toggle ${it.available === false ? "off" : ""}" data-toggle-avail="${escapeHTML(it.id)}">
              ${it.available === false ? "Sold Out" : "Available"}
            </button>
            <button type="button" class="btn-secondary-sm" data-edit-item="${escapeHTML(it.id)}">Edit</button>
            <button type="button" class="btn-ghost-sm" style="color:#b91c1c;" data-del-item="${escapeHTML(it.id)}">Delete</button>
          </div>
        </div>`
      )
      .join("");

    list.querySelectorAll("[data-toggle-avail]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = STATE.data.items.find((x) => x.id === btn.dataset.toggleAvail);
        if (!item) return;
        item.available = item.available === false;
        renderMenu();
        renderAdminItemsList();
        await saveAndMaybeSync(`Mark ${item.name} as ${item.available ? "Available" : "Sold Out"}`);
      });
    });

    list.querySelectorAll("[data-edit-item]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = STATE.data.items.find((x) => x.id === btn.dataset.editItem);
        if (item) openItemEditor(item);
      });
    });

    list.querySelectorAll("[data-del-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = STATE.data.items.find((x) => x.id === btn.dataset.delItem);
        if (!item) return;
        if (!confirm(`Delete "${item.name}" from the menu?`)) return;
        STATE.data.items = STATE.data.items.filter((x) => x.id !== item.id);
        renderTabs();
        renderMenu();
        populateAdminPanel();
        await saveAndMaybeSync(`Remove ${item.name} from menu`);
      });
    });
  }

  function updateCatOrderBar() {
    const bar = el("catOrderSaveBar");
    if (bar) bar.style.display = STATE.categoryOrderDirty ? "flex" : "none";
  }

  function moveCategory(fromIdx, toIdx) {
    const cats = STATE.data.categories;
    if (toIdx < 0 || toIdx >= cats.length || fromIdx === toIdx) return;
    const [moved] = cats.splice(fromIdx, 1);
    cats.splice(toIdx, 0, moved);
    STATE.categoryOrderDirty = true;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(STATE.data));
    STATE.hasUnsyncedDraft = true;
    updateSyncUI();
    updateCatOrderBar();
    renderTabs();
    renderMenu();
    populateAdminPanel();
  }

  function openCategoryEditor(cat) {
    const form = el("categoryEditorForm");
    form.style.display = "flex";
    el("catEditorTitle").textContent = `Edit Category: ${cat.title}`;
    el("editCatId").value = cat.id;
    el("editCatTitle").value = cat.title || "";
    el("editCatTab").value = cat.tab || cat.title || "";
    el("editCatBadge").value = cat.badge || "";
    el("editCatDesc").value = cat.description || "";
    form.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderAdminCategoriesList() {
    updateCatOrderBar();
    const counts = {};
    STATE.data.items.forEach((it) => { counts[it.categoryId] = (counts[it.categoryId] || 0) + 1; });
    const cats = STATE.data.categories;
    const listEl = el("adminCategoriesList");

    listEl.innerHTML = cats
      .map(
        (c, idx) => `
        <div class="admin-cat-card" draggable="true" data-cat-idx="${idx}" data-cat-id="${escapeHTML(c.id)}">
          <div class="cat-card-left">
            <span class="cat-drag-handle" title="Drag to reorder">⋮⋮</span>
            <span class="cat-pos-badge">${idx + 1}</span>
            <div>
              <strong style="display:block;color:var(--emerald-deep);font-size:0.94rem;">${escapeHTML(c.title)}</strong>
              <span style="font-size:0.75rem;color:var(--muted);">Tab: ${escapeHTML(c.tab || c.title)} • ${counts[c.id] || 0} items${c.badge ? ` • ${escapeHTML(c.badge)}` : ""}</span>
            </div>
          </div>
          <div class="cat-card-actions">
            <button type="button" class="cat-move-btn" data-move-up="${idx}" ${idx === 0 ? "disabled" : ""} title="Move Up" aria-label="Move ${escapeHTML(c.title)} up">↑</button>
            <button type="button" class="cat-move-btn" data-move-down="${idx}" ${idx === cats.length - 1 ? "disabled" : ""} title="Move Down" aria-label="Move ${escapeHTML(c.title)} down">↓</button>
            <button type="button" class="btn-secondary-sm" data-edit-cat="${escapeHTML(c.id)}">Rename</button>
            <button type="button" class="btn-ghost-sm" style="color:#b91c1c;" data-del-cat="${escapeHTML(c.id)}">Delete</button>
          </div>
        </div>`
      )
      .join("");

    listEl.querySelectorAll("[data-move-up]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.moveUp);
        moveCategory(idx, idx - 1);
      });
    });

    listEl.querySelectorAll("[data-move-down]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.moveDown);
        moveCategory(idx, idx + 1);
      });
    });

    listEl.querySelectorAll("[data-edit-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = STATE.data.categories.find((c) => c.id === btn.dataset.editCat);
        if (cat) openCategoryEditor(cat);
      });
    });

    listEl.querySelectorAll("[data-del-cat]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const cat = STATE.data.categories.find((c) => c.id === btn.dataset.delCat);
        if (!cat) return;
        const n = counts[cat.id] || 0;
        if (n > 0) {
          showToast(`Cannot delete "${cat.title}" while it still has ${n} dish(es). Move or delete those dishes first.`);
          return;
        }
        if (!confirm(`Delete empty category "${cat.title}"?`)) return;
        STATE.data.categories = STATE.data.categories.filter((c) => c.id !== cat.id);
        renderTabs();
        renderMenu();
        populateAdminPanel();
        await saveAndMaybeSync(`Delete category: ${cat.title}`);
      });
    });

    // Desktop drag-and-drop support
    let dragFromIdx = null;
    listEl.querySelectorAll(".admin-cat-card").forEach((card) => {
      card.addEventListener("dragstart", (e) => {
        dragFromIdx = Number(card.dataset.catIdx);
        card.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
        listEl.querySelectorAll(".admin-cat-card").forEach((c) => c.classList.remove("drag-over"));
      });
      card.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        listEl.querySelectorAll(".admin-cat-card").forEach((c) => c.classList.remove("drag-over"));
        card.classList.add("drag-over");
      });
      card.addEventListener("drop", (e) => {
        e.preventDefault();
        const toIdx = Number(card.dataset.catIdx);
        if (dragFromIdx !== null && dragFromIdx !== toIdx) {
          moveCategory(dragFromIdx, toIdx);
        }
        dragFromIdx = null;
      });
    });
  }

  function togglePricingBoxes(type) {
    el("pricingSingleBox").style.display = type === "single" ? "block" : "none";
    el("pricingMarketBox").style.display = type === "market" ? "block" : "none";
    el("pricingPortionsBox").style.display = type === "portions" ? "block" : "none";
    el("pricingVariantsBox").style.display = type === "variants" ? "block" : "none";
  }

  function renderPortionEditorRows(prices) {
    const rows = prices && prices.length ? prices : [
      { label: "Quarter", price: 200 },
      { label: "Half", price: 380 },
      { label: "Full", price: 750 }
    ];
    const box = el("portionRowsContainer");
    box.innerHTML = rows
      .map(
        (p) => `
        <div class="portion-edit-row">
          <input type="text" class="p-lbl" value="${escapeHTML(p.label)}" placeholder="Quarter / Half / Full" />
          <input type="number" class="p-val" value="${Number(p.price) || 0}" min="0" placeholder="Price ₹" />
          <button type="button" class="btn-ghost-sm p-del" aria-label="Remove">✕</button>
        </div>`
      )
      .join("");
    box.querySelectorAll(".p-del").forEach((b) => b.addEventListener("click", () => b.closest(".portion-edit-row").remove()));
  }

  function renderVariantEditorRows(variants) {
    const vars =
      variants && variants.length >= 2
        ? variants
        : [
            { label: "With Mandhi Rice", prices: [{ label: "Quarter", price: 270 }, { label: "Half", price: 540 }, { label: "Full", price: 1050 }] },
            { label: "Alfaham Only", prices: [{ label: "Quarter", price: 220 }, { label: "Half", price: 420 }, { label: "Full", price: 800 }] }
          ];
    el("variantRowsContainer").innerHTML = vars
      .map(
        (v, idx) => `
        <div class="variant-edit-box">
          <label class="form-field"><span>Option ${idx + 1} Name</span><input type="text" class="v-name" value="${escapeHTML(v.label)}" /></label>
          <div class="variant-price-triple">
            ${["Quarter", "Half", "Full"]
              .map((pLbl) => {
                const match = (v.prices || []).find((p) => p.label.toLowerCase() === pLbl.toLowerCase());
                return `<label>${pLbl} (₹)<input type="number" class="v-price" data-plbl="${pLbl}" min="0" value="${match ? match.price : 0}" /></label>`;
              })
              .join("")}
          </div>
        </div>`
      )
      .join("");
  }

  function openItemEditor(item) {
    const form = el("itemEditorForm");
    form.style.display = "flex";
    const isEdit = Boolean(item);
    el("editorFormTitle").textContent = isEdit ? `Edit: ${item.name}` : "Add New Menu Item";
    el("editItemId").value = isEdit ? item.id : "";
    el("editItemName").value = isEdit ? item.name : "";
    el("editItemCategory").value = isEdit ? item.categoryId : STATE.data.categories[0]?.id || "mandhi";
    el("editItemGroup").value = isEdit ? item.group || "" : "";
    el("editItemDiet").value = isEdit ? item.diet || "non-veg" : "non-veg";
    el("editItemDay").value = isEdit ? item.day || "" : "";
    el("editItemNote").value = isEdit ? item.note || "" : "";
    el("editItemSignature").checked = isEdit ? Boolean(item.signature) : false;
    el("editItemAvailable").checked = isEdit ? item.available !== false : true;
    const pType = isEdit ? item.pricingType || "single" : "single";
    el("editItemPricingType").value = pType;
    togglePricingBoxes(pType);
    el("editSinglePrice").value = isEdit && item.price !== undefined ? item.price : "";
    el("editMarketLabel").value = isEdit && item.priceLabel ? item.priceLabel : "Market Price";
    renderPortionEditorRows(isEdit ? item.prices : null);
    renderVariantEditorRows(isEdit ? item.variants : null);
    form.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function bindEvents() {
    el("searchInput").addEventListener("input", (e) => { STATE.search = e.target.value; renderMenu(); });
    el("clearSearch").addEventListener("click", () => { STATE.search = ""; el("searchInput").value = ""; renderMenu(); el("searchInput").focus(); });
    el("resetFiltersBtn").addEventListener("click", () => { STATE.search = ""; STATE.activeTab = "all"; el("searchInput").value = ""; renderTabs(); renderMenu(); });

    el("openQrBtn").addEventListener("click", () => { openModal("qrModal"); generateQrCode(); });
    el("refreshQrBtn").addEventListener("click", () => generateQrCode(el("qrUrlInput").value));
    el("printQrBtn").addEventListener("click", () => window.print());

    el("openAdminBtn").addEventListener("click", () => {
      if (STATE.isAdmin) { populateAdminPanel(); openModal("adminPanelModal"); }
      else { el("loginErrorMsg").textContent = ""; el("adminPasswordInput").value = ""; openModal("adminLoginModal"); setTimeout(() => el("adminPasswordInput").focus(), 100); }
    });

    el("togglePwBtn").addEventListener("click", () => {
      const inp = el("adminPasswordInput");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      el("togglePwBtn").textContent = show ? "Hide" : "Show";
    });

    el("adminLoginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const pw = el("adminPasswordInput").value;
      const computed = hashPassword(pw, STATE.data.auth.salt);
      if (computed !== STATE.data.auth.hash) {
        el("loginErrorMsg").textContent = "Incorrect owner password. Please try again.";
        return;
      }
      STATE.isAdmin = true;
      sessionStorage.setItem("haveli_gh_admin", "1");
      updateAdminTriggerUI();
      closeModal("adminLoginModal");
      populateAdminPanel();
      openModal("adminPanelModal");
      showToast("Welcome back, Haveli Owner!");
    });

    el("adminLogoutBtn").addEventListener("click", () => {
      STATE.isAdmin = false;
      sessionStorage.removeItem("haveli_gh_admin");
      updateAdminTriggerUI();
      closeModal("adminPanelModal");
      showToast("Signed out");
    });

    el("ghSyncBannerBtn").addEventListener("click", async () => {
      if (STATE.ghToken) await publishToGitHub("Publish Haveli menu updates");
      else switchAdminTab("security");
    });

    document.querySelectorAll(".admin-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchAdminTab(tab.dataset.adminTab));
    });

    el("adminItemSearch").addEventListener("input", renderAdminItemsList);
    el("adminCategoryFilter").addEventListener("change", renderAdminItemsList);
    el("addNewItemBtn").addEventListener("click", () => openItemEditor(null));
    el("cancelItemEditBtn").addEventListener("click", () => { el("itemEditorForm").style.display = "none"; });
    el("editItemPricingType").addEventListener("change", (e) => togglePricingBoxes(e.target.value));

    el("addPortionRowBtn").addEventListener("click", () => {
      const row = document.createElement("div");
      row.className = "portion-edit-row";
      row.innerHTML = `<input type="text" class="p-lbl" placeholder="e.g. Family Pack" /><input type="number" class="p-val" min="0" placeholder="Price ₹" /><button type="button" class="btn-ghost-sm p-del" aria-label="Remove">✕</button>`;
      row.querySelector(".p-del").addEventListener("click", () => row.remove());
      el("portionRowsContainer").appendChild(row);
    });

    el("itemEditorForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = el("editItemId").value.trim();
      const pricingType = el("editItemPricingType").value;
      const name = el("editItemName").value.trim();
      if (!name) return;

      const payload = {
        id: id || `item-${slugify(name)}-${Date.now().toString(36)}`,
        name,
        categoryId: el("editItemCategory").value,
        group: el("editItemGroup").value.trim() || "Specials",
        diet: el("editItemDiet").value,
        day: el("editItemDay").value.trim(),
        note: el("editItemNote").value.trim(),
        signature: el("editItemSignature").checked,
        available: el("editItemAvailable").checked,
        pricingType
      };

      if (pricingType === "single") payload.price = Math.max(0, Number(el("editSinglePrice").value) || 0);
      else if (pricingType === "market") payload.priceLabel = el("editMarketLabel").value.trim() || "Market Price";
      else if (pricingType === "portions") {
        payload.prices = Array.from(el("portionRowsContainer").querySelectorAll(".portion-edit-row"))
          .map((row) => ({ label: row.querySelector(".p-lbl").value.trim(), price: Math.max(0, Number(row.querySelector(".p-val").value) || 0) }))
          .filter((p) => p.label);
      } else if (pricingType === "variants") {
        payload.variants = Array.from(el("variantRowsContainer").querySelectorAll(".variant-edit-box")).map((box) => ({
          label: box.querySelector(".v-name").value.trim() || "Option",
          prices: Array.from(box.querySelectorAll(".v-price")).map((inp) => ({ label: inp.dataset.plbl, price: Math.max(0, Number(inp.value) || 0) }))
        }));
      }

      if (id) {
        const idx = STATE.data.items.findIndex((it) => it.id === id);
        if (idx !== -1) STATE.data.items[idx] = payload;
      } else {
        STATE.data.items.push(payload);
      }

      el("itemEditorForm").style.display = "none";
      renderTabs();
      renderMenu();
      populateAdminPanel();
      await saveAndMaybeSync(id ? `Update dish: ${name}` : `Add dish: ${name}`);
    });

    el("saveCatOrderBtn").addEventListener("click", async () => {
      STATE.categoryOrderDirty = false;
      updateCatOrderBar();
      await saveAndMaybeSync("Rearrange Haveli menu categories");
    });

    el("cancelCatEditBtn").addEventListener("click", () => {
      el("categoryEditorForm").style.display = "none";
    });

    el("categoryEditorForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = el("editCatId").value.trim();
      const title = el("editCatTitle").value.trim();
      if (!id || !title) return;
      const cat = STATE.data.categories.find((c) => c.id === id);
      if (!cat) return;
      cat.title = title;
      cat.tab = el("editCatTab").value.trim() || title;
      cat.badge = el("editCatBadge").value.trim();
      cat.description = el("editCatDesc").value.trim();
      el("categoryEditorForm").style.display = "none";
      renderTabs();
      renderMenu();
      populateAdminPanel();
      await saveAndMaybeSync(`Rename category to: ${title}`);
    });

    el("addCategoryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = el("newCatTitle").value.trim();
      if (!title) return;
      const id = slugify(title);
      if (STATE.data.categories.some((c) => c.id === id)) { showToast("Category already exists"); return; }
      STATE.data.categories.push({ id, tab: title, title, badge: el("newCatBadge").value.trim() || "Specialty", description: el("newCatDesc").value.trim() });
      el("addCategoryForm").reset();
      renderTabs();
      renderMenu();
      populateAdminPanel();
      await saveAndMaybeSync(`Add category: ${title}`);
    });

    el("hotelInfoForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      STATE.data.restaurant = {
        ...STATE.data.restaurant,
        name: el("hotelNameInput").value.trim() || STATE.data.restaurant.name,
        subtitle: el("hotelSubInput").value.trim(),
        tagline: el("hotelTaglineInput").value.trim(),
        address: el("hotelAddressInput").value.trim(),
        mapsUrl: el("hotelMapsInput").value.trim(),
        story: el("hotelStoryInput").value.trim()
      };
      renderBrand();
      await saveAndMaybeSync("Update Haveli restaurant details");
    });

    // Save GitHub Token
    el("githubSyncForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = el("ghTokenInput").value.trim();
      if (!val || val.startsWith("••")) {
        showToast("Please paste a new GitHub token first.");
        return;
      }
      STATE.ghToken = val;
      localStorage.setItem(TOKEN_KEY, val);
      el("ghTokenInput").value = "••••••••••••••••••••";
      updateSyncUI();
      if (STATE.hasUnsyncedDraft) {
        await publishToGitHub("Publish pending Haveli menu updates");
      } else {
        showToast("GitHub Live Auto-Sync enabled on this device!");
      }
    });

    el("ghPublishNowBtn").addEventListener("click", () => publishToGitHub("Publish Haveli menu updates"));

    el("ghClearTokenBtn").addEventListener("click", () => {
      STATE.ghToken = "";
      localStorage.removeItem(TOKEN_KEY);
      el("ghTokenInput").value = "";
      updateSyncUI();
      showToast("GitHub token removed from this device");
    });

    // Change Owner Password
    el("changePasswordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const cur = el("currentPwInput").value;
      const next = el("newPwInput").value.trim();
      if (next.length < 4) { showToast("New password must be at least 4 characters."); return; }
      if (hashPassword(cur, STATE.data.auth.salt) !== STATE.data.auth.hash) { showToast("Current password is incorrect."); return; }
      const newSalt = `haveli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      STATE.data.auth = { salt: newSalt, hash: hashPassword(next, newSalt) };
      el("changePasswordForm").reset();
      await saveAndMaybeSync("Update Haveli owner admin password");
    });

    el("exportMenuBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(STATE.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "menu.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    el("reloadLiveBtn").addEventListener("click", async () => {
      if (!confirm("Discard unsynced local changes and reload the live menu from GitHub?")) return;
      localStorage.removeItem(DRAFT_KEY);
      await loadLiveMenu(true);
      renderBrand();
      renderTabs();
      renderMenu();
      populateAdminPanel();
      showToast("Reloaded live menu from GitHub");
    });
  }

  async function init() {
    await loadLiveMenu(false);
    renderBrand();
    renderTabs();
    renderMenu();
    updateAdminTriggerUI();
    bindEvents();
  }

  init().catch((err) => {
    console.error("Failed to initialize Haveli menu:", err);
    showToast("Could not load menu. Please refresh.");
  });
})();
