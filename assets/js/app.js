// Логика сайта «Псалом 150». Данные (материалы и выпуски) — в data.js.

// ---------- Просмотрщик выпусков ----------

function formatPageName(pageNum) {
  return `${String(pageNum).padStart(2, "0")}.webp`;
}

function getPageSrc(folder, pageNum) {
  return `${folder}/${formatPageName(pageNum)}`;
}

function checkImageExists(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

const preloadedPageCache = new Set();

function preloadIssuePage(folder, pageNum, totalPages) {
  if (!folder || pageNum < 1 || pageNum > totalPages) return;
  const src = getPageSrc(folder, pageNum);
  if (preloadedPageCache.has(src)) return;

  preloadedPageCache.add(src);
  const img = new Image();
  img.decoding = "async";
  img.src = src;
}

const VIEWER_MIN_ZOOM = 1;
const VIEWER_MAX_ZOOM = 4;

let viewerState = {
  issue: null,
  currentPage: 1,
  totalPages: 1,
  spreadMode: true,
  zoom: 1,
  loading: false,
  requestId: 0
};

function getViewerEls() {
  const stageEl = document.getElementById("issueViewerStage");
  let wrap = stageEl ? stageEl.querySelector(".issue-viewer-pages") : null;
  const leftImg = document.getElementById("issuePageImage");
  let rightImg = document.getElementById("issuePageImageRight");

  // Совместимость со старой разметкой: создаём обёртку и вторую страницу при необходимости
  if (stageEl && !wrap) {
    wrap = document.createElement("div");
    wrap.className = "issue-viewer-pages";
    stageEl.insertBefore(wrap, stageEl.firstChild);
  }
  if (wrap && leftImg && leftImg.parentElement !== wrap) {
    wrap.insertBefore(leftImg, wrap.firstChild);
  }
  if (wrap && !rightImg) {
    rightImg = document.createElement("img");
    rightImg.id = "issuePageImageRight";
    rightImg.className = "issue-page-image";
    rightImg.alt = "";
    wrap.appendChild(rightImg);
  }
  return { stageEl, wrap, leftImg, rightImg };
}

function isViewerZoomed() {
  return viewerState.zoom > VIEWER_MIN_ZOOM + 0.001;
}

function getVisibleViewerImages() {
  const { leftImg, rightImg } = getViewerEls();
  return [leftImg, rightImg].filter(
    (img) => img && img.style.display !== "none" && img.naturalWidth > 0
  );
}

// Раскладка страниц: zoom = 1 — страница целиком помещается в окно,
// больше 1 — увеличение с прокруткой. Размеры задаются явно (без transform),
// поэтому прокрутка и центрирование всегда работают корректно.
function layoutViewerPages(anchorClientX = null, anchorClientY = null) {
  const { stageEl, wrap } = getViewerEls();
  if (!stageEl || !wrap) return;

  const imgs = getVisibleViewerImages();
  if (imgs.length === 0) return;

  const prevRect = wrap.getBoundingClientRect();
  const stageRect = stageEl.getBoundingClientRect();
  const hasAnchor = typeof anchorClientX === "number" && typeof anchorClientY === "number";
  const ax = hasAnchor ? anchorClientX : stageRect.left + stageEl.clientWidth / 2;
  const ay = hasAnchor ? anchorClientY : stageRect.top + stageEl.clientHeight / 2;
  const relX = prevRect.width > 0 ? (ax - prevRect.left) / prevRect.width : 0.5;
  const relY = prevRect.height > 0 ? (ay - prevRect.top) / prevRect.height : 0.5;

  const styles = getComputedStyle(stageEl);
  const padX = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
  const padY = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
  const gap = parseFloat(getComputedStyle(wrap).columnGap) || 0;

  const availW = Math.max(50, stageEl.clientWidth - padX - gap * (imgs.length - 1));
  const availH = Math.max(50, stageEl.clientHeight - padY);
  const totalAspect = imgs.reduce((sum, img) => sum + img.naturalWidth / img.naturalHeight, 0);
  const fitH = Math.min(availH, availW / totalAspect);
  const h = Math.floor(fitH * viewerState.zoom);

  imgs.forEach((img) => {
    img.style.height = `${h}px`;
    img.style.width = `${Math.floor((h * img.naturalWidth) / img.naturalHeight)}px`;
  });

  stageEl.classList.toggle("is-zoomed", isViewerZoomed());

  // Держим под курсором/пальцем ту же точку страницы
  const nextRect = wrap.getBoundingClientRect();
  stageEl.scrollLeft += nextRect.left + relX * nextRect.width - ax;
  stageEl.scrollTop += nextRect.top + relY * nextRect.height - ay;
}

function setViewerZoom(nextZoom, anchorClientX = null, anchorClientY = null) {
  const clamped = Math.min(VIEWER_MAX_ZOOM, Math.max(VIEWER_MIN_ZOOM, nextZoom));
  if (Math.abs(clamped - viewerState.zoom) < 0.0001) return;
  viewerState.zoom = clamped;
  layoutViewerPages(anchorClientX, anchorClientY);
  updateViewerUi();
}

function resetViewerZoom() {
  viewerState.zoom = VIEWER_MIN_ZOOM;
  layoutViewerPages();
  updateViewerUi();
}

function isSpreadViewport() {
  return window.innerWidth > 768 && Boolean(viewerState.spreadMode);
}

function getSpreadPages(pageNum, totalPages) {
  if (!isSpreadViewport()) {
    return [pageNum];
  }
  if (pageNum <= 1) {
    return [1];
  }
  if (pageNum >= totalPages) {
    return [totalPages];
  }
  const left = pageNum % 2 === 0 ? pageNum : pageNum - 1;
  const right = left + 1 <= totalPages ? left + 1 : null;
  return right ? [left, right] : [left];
}

function preloadForCurrentView(issue, visiblePages) {
  if (!issue) return;
  const total = Number(issue.totalPages) || 1;
  visiblePages.forEach((p) => {
    preloadIssuePage(issue.folder, p - 1, total);
    preloadIssuePage(issue.folder, p + 1, total);
  });
  const maxVisible = Math.max(...visiblePages);
  const minVisible = Math.min(...visiblePages);
  preloadIssuePage(issue.folder, maxVisible + 1, total);
  preloadIssuePage(issue.folder, maxVisible + 2, total);
  preloadIssuePage(issue.folder, minVisible - 1, total);
}

function getPrevTargetPage() {
  const cur = viewerState.currentPage;
  if (cur <= 1) return null;
  if (!isSpreadViewport()) return cur - 1;
  if (cur <= 3) return 1;
  const left = cur % 2 === 0 ? cur : cur - 1;
  return Math.max(1, left - 2);
}

function getNextTargetPage() {
  const cur = viewerState.currentPage;
  const total = viewerState.totalPages;
  if (cur >= total) return null;
  if (!isSpreadViewport()) return cur + 1;
  if (cur === 1) return total >= 2 ? 2 : null;
  const left = cur % 2 === 0 ? cur : cur - 1;
  const right = left + 1 <= total ? left + 1 : left;
  if (right >= total) return null;
  return right + 1;
}

function updateViewerUi() {
  const titleEl = document.getElementById("issueViewerTitle");
  const pageInfoEl = document.getElementById("issueViewerPageInfo");
  const prevBtn = document.getElementById("issuePrevPageBtn");
  const nextBtn = document.getElementById("issueNextPageBtn");
  const spreadBtn = document.getElementById("issueSpreadToggleBtn");
  const zoomInBtn = document.getElementById("issueZoomInBtn");
  const zoomOutBtn = document.getElementById("issueZoomOutBtn");
  const zoomLabel = document.getElementById("issueZoomResetBtn");
  const fsBtn = document.getElementById("issueFullscreenBtn");

  if (!viewerState.issue) return;

  const pages = getSpreadPages(viewerState.currentPage, viewerState.totalPages);
  const labelPages = pages.length === 2 ? `${pages[0]}–${pages[1]}` : `${pages[0]}`;

  if (titleEl) titleEl.textContent = viewerState.issue.issueTitle;
  if (pageInfoEl) {
    pageInfoEl.textContent = `${labelPages} / ${viewerState.totalPages}`;
  }
  if (prevBtn) {
    prevBtn.disabled = viewerState.loading || getPrevTargetPage() === null;
  }
  if (nextBtn) {
    nextBtn.disabled = viewerState.loading || getNextTargetPage() === null;
  }
  if (zoomInBtn) zoomInBtn.disabled = viewerState.zoom >= VIEWER_MAX_ZOOM - 0.001;
  if (zoomOutBtn) zoomOutBtn.disabled = !isViewerZoomed();
  if (zoomLabel) zoomLabel.textContent = `${Math.round(viewerState.zoom * 100)}%`;
  if (spreadBtn) {
    const narrow = window.innerWidth <= 768;
    spreadBtn.hidden = narrow;
    const label = viewerState.spreadMode ? "1 страница" : "Разворот";
    const labelEl = spreadBtn.querySelector(".viewer-btn-label");
    if (labelEl) labelEl.textContent = label;
    else spreadBtn.textContent = label;
    spreadBtn.title = viewerState.spreadMode ? "Показывать по одной странице" : "Показывать разворот";
  }
  if (fsBtn) {
    fsBtn.hidden = !document.fullscreenEnabled;
    const isFs = Boolean(document.fullscreenElement);
    fsBtn.title = isFs ? "Выйти из полноэкранного режима" : "На весь экран";
    fsBtn.setAttribute("aria-label", fsBtn.title);
  }
}

function setViewerImage(img, src, alt) {
  return new Promise((resolve) => {
    if (!img) {
      resolve(false);
      return;
    }
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.alt = alt;
    img.style.display = "block";
    img.src = src;
    if (img.complete && img.naturalWidth > 0) resolve(true);
  });
}

async function showIssuePage(pageNum) {
  const modal = document.getElementById("issueViewerModal");
  const statusEl = document.getElementById("issueViewerStatus");
  const { stageEl, wrap, leftImg, rightImg } = getViewerEls();
  if (!modal || !stageEl || !wrap || !leftImg || !viewerState.issue) return;
  if (pageNum < 1 || pageNum > viewerState.totalPages) return;

  const requestId = ++viewerState.requestId;
  viewerState.loading = true;
  updateViewerUi();
  if (statusEl) statusEl.textContent = "Загрузка страницы...";

  const targetPages = getSpreadPages(pageNum, viewerState.totalPages);
  const checks = await Promise.all(
    targetPages.map(async (p) => {
      const src = getPageSrc(viewerState.issue.folder, p);
      const exists = await checkImageExists(src);
      return { page: p, src, exists };
    })
  );
  if (requestId !== viewerState.requestId) return;

  const available = checks.filter((item) => item.exists);
  if (available.length > 0) {
    viewerState.currentPage = targetPages[0];
    const title = viewerState.issue.issueTitle;

    stageEl.classList.toggle("spread-mode", available.length === 2);

    const loads = [
      setViewerImage(leftImg, available[0].src, `${title} — страница ${available[0].page}`)
    ];
    if (available[1]) {
      loads.push(
        setViewerImage(rightImg, available[1].src, `${title} — страница ${available[1].page}`)
      );
    } else if (rightImg) {
      rightImg.removeAttribute("src");
      rightImg.style.display = "none";
    }
    available.forEach((item) => preloadedPageCache.add(item.src));

    await Promise.all(loads);
    if (requestId !== viewerState.requestId) return;

    layoutViewerPages();
    // Новая страница всегда открывается с верхнего края (по горизонтали — по центру)
    stageEl.scrollTop = 0;
    stageEl.scrollLeft = (stageEl.scrollWidth - stageEl.clientWidth) / 2;

    if (statusEl) statusEl.textContent = "";
    preloadForCurrentView(
      viewerState.issue,
      available.map((x) => x.page)
    );
  } else {
    const missingSrc = checks[0] ? checks[0].src : "";
    if (statusEl) {
      statusEl.textContent = `Файл ${missingSrc} не найден.`;
    }
  }

  viewerState.loading = false;
  updateViewerUi();
}

async function openIssueViewer(issueId) {
  const issue = HOME_ISSUES.find((item) => item.issueId === Number(issueId));
  const modal = document.getElementById("issueViewerModal");
  if (!issue || !modal) return;

  viewerState = {
    issue,
    currentPage: 1,
    totalPages: Number(issue.totalPages) || 1,
    spreadMode: window.innerWidth > 768,
    zoom: VIEWER_MIN_ZOOM,
    loading: false,
    requestId: viewerState.requestId || 0
  };

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";

  await showIssuePage(1);
}

function closeIssueViewer() {
  const modal = document.getElementById("issueViewerModal");
  if (!modal) return;

  viewerState.requestId += 1;
  viewerState.zoom = VIEWER_MIN_ZOOM;

  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }

  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

function toggleViewerFullscreen() {
  const modal = document.getElementById("issueViewerModal");
  if (!modal || !document.fullscreenEnabled) return;

  if (!document.fullscreenElement) {
    modal.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

function goToViewerPage(target) {
  if (target === null || viewerState.loading) return;
  showIssuePage(target);
}

function initIssueViewer() {
  const modal = document.getElementById("issueViewerModal");
  // Защита от повторной инициализации (иначе обработчики срабатывают дважды)
  if (!modal || modal.dataset.viewerReady === "1") return;
  modal.dataset.viewerReady = "1";

  const { stageEl } = getViewerEls();
  const prevBtn = document.getElementById("issuePrevPageBtn");
  const nextBtn = document.getElementById("issueNextPageBtn");
  const spreadBtn = document.getElementById("issueSpreadToggleBtn");
  const closeBtn = document.getElementById("issueCloseViewerBtn");
  const fsBtn = document.getElementById("issueFullscreenBtn");
  const zoomInBtn = document.getElementById("issueZoomInBtn");
  const zoomOutBtn = document.getElementById("issueZoomOutBtn");
  const zoomResetBtn = document.getElementById("issueZoomResetBtn");

  const ZOOM_STEP = 1.25;

  if (prevBtn) prevBtn.addEventListener("click", () => goToViewerPage(getPrevTargetPage()));
  if (nextBtn) nextBtn.addEventListener("click", () => goToViewerPage(getNextTargetPage()));
  if (zoomInBtn) zoomInBtn.addEventListener("click", () => setViewerZoom(viewerState.zoom * ZOOM_STEP));
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => setViewerZoom(viewerState.zoom / ZOOM_STEP));
  if (zoomResetBtn) zoomResetBtn.addEventListener("click", resetViewerZoom);
  if (closeBtn) closeBtn.addEventListener("click", closeIssueViewer);
  if (fsBtn) fsBtn.addEventListener("click", toggleViewerFullscreen);

  if (spreadBtn) {
    spreadBtn.addEventListener("click", () => {
      if (window.innerWidth <= 768) return;
      viewerState.spreadMode = !viewerState.spreadMode;
      if (viewerState.issue && modal.classList.contains("open")) {
        showIssuePage(viewerState.currentPage);
      } else {
        updateViewerUi();
      }
    });
  }

  document.addEventListener("fullscreenchange", () => {
    updateViewerUi();
    // Размер окна меняется — пересчитываем, когда браузер закончит переход
    requestAnimationFrame(() => layoutViewerPages());
  });

  if (stageEl) {
    // Ctrl/⌘ + колесо или щипок на тачпаде — зум; обычное колесо — прокрутка.
    // Пока страница не увеличена (прокручивать нечего), колесо тоже увеличивает.
    stageEl.addEventListener(
      "wheel",
      (event) => {
        if (!modal.classList.contains("open")) return;
        const wantsZoom = event.ctrlKey || event.metaKey || !isViewerZoomed();
        if (!wantsZoom) return;
        if (!isViewerZoomed() && event.deltaY > 0 && !event.ctrlKey && !event.metaKey) return;

        event.preventDefault();
        const delta = Math.max(-100, Math.min(100, event.deltaY));
        const factor = Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002));
        setViewerZoom(viewerState.zoom * factor, event.clientX, event.clientY);
      },
      { passive: false }
    );

    stageEl.addEventListener("dblclick", (event) => {
      if (isViewerZoomed()) {
        resetViewerZoom();
      } else {
        setViewerZoom(2, event.clientX, event.clientY);
      }
    });

    // Перетаскивание увеличенной страницы мышью
    let isPanning = false;
    let panStartX = 0;
    let panStartY = 0;
    let panScrollLeft = 0;
    let panScrollTop = 0;

    stageEl.addEventListener("mousedown", (event) => {
      if (event.button !== 0 || !isViewerZoomed()) return;
      event.preventDefault();
      isPanning = true;
      stageEl.classList.add("is-dragging");
      panStartX = event.clientX;
      panStartY = event.clientY;
      panScrollLeft = stageEl.scrollLeft;
      panScrollTop = stageEl.scrollTop;
    });

    window.addEventListener("mousemove", (event) => {
      if (!isPanning) return;
      stageEl.scrollLeft = panScrollLeft - (event.clientX - panStartX);
      stageEl.scrollTop = panScrollTop - (event.clientY - panStartY);
    });

    window.addEventListener("mouseup", () => {
      if (!isPanning) return;
      isPanning = false;
      stageEl.classList.remove("is-dragging");
    });

    // Сенсорные жесты: щипок двумя пальцами — зум, свайп — листание (без увеличения)
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let touchStartX = 0;
    let touchStartY = 0;
    let isSwiping = false;
    let lastTapTime = 0;

    const touchDist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const touchMid = (t) => ({
      x: (t[0].clientX + t[1].clientX) / 2,
      y: (t[0].clientY + t[1].clientY) / 2
    });

    stageEl.addEventListener(
      "touchstart",
      (event) => {
        if (!modal.classList.contains("open")) return;
        if (event.touches.length === 2) {
          isSwiping = false;
          pinchStartDist = touchDist(event.touches);
          pinchStartZoom = viewerState.zoom;
          return;
        }
        if (event.touches.length === 1) {
          touchStartX = event.touches[0].clientX;
          touchStartY = event.touches[0].clientY;
          isSwiping = !isViewerZoomed();
        }
      },
      { passive: true }
    );

    stageEl.addEventListener(
      "touchmove",
      (event) => {
        if (event.touches.length === 2 && pinchStartDist > 0) {
          event.preventDefault();
          const mid = touchMid(event.touches);
          setViewerZoom(pinchStartZoom * (touchDist(event.touches) / pinchStartDist), mid.x, mid.y);
        }
      },
      { passive: false }
    );

    stageEl.addEventListener(
      "touchend",
      (event) => {
        if (event.touches.length < 2) pinchStartDist = 0;
        if (!isSwiping || event.touches.length > 0) return;
        isSwiping = false;
        if (!modal.classList.contains("open") || isViewerZoomed()) return;
        if (!event.changedTouches || event.changedTouches.length === 0) return;

        const t = event.changedTouches[0];
        const dx = t.clientX - touchStartX;
        const dy = t.clientY - touchStartY;

        // Двойной тап — увеличить
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
          const now = Date.now();
          if (now - lastTapTime < 300) {
            lastTapTime = 0;
            setViewerZoom(2, t.clientX, t.clientY);
          } else {
            lastTapTime = now;
          }
          return;
        }

        if (Math.abs(dx) < 55 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
        goToViewerPage(dx < 0 ? getNextTargetPage() : getPrevTargetPage());
      },
      { passive: true }
    );
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (!viewerState.issue || !modal.classList.contains("open")) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const visible = getSpreadPages(viewerState.currentPage, viewerState.totalPages);
      const shown = getVisibleViewerImages().length;
      if (visible.length !== shown) {
        showIssuePage(viewerState.currentPage);
      } else {
        layoutViewerPages();
        updateViewerUi();
      }
    }, 120);
  });

  document.querySelectorAll("[data-open-issue]").forEach((el) => {
    el.addEventListener("click", (event) => {
      event.preventDefault();
      const id = el.getAttribute("data-open-issue");
      if (id) openIssueViewer(id);
    });
  });

  document.addEventListener("keydown", (event) => {
    if (!modal.classList.contains("open")) return;
    if (event.key === "Escape") {
      if (document.fullscreenElement) return; // браузер сам выйдет из полноэкранного режима
      if (isViewerZoomed()) {
        resetViewerZoom();
      } else {
        closeIssueViewer();
      }
    } else if (event.key === "ArrowLeft" && !isViewerZoomed()) {
      goToViewerPage(getPrevTargetPage());
    } else if (event.key === "ArrowRight" && !isViewerZoomed()) {
      goToViewerPage(getNextTargetPage());
    } else if (event.key === "PageUp") {
      goToViewerPage(getPrevTargetPage());
    } else if (event.key === "PageDown") {
      goToViewerPage(getNextTargetPage());
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setViewerZoom(viewerState.zoom * ZOOM_STEP);
    } else if (event.key === "-") {
      event.preventDefault();
      setViewerZoom(viewerState.zoom / ZOOM_STEP);
    } else if (event.key === "0") {
      resetViewerZoom();
    }
  });
}

// ---------- Боковое меню ----------

function initDrawer() {
  const openBtn = document.getElementById("openDrawerBtn");
  const closeBtn = document.getElementById("closeDrawerBtn");
  const backdrop = document.getElementById("drawerBackdrop");
  const drawer = document.getElementById("sideDrawer");
  if (!drawer) return;

  function setOpen(isOpen) {
    drawer.classList.toggle("open", isOpen);
    drawer.setAttribute("aria-hidden", String(!isOpen));
    if (backdrop) {
      backdrop.classList.toggle("open", isOpen);
      backdrop.setAttribute("aria-hidden", String(!isOpen));
    }
  }

  if (openBtn) openBtn.addEventListener("click", () => setOpen(true));
  if (closeBtn) closeBtn.addEventListener("click", () => setOpen(false));
  if (backdrop) backdrop.addEventListener("click", () => setOpen(false));

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && drawer.classList.contains("open")) {
      setOpen(false);
    }
  });
}

// ---------- Окно чтения текста материала ----------

function ensureReaderModal() {
  let modal = document.getElementById("articleReaderModal");
  if (modal) return modal;

  modal = document.createElement("div");
  modal.id = "articleReaderModal";
  modal.className = "reader-modal";
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = `
    <div class="reader-backdrop" data-close-reader="true"></div>
    <div class="reader-dialog" role="dialog" aria-modal="true" aria-labelledby="readerModalTitle">
      <div class="reader-header">
        <div>
          <div class="reader-meta" id="readerModalMeta"></div>
          <h2 id="readerModalTitle"></h2>
        </div>
        <button type="button" class="btn" id="readerModalCloseTop" aria-label="Закрыть окно">✕</button>
      </div>
      <div class="reader-body" id="readerModalBody"></div>
      <div class="reader-footer">
        <button type="button" class="btn" id="readerModalCloseBottom">Закрыть</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.addEventListener("click", (event) => {
    if (event.target.dataset.closeReader === "true") {
      closeEntryReader();
    }
  });

  modal.querySelector("#readerModalCloseTop").addEventListener("click", closeEntryReader);
  modal.querySelector("#readerModalCloseBottom").addEventListener("click", closeEntryReader);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal.classList.contains("open")) {
      closeEntryReader();
    }
  });

  return modal;
}

function openEntryReader(entry) {
  if (!entry) return;
  const modal = ensureReaderModal();
  const titleEl = modal.querySelector("#readerModalTitle");
  const metaEl = modal.querySelector("#readerModalMeta");
  const bodyEl = modal.querySelector("#readerModalBody");

  const metaParts = [entry.issueTitle, entry.rubric, entry.journalRubric, entry.author];
  metaEl.textContent = metaParts.filter(Boolean).join(" · ");
  titleEl.textContent = entry.title;

  const lines = Array.isArray(entry.content) ? entry.content : [];
  const fragment = document.createDocumentFragment();

  if (lines.length === 0) {
    const p = document.createElement("p");
    p.textContent = entry.note || "Текст для этого материала не добавлен.";
    fragment.appendChild(p);
  } else {
    lines.forEach((line) => {
      const el = document.createElement(line === "" ? "div" : "p");
      if (line === "") el.className = "reader-spacer";
      else el.textContent = line;
      fragment.appendChild(el);
    });
  }

  bodyEl.replaceChildren(fragment);
  bodyEl.scrollTop = 0;

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeEntryReader() {
  const modal = document.getElementById("articleReaderModal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

// ---------- Карточки выпусков ----------

function getIssueCoverSrc(issue) {
  return `${issue.folder}/cover.webp`;
}

function buildIssueCard(issue, actionLabel) {
  const card = document.createElement("article");
  card.className = "issue-card";

  const pdfButtonHtml = issue.pdfUrl
    ? `<a class="btn btn-secondary" href="${issue.pdfUrl}" download data-pdf-link="true">Скачать PDF</a>`
    : "";

  card.innerHTML = `
    <div class="issue-cover-wrap">
      <img class="issue-cover-img" src="${getIssueCoverSrc(issue)}" alt="Обложка ${issue.issueTitle}" loading="lazy" decoding="async" width="600" height="849" />
    </div>
    <h3>${issue.issueTitle}</h3>
    <p>${issue.subtitle}</p>
    <div class="entry-actions">
      <button type="button" class="btn">${actionLabel}</button>
      ${pdfButtonHtml}
    </div>
  `;

  const pdfLink = card.querySelector("[data-pdf-link='true']");
  if (pdfLink) {
    pdfLink.addEventListener("click", (event) => event.stopPropagation());
  }

  card.addEventListener("click", () => openIssueViewer(issue.issueId));
  return card;
}

function renderIssueCards(gridId, actionLabel) {
  const gridEl = document.getElementById(gridId);
  if (!gridEl) return;
  gridEl.replaceChildren(...HOME_ISSUES.map((issue) => buildIssueCard(issue, actionLabel)));
}

// ---------- Карточки материалов (библиотека и страницы выпусков) ----------

function getEntryAuthorsList(entry) {
  if (Array.isArray(entry.authors) && entry.authors.length > 0) {
    return entry.authors.filter(Boolean);
  }
  return entry.author ? [entry.author] : [];
}

function buildEntryActionsHtml(entry) {
  const hasText = Array.isArray(entry.content) && entry.content.length > 0;
  const isSong = entry.rubric === "Песня";
  const actionsHtml = [];

  if (hasText) {
    actionsHtml.push(
      `<button type="button" class="btn" data-read-id="${entry.id}">Читать текст</button>`
    );
  }

  if (entry.chordsPdfUrl) {
    actionsHtml.push(
      `<a class="btn btn-secondary" href="${entry.chordsPdfUrl}" download>Аккорды PDF</a>`
    );
  }

  // Для обычных статей и текстов с content кнопку «Открыть PDF» не выводим;
  // оставляем её для песен и материалов без текста, у которых указан pdfUrl.
  if (entry.pdfUrl && (isSong || !hasText)) {
    actionsHtml.push(
      `<a class="btn" href="${entry.pdfUrl}" target="_blank" rel="noopener noreferrer">Открыть PDF</a>`
    );
  }

  return actionsHtml.join("");
}

function buildEntryCard(entry, metaParts) {
  const card = document.createElement("article");
  card.className = "entry-card";
  card.innerHTML = `
    <div class="entry-meta">${metaParts.filter(Boolean).join(" · ")}</div>
    <h3 class="entry-title">${entry.title}</h3>
    ${entry.author ? `<div class="entry-author">Автор: ${entry.author}</div>` : ""}
    ${entry.note ? `<p class="entry-note">${entry.note}</p>` : ""}
    <div class="entry-actions">${buildEntryActionsHtml(entry)}</div>
  `;

  const readBtn = card.querySelector("[data-read-id]");
  if (readBtn) {
    readBtn.addEventListener("click", () => openEntryReader(entry));
  }
  return card;
}

function entryMatchesQuery(entry, query, extraFields = []) {
  if (!query) return true;
  const haystack = [
    entry.title,
    entry.rubric,
    entry.journalRubric,
    entry.author,
    ...getEntryAuthorsList(entry),
    ...extraFields,
    entry.note,
    ...(entry.content || [])
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function fillSelectOptions(selectEl, placeholder, values) {
  if (!selectEl) return;
  const options = [new Option(placeholder, "")];
  [...new Set(values.filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "ru"))
    .forEach((value) => options.push(new Option(value, value)));
  selectEl.replaceChildren(...options);
}

function renderEntryList(listEl, entries, emptyText, getMetaParts) {
  if (entries.length === 0) {
    listEl.innerHTML = `<p class="library-empty">${emptyText}</p>`;
    return;
  }
  listEl.replaceChildren(...entries.map((entry) => buildEntryCard(entry, getMetaParts(entry))));
}

// ---------- Страница «Библиотека» ----------

function initLibraryPage() {
  const listEl = document.getElementById("libraryEntriesList");
  if (!listEl) return;

  const searchInput = document.getElementById("libSearchInput");
  const rubricSelect = document.getElementById("libRubricSelect");
  const authorSelect = document.getElementById("libAuthorSelect");

  fillSelectOptions(rubricSelect, "Все рубрики", LIBRARY_ENTRIES.map((e) => e.rubric));
  fillSelectOptions(authorSelect, "Все авторы", LIBRARY_ENTRIES.flatMap(getEntryAuthorsList));

  function renderEntries() {
    const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const selectedRubric = rubricSelect ? rubricSelect.value : "";
    const selectedAuthor = authorSelect ? authorSelect.value : "";

    const filtered = LIBRARY_ENTRIES.filter((entry) => {
      if (selectedRubric && entry.rubric !== selectedRubric) return false;
      if (selectedAuthor && !getEntryAuthorsList(entry).includes(selectedAuthor)) return false;
      return entryMatchesQuery(entry, query, [entry.issueTitle]);
    });

    renderEntryList(listEl, filtered, "По вашему запросу ничего не найдено.", (entry) => [
      entry.issueTitle,
      entry.rubric,
      entry.journalRubric
    ]);
  }

  if (searchInput) searchInput.addEventListener("input", renderEntries);
  if (rubricSelect) rubricSelect.addEventListener("change", renderEntries);
  if (authorSelect) authorSelect.addEventListener("change", renderEntries);

  renderEntries();
}

// ---------- Страница заказа ----------

const TELEGRAM_CONFIG = {
  botToken: "9214085966:AAFkFKgskdCdszS-hpx7G9eubRTljluoh24",
  chatId: "1754933686"
};

function populateSingleIssueOffers(offerSelect) {
  if (!offerSelect || !Array.isArray(HOME_ISSUES) || HOME_ISSUES.length === 0) return;

  offerSelect.querySelectorAll('option[data-generated-single="true"]').forEach((opt) => {
    opt.remove();
  });

  const sub2Option = offerSelect.querySelector('option[value="sub_2"]');
  const fragment = document.createDocumentFragment();

  HOME_ISSUES.forEach((issue) => {
    const issueId = Number(issue.issueId);
    if (!issueId) return;

    const title = issue.issueTitle || `Выпуск №${issueId}`;
    const label = `1 экземпляр — ${title} (5 €)`;

    const option = document.createElement("option");
    option.value = `single_${issueId}`;
    option.setAttribute("data-price", "5");
    option.setAttribute("data-baltic-free", "false");
    option.setAttribute("data-label", label);
    option.setAttribute("data-generated-single", "true");
    option.textContent = label;

    fragment.appendChild(option);
  });

  if (sub2Option) {
    offerSelect.insertBefore(fragment, sub2Option);
  } else {
    offerSelect.prepend(fragment);
  }
}

function initOrderPage() {

  const form = document.getElementById("orderForm");
  if (!form) return;

  const offerSelect = document.getElementById("offerSelect");
  populateSingleIssueOffers(offerSelect);
  const deliverySelect = document.getElementById("deliverySelect");
  const addressLabel = document.getElementById("addressLabel");
  const addressInput = document.getElementById("customerAddress");
  const nameInput = document.getElementById("customerFullName");
  const contactInput = document.getElementById("customerContact");
  const notesInput = document.getElementById("customerNotes");
  const estimateTotalEl = document.getElementById("estimateTotal");
  const estimateHintEl = document.getElementById("estimateHint");
  const statusEl = document.getElementById("formStatus");
  const submitBtn = form.querySelector('button[type="submit"]');

  if (nameInput) nameInput.required = true;
  if (contactInput) contactInput.required = true;
  if (addressInput) addressInput.required = false;
  if (notesInput) notesInput.required = false;

  function updateAddressField() {
    const mode = deliverySelect ? deliverySelect.value : "friends";
    if (!addressLabel || !addressInput) return;

    addressInput.required = false;

    if (mode === "friends") {
      addressLabel.textContent = "Город / с кем передать (необязательно)";
      addressInput.placeholder = "Например: через знакомых или город встречи (необязательно)";
    } else if (mode === "baltic") {
      addressLabel.textContent = "Пакомат / адрес по Прибалтике (необязательно)";
      addressInput.placeholder = "Например: Рига, пакомат Omniva или DPD (необязательно)";
    } else if (mode === "europe") {
      addressLabel.textContent = "Адрес или страна доставки по Европе (необязательно)";
      addressInput.placeholder = "Страна, город, почтовый индекс или адрес (необязательно)";
    } else {
      addressLabel.textContent = "Адрес / пакомат / передача (необязательно)";
      addressInput.placeholder = "Укажите удобный вариант или оставьте пустым";
    }
  }

  function calculateEstimate() {
    const selectedOption =
      offerSelect && offerSelect.selectedOptions[0] ? offerSelect.selectedOptions[0] : null;
    const offerValue = offerSelect ? offerSelect.value : "single_1";
    const deliveryValue = deliverySelect ? deliverySelect.value : "friends";

    const basePrice = selectedOption
      ? Number(selectedOption.getAttribute("data-price") || 0)
      : 0;
    const balticFree = selectedOption
      ? selectedOption.getAttribute("data-baltic-free") === "true"
      : false;

    let deliveryCost = 0;
    let deliveryNote = "";

    if (offerValue === "custom" || deliveryValue === "other") {
      deliveryNote =
        "Ориентир уточняется с редакцией после отправки заявки.";
    } else if (deliveryValue === "friends") {
      deliveryCost = 0;
      deliveryNote =
        "Доставка через знакомых — 0 €.";
    } else if (deliveryValue === "baltic") {
      deliveryCost = balticFree ? 0 : 3;
      deliveryNote = balticFree
        ? "Доставка по Прибалтике для выбранного варианта уже включена (0 €)."
        : "Доставка по Прибалтике — ориентировочно +3 €.";
    } else if (deliveryValue === "europe") {
      deliveryCost = 5;
      deliveryNote = "Доставка по Европе — ориентировочно +5 €.";
    }

    const total = basePrice + deliveryCost;

    if (estimateTotalEl) {
      if (offerValue === "custom" || deliveryValue === "other") {
        estimateTotalEl.textContent = "Ориентировочная сумма: по согласованию";
      } else {
        estimateTotalEl.textContent = `Ориентировочная сумма: ${total} €`;
      }
    }

    if (estimateHintEl) {
      estimateHintEl.textContent =
        `${deliveryNote} Точные условия и реквизиты подтвердим после заявки.`;
    }

    return {
      totalText:
        offerValue === "custom" || deliveryValue === "other"
          ? "по согласованию"
          : `${total} €`
    };
  }

  if (deliverySelect) {
    deliverySelect.addEventListener("change", () => {
      updateAddressField();
      calculateEstimate();
    });
  }
  if (offerSelect) {
    offerSelect.addEventListener("change", calculateEstimate);
  }

  updateAddressField();
  calculateEstimate();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const selectedOption =
      offerSelect && offerSelect.selectedOptions[0] ? offerSelect.selectedOptions[0] : null;
    const offerText = selectedOption
      ? (selectedOption.getAttribute("data-label") || selectedOption.textContent).trim()
      : offerSelect
      ? offerSelect.value.trim()
      : "";

    const selectedDelivery =
      deliverySelect && deliverySelect.selectedOptions[0]
        ? deliverySelect.selectedOptions[0]
        : null;
    const deliveryText = selectedDelivery
      ? (selectedDelivery.getAttribute("data-label") || selectedDelivery.textContent).trim()
      : deliverySelect
      ? deliverySelect.value.trim()
      : "";

    const customerName = nameInput ? nameInput.value.trim() : "";
    const contact = contactInput ? contactInput.value.trim() : "";
    const address = addressInput ? addressInput.value.trim() : "";
    const notes = notesInput ? notesInput.value.trim() : "";

    if (!customerName) {
      if (statusEl) {
        statusEl.textContent = "Пожалуйста, укажите имя и фамилию — это обязательное поле.";
      }
      if (nameInput) nameInput.focus();
      return;
    }

    if (!contact) {
      if (statusEl) {
        statusEl.textContent =
          "Пожалуйста, укажите контакты (Telegram, телефон или email) — это обязательное поле.";
      }
      if (contactInput) contactInput.focus();
      return;
    }

    const { totalText } = calculateEstimate();

    const messageLines = [
      "Новый заказ — журнал «Псалом 150»",
      `Имя и фамилия: ${customerName}`,
      `Контакты: ${contact}`,
      offerText ? `Вариант: ${offerText}` : null,
      deliveryText ? `Доставка: ${deliveryText}` : null,
      `Ориентировочная сумма: ${totalText}`,
      address ? `Адрес / пакомат / передача: ${address}` : null,
      notes ? `Комментарий: ${notes}` : null
    ].filter(Boolean);

    if (statusEl) {
      statusEl.textContent = "Отправляем заявку...";
    }
    if (submitBtn) {
      submitBtn.disabled = true;
    }

    try {
      const response = await fetch(
        `https://api.telegram.org/bot${TELEGRAM_CONFIG.botToken}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: TELEGRAM_CONFIG.chatId,
            text: messageLines.join("\n")
          })
        }
      );

      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.description || "Ошибка отправки в Telegram");
      }

      if (statusEl) {
        statusEl.textContent =
          "Заявка отправлена! Мы свяжемся с вами для подтверждения заказа и доставки.";
      }
      form.reset();
      updateAddressField();
      calculateEstimate();
    } catch (err) {
      if (statusEl) {
        statusEl.textContent =
          "Не удалось отправить заявку напрямую. Попробуйте ещё раз или напишите нам напрямую.";
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
      }
    }
  });
}

// ---------- Страница выпуска (issue-N.html) ----------

function initIssuePage(issueId) {
  const targetIssueId = Number(issueId);
  if (!targetIssueId) return;

  const issue = HOME_ISSUES.find((item) => Number(item.issueId) === targetIssueId);

  const heroTitleEl = document.getElementById("issuePageTitle");
  const heroSubtitleEl = document.getElementById("issuePageSubtitle");
  const heroCoverEl = document.getElementById("issuePageCover");
  const readFullBtn = document.getElementById("openFullIssueBtn");
  const pdfLinkEl = document.getElementById("issuePdfLink");

  if (issue) {
    if (heroTitleEl) heroTitleEl.textContent = issue.issueTitle || `Выпуск №${targetIssueId}`;
    if (heroSubtitleEl && issue.subtitle) heroSubtitleEl.textContent = issue.subtitle;
    if (heroCoverEl && issue.folder) {
      heroCoverEl.src = getIssueCoverSrc(issue);
      heroCoverEl.alt = `${issue.issueTitle || `Выпуск №${targetIssueId}`} — обложка`;
    }
    if (pdfLinkEl) {
      if (issue.pdfUrl) {
        pdfLinkEl.href = issue.pdfUrl;
        pdfLinkEl.style.display = "";
      } else {
        pdfLinkEl.style.display = "none";
      }
    }
  }

  if (readFullBtn) {
    readFullBtn.addEventListener("click", () => openIssueViewer(targetIssueId));
  }

  const listEl = document.getElementById("issueEntriesList");
  if (!listEl) return;

  const issueEntries = LIBRARY_ENTRIES.filter(
    (entry) => Number(entry.issueId) === targetIssueId
  );

  const searchInput = document.getElementById("issueSearchInput");
  const rubricSelect = document.getElementById("issueRubricSelect");

  fillSelectOptions(rubricSelect, "Все рубрики выпуска", issueEntries.map((e) => e.rubric));

  function renderEntries() {
    const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const selectedRubric = rubricSelect ? rubricSelect.value : "";

    const filtered = issueEntries.filter((entry) => {
      if (selectedRubric && entry.rubric !== selectedRubric) return false;
      return entryMatchesQuery(entry, query);
    });

    renderEntryList(
      listEl,
      filtered,
      "Материалов по этому фильтру в выпуске не найдено.",
      (entry) => [entry.rubric, entry.journalRubric]
    );
  }

  if (searchInput) searchInput.addEventListener("input", renderEntries);
  if (rubricSelect) rubricSelect.addEventListener("change", renderEntries);

  renderEntries();
}

// ---------- Запуск ----------
// Какая страница открыта, задаётся в <body data-page="..."> (для выпуска ещё data-issue="N").

function initSite() {
  const { page, issue } = document.body.dataset;

  initDrawer();
  initIssueViewer();
  renderIssueCards("homeLatestIssues", "Открыть во весь экран");
  renderIssueCards("libraryCoversGrid", "Открыть выпуск");

  if (page === "library") initLibraryPage();
  if (page === "issue") initIssuePage(issue);
  if (page === "order") initOrderPage();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSite);
} else {
  initSite();
}
