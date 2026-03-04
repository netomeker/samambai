
(() => {
  "use strict";

  const utils = window.FarmUtils;
  if (!utils) {
    return;
  }

  const STATE_VERSION = 3;
  const DEFAULT_CATEGORIES = {
    expense: ["Racao", "Manutencao", "Combustivel", "Veterinario", "Insumos"],
    income: ["Venda de leite", "Venda de gado", "Subprodutos", "Servicos"]
  };
  const DEFAULT_SETTINGS = {
    autoExpenseOnPurchase: true,
    recurringReminderDays: 7,
    pendingPurchaseDays: 8,
    outlierPercent: 30,
    suggestionWindowDays: 30,
    silencedAlertTypes: []
  };
  const ALERT_TYPE_LABEL = {
    low_stock: "Estoque baixo",
    recurring_due: "Recorrencia proxima",
    spending_outlier: "Gasto fora do padrao",
    purchase_pending: "Compra pendente",
    reminder_due: "Lembrete da roca"
  };
  const PAYMENT_METHODS = ["Dinheiro", "Pix", "Cartao", "Boleto"];
  const MOBILE_BREAKPOINT = 920;
  const TUTORIAL_STEPS = [
    {
      title: "1) Comece pelo Dashboard",
      text: "Veja lucro, margem, categorias de maior gasto e use os graficos para leitura rapida do periodo."
    },
    {
      title: "2) Lance receitas e despesas",
      text: "No menu Lancamentos, use + Despesa ou + Receita. Preencha categoria, origem e tags para filtrar depois."
    },
    {
      title: "3) Controle compras e estoque",
      text: "Cadastre compras pendentes e itens de estoque. O sistema avisa quando algo esta baixo ou atrasado."
    },
    {
      title: "4) Ative lembretes da roca",
      text: "No menu Alertas, crie lembretes como 'levar adubo' com data. Eles viram notificacoes automaticamente."
    },
    {
      title: "5) Use o Auxiliar inteligente",
      text: "No menu Auxiliar, pergunte qualquer assunto. Para temas atualizados, ele gera busca pronta no Google."
    },
    {
      title: "6) Cadastre os socios",
      text: "No menu Socios, adicione o nome, informe um valor e marque quando o pagamento for feito."
    }
  ];
  const ASSISTANT_START_MESSAGE =
    "Sou seu Auxiliar em modo livre. Pode perguntar qualquer assunto. Quando precisar de dados atualizados, eu te passo uma busca pronta no Google.";

  // Runtime references to DOM nodes are cached once to reduce repeated queries.
  const dom = {};
  const ui = {
    currentView: "dashboard",
    dashboardRange: utils.currentMonthRange(),
    dashboardMonths: 6,
    entriesFilters: {
      from: "",
      to: "",
      type: "all",
      category: "",
      tags: "",
      text: ""
    },
    entriesSort: {
      key: "date",
      direction: "desc"
    },
    purchasesFilters: {
      status: "all",
      text: ""
    },
    stockSearch: "",
    reportRange: utils.currentMonthRange(),
    openModalId: "",
    tutorialStepIndex: 0
  };

  let state = null;
  let session = null;
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeDeltaX = 0;
  let swipeTracking = false;

  // Section-based render queue avoids full re-render on every change.
  const renderQueue = new Set();
  let renderFrame = 0;

  init();

  function init() {
    session = ensureSession();
    if (!session) {
      return;
    }

    cacheDom();
    state = loadState();
    ensureAssistantBootstrap();

    if (!state.user || !state.user.id) {
      state.user = {
        id: session.userId,
        name: utils.sanitizeText(session.name || "Administrador", 60),
        email: utils.sanitizeText(session.email || "", 120)
      };
    }

    syncInitialInputValues();
    bindEvents();

    const recurringCreated = applyRecurringEntries();
    generateNotifications();
    saveState();

    if (recurringCreated > 0) {
      showToast(`${recurringCreated} lancamento(s) recorrente(s) gerado(s).`, "warn");
    }

    requestRenderAll();
  }

  function ensureSession() {
    const current = utils.loadSession(utils.STORAGE_KEYS.SESSION, null);
    if (!current || (current.authorized !== true && !current.userId)) {
      window.location.href = "index.html";
      return null;
    }

    return {
      authorized: true,
      userId: current.userId || 1,
      name: current.name || "Acesso Local",
      email: current.email || "codigo-local",
      loginAt: current.loginAt || new Date().toISOString()
    };
  }

  function cacheDom() {
    dom.appShell = document.getElementById("app-shell");
    dom.menuNav = document.getElementById("menu-nav");
    dom.mobileViewTitle = document.getElementById("mobile-view-title");

    dom.userName = document.getElementById("user-name");
    dom.userEmail = document.getElementById("user-email");
    dom.openTutorialBtn = document.getElementById("open-tutorial-btn");
    dom.logoutBtn = document.getElementById("logout-btn");
    dom.mobileLogoutBtn = document.getElementById("mobile-logout-btn");
    dom.navNotificationPill = document.getElementById("nav-notification-pill");

    dom.views = Array.from(document.querySelectorAll(".view[data-view]"));
    dom.navButtons = Array.from(document.querySelectorAll(".nav-btn[data-view]"));

    dom.dashboardFrom = document.getElementById("dashboard-from");
    dom.dashboardTo = document.getElementById("dashboard-to");
    dom.dashboardMonthRange = document.getElementById("dashboard-month-range");
    dom.dashboardApply = document.getElementById("dashboard-apply");
    dom.kpiExpense = document.getElementById("kpi-expense");
    dom.kpiIncome = document.getElementById("kpi-income");
    dom.kpiProfit = document.getElementById("kpi-profit");
    dom.kpiMargin = document.getElementById("kpi-margin");
    dom.kpiExpenseMeta = document.getElementById("kpi-expense-meta");
    dom.kpiIncomeMeta = document.getElementById("kpi-income-meta");
    dom.kpiProfitMeta = document.getElementById("kpi-profit-meta");
    dom.kpiMarginMeta = document.getElementById("kpi-margin-meta");
    dom.profitChart = document.getElementById("profit-chart");
    dom.expenseCategoryChart = document.getElementById("expense-category-chart");
    dom.topExpenseCategories = document.getElementById("top-expense-categories");
    dom.topProfitSources = document.getElementById("top-profit-sources");
    dom.dashboardGuideList = document.getElementById("dashboard-guide-list");
    dom.scenarioStatusText = document.getElementById("scenario-status-text");
    dom.scenarioResultText = document.getElementById("scenario-result-text");
    dom.scenarioActionText = document.getElementById("scenario-action-text");
    dom.scenarioSteps = document.getElementById("scenario-steps");

    dom.entriesFrom = document.getElementById("entries-from");
    dom.entriesTo = document.getElementById("entries-to");
    dom.entriesType = document.getElementById("entries-type");
    dom.entriesCategory = document.getElementById("entries-category");
    dom.entriesTags = document.getElementById("entries-tags");
    dom.entriesSearch = document.getElementById("entries-search");
    dom.entriesClearFilters = document.getElementById("entries-clear-filters");
    dom.entriesBody = document.getElementById("entries-body");
    dom.entriesEmpty = document.getElementById("entries-empty");
    dom.spendingRanking = document.getElementById("spending-ranking");
    dom.entriesSortButtons = Array.from(document.querySelectorAll("[data-sort-key]"));

    dom.purchasesStatusFilter = document.getElementById("purchases-status-filter");
    dom.purchasesSearch = document.getElementById("purchases-search");
    dom.addPurchaseBtn = document.getElementById("add-purchase-btn");
    dom.purchasesBody = document.getElementById("purchases-body");
    dom.purchasesEmpty = document.getElementById("purchases-empty");
    dom.purchaseSuggestions = document.getElementById("purchase-suggestions");
    dom.purchasesSummary = document.getElementById("purchases-summary");

    dom.stockSearch = document.getElementById("stock-search");
    dom.addStockBtn = document.getElementById("add-stock-btn");
    dom.stockBody = document.getElementById("stock-body");
    dom.stockEmpty = document.getElementById("stock-empty");

    dom.markAllReadBtn = document.getElementById("mark-all-read-btn");
    dom.clearSilenceBtn = document.getElementById("clear-silence-btn");
    dom.notificationsList = document.getElementById("notifications-list");
    dom.notificationsEmpty = document.getElementById("notifications-empty");
    dom.reminderForm = document.getElementById("reminder-form");
    dom.reminderTitle = document.getElementById("reminder-title");
    dom.reminderDate = document.getElementById("reminder-date");
    dom.reminderNotes = document.getElementById("reminder-notes");
    dom.reminderFormError = document.getElementById("reminder-form-error");
    dom.remindersList = document.getElementById("reminders-list");
    dom.remindersEmpty = document.getElementById("reminders-empty");

    dom.assistantClearBtn = document.getElementById("assistant-clear-btn");
    dom.assistantForm = document.getElementById("assistant-form");
    dom.assistantInput = document.getElementById("assistant-input");
    dom.assistantChatLog = document.getElementById("assistant-chat-log");
    dom.assistantEmpty = document.getElementById("assistant-empty");

    dom.partnerForm = document.getElementById("partner-form");
    dom.partnerName = document.getElementById("partner-name");
    dom.partnerFormError = document.getElementById("partner-form-error");
    dom.partnersSummary = document.getElementById("partners-summary");
    dom.partnersList = document.getElementById("partners-list");
    dom.partnersEmpty = document.getElementById("partners-empty");

    dom.reportFrom = document.getElementById("report-from");
    dom.reportTo = document.getElementById("report-to");
    dom.reportApply = document.getElementById("report-apply");
    dom.reportIncome = document.getElementById("report-income");
    dom.reportExpense = document.getElementById("report-expense");
    dom.reportProfit = document.getElementById("report-profit");
    dom.reportTrend = document.getElementById("report-trend");
    dom.reportIncomeCategory = document.getElementById("report-income-category");
    dom.reportExpenseCategory = document.getElementById("report-expense-category");
    dom.reportProfitSource = document.getElementById("report-profit-source");
    dom.reportInsights = document.getElementById("report-insights");
    dom.exportJsonBtn = document.getElementById("export-json-btn");
    dom.importJsonInput = document.getElementById("import-json-input");
    dom.importReplaceAll = document.getElementById("import-replace-all");

    dom.cfgRecurringDays = document.getElementById("cfg-recurring-days");
    dom.cfgPendingDays = document.getElementById("cfg-pending-days");
    dom.cfgOutlierPercent = document.getElementById("cfg-outlier-percent");
    dom.cfgSuggestionWindow = document.getElementById("cfg-suggestion-window");
    dom.cfgAutoExpense = document.getElementById("cfg-auto-expense");
    dom.saveSettingsBtn = document.getElementById("save-settings-btn");
    dom.loadSampleBtn = document.getElementById("load-sample-btn");
    dom.clearDataBtn = document.getElementById("clear-data-btn");
    dom.silencedTypes = document.getElementById("silenced-types");

    dom.entryModal = document.getElementById("entry-modal");
    dom.entryForm = document.getElementById("entry-form");
    dom.entryModalTitle = document.getElementById("entry-modal-title");
    dom.entryFormError = document.getElementById("entry-form-error");
    dom.entryId = document.getElementById("entry-id");
    dom.entryType = document.getElementById("entry-type");
    dom.entryDate = document.getElementById("entry-date");
    dom.entryValue = document.getElementById("entry-value");
    dom.entryCategoryInput = document.getElementById("entry-category-input");
    dom.entryCategoryOptions = document.getElementById("entry-category-options");
    dom.entrySource = document.getElementById("entry-source");
    dom.entryPayment = document.getElementById("entry-payment");
    dom.entryRecurring = document.getElementById("entry-recurring");
    dom.entryPeriodicity = document.getElementById("entry-periodicity");
    dom.entryNotes = document.getElementById("entry-notes");
    dom.entryTags = document.getElementById("entry-tags");

    dom.purchaseModal = document.getElementById("purchase-modal");
    dom.purchaseForm = document.getElementById("purchase-form");
    dom.purchaseModalTitle = document.getElementById("purchase-modal-title");
    dom.purchaseFormError = document.getElementById("purchase-form-error");
    dom.purchaseId = document.getElementById("purchase-id");
    dom.purchaseName = document.getElementById("purchase-name");
    dom.purchaseQuantity = document.getElementById("purchase-quantity");
    dom.purchaseUnit = document.getElementById("purchase-unit");
    dom.purchasePriority = document.getElementById("purchase-priority");
    dom.purchaseCategory = document.getElementById("purchase-category");
    dom.purchaseEstimatedCost = document.getElementById("purchase-estimated-cost");
    dom.purchaseSupplier = document.getElementById("purchase-supplier");
    dom.purchaseDesiredDate = document.getElementById("purchase-desired-date");
    dom.purchaseCreateExpense = document.getElementById("purchase-create-expense");

    dom.stockModal = document.getElementById("stock-modal");
    dom.stockForm = document.getElementById("stock-form");
    dom.stockModalTitle = document.getElementById("stock-modal-title");
    dom.stockFormError = document.getElementById("stock-form-error");
    dom.stockId = document.getElementById("stock-id");
    dom.stockName = document.getElementById("stock-name");
    dom.stockQuantity = document.getElementById("stock-quantity");
    dom.stockUnit = document.getElementById("stock-unit");
    dom.stockMin = document.getElementById("stock-min");
    dom.stockAvgCost = document.getElementById("stock-avg-cost");
    dom.stockLocation = document.getElementById("stock-location");

    dom.tutorialModal = document.getElementById("tutorial-modal");
    dom.tutorialStepTitle = document.getElementById("tutorial-step-title");
    dom.tutorialStepText = document.getElementById("tutorial-step-text");
    dom.tutorialProgress = document.getElementById("tutorial-progress");
    dom.tutorialPrevBtn = document.getElementById("tutorial-prev-btn");
    dom.tutorialNextBtn = document.getElementById("tutorial-next-btn");

    dom.toastWrap = document.getElementById("toast-wrap");
  }
  function syncInitialInputValues() {
    const currentMonth = utils.currentMonthRange();
    const today = utils.todayISO();

    if (!ui.dashboardRange.from || !ui.dashboardRange.to) {
      ui.dashboardRange = currentMonth;
    }
    if (!ui.reportRange.from || !ui.reportRange.to) {
      ui.reportRange = currentMonth;
    }

    dom.dashboardFrom.value = ui.dashboardRange.from;
    dom.dashboardTo.value = ui.dashboardRange.to;
    dom.dashboardMonthRange.value = String(ui.dashboardMonths);

    dom.entriesFrom.value = ui.entriesFilters.from;
    dom.entriesTo.value = ui.entriesFilters.to;

    dom.reportFrom.value = ui.reportRange.from;
    dom.reportTo.value = ui.reportRange.to;

    dom.cfgRecurringDays.value = String(state.settings.recurringReminderDays);
    dom.cfgPendingDays.value = String(state.settings.pendingPurchaseDays);
    dom.cfgOutlierPercent.value = String(state.settings.outlierPercent);
    dom.cfgSuggestionWindow.value = String(state.settings.suggestionWindowDays);
    dom.cfgAutoExpense.checked = Boolean(state.settings.autoExpenseOnPurchase);

    dom.userName.textContent = state.user ? state.user.name : "Usuario";
    dom.userEmail.textContent = state.user ? state.user.email : "-";

    if (dom.reminderDate && !dom.reminderDate.value) {
      dom.reminderDate.value = today;
    }
  }

  function bindEvents() {
    document.addEventListener("click", onGlobalClick);
    document.addEventListener("keydown", onGlobalKeyDown);

    if (dom.logoutBtn) {
      dom.logoutBtn.addEventListener("click", onLogout);
    }
    if (dom.mobileLogoutBtn) {
      dom.mobileLogoutBtn.addEventListener("click", onLogout);
    }

    if (dom.dashboardApply) {
      dom.dashboardApply.addEventListener("click", onDashboardApply);
    }
    if (dom.dashboardMonthRange) {
      dom.dashboardMonthRange.addEventListener("change", onDashboardMonthsChange);
    }

    bindEntryFilters();
    bindPurchaseFilters();
    bindStockFilters();

    if (dom.reportApply) {
      dom.reportApply.addEventListener("click", onReportApply);
    }

    if (dom.entryRecurring) {
      dom.entryRecurring.addEventListener("change", onEntryRecurringToggle);
    }
    if (dom.entryType) {
      dom.entryType.addEventListener("change", onEntryTypeChange);
    }

    if (dom.entryForm) {
      dom.entryForm.addEventListener("submit", onEntryFormSubmit);
    }
    if (dom.purchaseForm) {
      dom.purchaseForm.addEventListener("submit", onPurchaseFormSubmit);
    }
    if (dom.stockForm) {
      dom.stockForm.addEventListener("submit", onStockFormSubmit);
    }

    if (dom.addPurchaseBtn) {
      dom.addPurchaseBtn.addEventListener("click", () => openPurchaseModal("create"));
    }
    if (dom.addStockBtn) {
      dom.addStockBtn.addEventListener("click", () => openStockModal("create"));
    }

    if (dom.markAllReadBtn) {
      dom.markAllReadBtn.addEventListener("click", onMarkAllRead);
    }
    if (dom.clearSilenceBtn) {
      dom.clearSilenceBtn.addEventListener("click", onClearSilencedAlerts);
    }
    if (dom.reminderForm) {
      dom.reminderForm.addEventListener("submit", onReminderFormSubmit);
    }

    if (dom.assistantForm) {
      dom.assistantForm.addEventListener("submit", onAssistantSubmit);
    }
    if (dom.assistantClearBtn) {
      dom.assistantClearBtn.addEventListener("click", onClearAssistantChat);
    }
    if (dom.partnerForm) {
      dom.partnerForm.addEventListener("submit", onPartnerFormSubmit);
    }

    if (dom.saveSettingsBtn) {
      dom.saveSettingsBtn.addEventListener("click", onSaveSettings);
    }
    if (dom.loadSampleBtn) {
      dom.loadSampleBtn.addEventListener("click", onLoadSampleData);
    }
    if (dom.clearDataBtn) {
      dom.clearDataBtn.addEventListener("click", onClearData);
    }

    if (dom.exportJsonBtn) {
      dom.exportJsonBtn.addEventListener("click", onExportJson);
    }
    if (dom.importJsonInput) {
      dom.importJsonInput.addEventListener("change", onImportJson);
    }

    for (let i = 0; i < dom.entriesSortButtons.length; i += 1) {
      dom.entriesSortButtons[i].addEventListener("click", onEntriesSortClick);
    }

    const modalNodes = [dom.entryModal, dom.purchaseModal, dom.stockModal, dom.tutorialModal];
    for (let i = 0; i < modalNodes.length; i += 1) {
      const node = modalNodes[i];
      if (!node) {
        continue;
      }
      node.addEventListener("click", (event) => {
        if (event.target === node) {
          closeModal(node.id);
        }
      });
    }

    window.addEventListener("resize", () => {
      requestRender("dashboard");
      if (window.innerWidth > MOBILE_BREAKPOINT) {
        closeMobileMenu();
      }
    });

    bindSwipeMenu();
  }

  function bindEntryFilters() {
    const callbacks = [
      [dom.entriesFrom, "change"],
      [dom.entriesTo, "change"],
      [dom.entriesType, "change"],
      [dom.entriesCategory, "input"],
      [dom.entriesTags, "input"],
      [dom.entriesSearch, "input"]
    ];

    for (let i = 0; i < callbacks.length; i += 1) {
      const [node, eventName] = callbacks[i];
      if (!node) {
        continue;
      }
      node.addEventListener(eventName, onEntriesFiltersChange);
    }

    if (dom.entriesClearFilters) {
      dom.entriesClearFilters.addEventListener("click", () => {
        ui.entriesFilters = {
          from: "",
          to: "",
          type: "all",
          category: "",
          tags: "",
          text: ""
        };
        dom.entriesFrom.value = "";
        dom.entriesTo.value = "";
        dom.entriesType.value = "all";
        dom.entriesCategory.value = "";
        dom.entriesTags.value = "";
        dom.entriesSearch.value = "";
        requestRender("entries");
      });
    }
  }

  function bindPurchaseFilters() {
    if (dom.purchasesStatusFilter) {
      dom.purchasesStatusFilter.addEventListener("change", () => {
        ui.purchasesFilters.status = dom.purchasesStatusFilter.value;
        requestRender("purchases");
      });
    }
    if (dom.purchasesSearch) {
      dom.purchasesSearch.addEventListener("input", () => {
        ui.purchasesFilters.text = dom.purchasesSearch.value;
        requestRender("purchases");
      });
    }
  }

  function bindStockFilters() {
    if (dom.stockSearch) {
      dom.stockSearch.addEventListener("input", () => {
        ui.stockSearch = dom.stockSearch.value;
        requestRender("stock");
      });
    }
  }

  function bindSwipeMenu() {
    document.addEventListener(
      "touchstart",
      (event) => {
        if (window.innerWidth > MOBILE_BREAKPOINT || ui.openModalId) {
          swipeTracking = false;
          return;
        }

        if (!event.touches || event.touches.length !== 1) {
          swipeTracking = false;
          return;
        }

        swipeStartX = event.touches[0].clientX;
        swipeStartY = event.touches[0].clientY;
        swipeDeltaX = 0;

        const menuOpen = dom.appShell.classList.contains("menu-open");
        if (!menuOpen && swipeStartX > 24) {
          swipeTracking = false;
          return;
        }

        swipeTracking = true;
      },
      { passive: true }
    );

    document.addEventListener(
      "touchmove",
      (event) => {
        if (!swipeTracking || !event.touches || event.touches.length !== 1) {
          return;
        }

        const currentX = event.touches[0].clientX;
        const currentY = event.touches[0].clientY;
        const diffX = currentX - swipeStartX;
        const diffY = currentY - swipeStartY;

        if (Math.abs(diffY) > Math.abs(diffX)) {
          swipeTracking = false;
          return;
        }

        swipeDeltaX = diffX;
      },
      { passive: true }
    );

    document.addEventListener(
      "touchend",
      () => {
        if (!swipeTracking) {
          return;
        }

        const menuOpen = dom.appShell.classList.contains("menu-open");
        if (!menuOpen && swipeDeltaX > 70) {
          dom.appShell.classList.add("menu-open");
        } else if (menuOpen && swipeDeltaX < -70) {
          dom.appShell.classList.remove("menu-open");
        }

        swipeTracking = false;
        swipeDeltaX = 0;
      },
      { passive: true }
    );
  }

  function onGlobalClick(event) {
    const button = event.target.closest("button");
    if (!button) {
      return;
    }

    const closeModalId = button.getAttribute("data-close-modal");
    if (closeModalId) {
      closeModal(closeModalId);
      return;
    }

    const action = button.dataset.action || "";

    if (button.dataset.view) {
      setView(button.dataset.view);
      closeMobileMenu();
      return;
    }

    if (!action) {
      return;
    }

    if (action === "toggle-menu") {
      toggleMobileMenu();
      return;
    }

    if (action === "close-menu") {
      closeMobileMenu();
      return;
    }

    if (action === "open-view") {
      setView(button.dataset.view || "dashboard");
      closeMobileMenu();
      return;
    }

    if (action === "quick-entry") {
      openEntryModal("create", { type: button.dataset.type || "expense" });
      return;
    }

    if (action === "open-tutorial") {
      ui.tutorialStepIndex = 0;
      renderTutorialStep();
      openModal("tutorial-modal", dom.tutorialNextBtn);
      closeMobileMenu();
      return;
    }

    if (action === "tutorial-prev") {
      ui.tutorialStepIndex = Math.max(0, ui.tutorialStepIndex - 1);
      renderTutorialStep();
      return;
    }

    if (action === "tutorial-next") {
      if (ui.tutorialStepIndex >= TUTORIAL_STEPS.length - 1) {
        closeModal("tutorial-modal");
        return;
      }
      ui.tutorialStepIndex += 1;
      renderTutorialStep();
      return;
    }

    if (action === "assistant-prompt") {
      const prompt = utils.sanitizeText(button.dataset.prompt, 300);
      if (prompt) {
        pushAssistantMessage("user", prompt);
        pushAssistantMessage("assistant", buildAssistantReply(prompt));
        saveState();
        requestRender("assistant");
      }
      return;
    }

    const entityId = Number(button.dataset.id || 0);

    if (action === "entry-edit") {
      openEntryModal("edit", { id: entityId });
      return;
    }
    if (action === "entry-duplicate") {
      duplicateEntry(entityId);
      return;
    }
    if (action === "entry-delete") {
      removeEntryWithConfirm(entityId);
      return;
    }

    if (action === "purchase-edit") {
      openPurchaseModal("edit", { id: entityId });
      return;
    }
    if (action === "purchase-toggle") {
      togglePurchaseStatus(entityId);
      return;
    }
    if (action === "purchase-delete") {
      removePurchaseWithConfirm(entityId);
      return;
    }

    if (action === "stock-edit") {
      openStockModal("edit", { id: entityId });
      return;
    }
    if (action === "stock-delete") {
      removeStockWithConfirm(entityId);
      return;
    }

    if (action === "partner-delete") {
      removePartnerWithConfirm(entityId);
      return;
    }

    if (action === "partner-save-amount") {
      savePartnerAmount(entityId, button.dataset.inputId || "");
      return;
    }

    if (action === "partner-toggle-paid") {
      togglePartnerPaid(entityId, button.dataset.inputId || "");
      return;
    }

    if (action === "notification-toggle-read") {
      toggleNotificationRead(entityId);
      return;
    }

    if (action === "notification-silence") {
      silenceNotificationType(button.dataset.type || "");
      return;
    }

    if (action === "reminder-toggle") {
      toggleReminderDone(entityId);
      return;
    }

    if (action === "reminder-delete") {
      deleteReminderWithConfirm(entityId);
      return;
    }

    if (action === "unsilence-type") {
      unsilenceType(button.dataset.type || "");
    }
  }

  function onGlobalKeyDown(event) {
    if (event.key === "Escape") {
      if (ui.openModalId) {
        closeModal(ui.openModalId);
        return;
      }
      closeMobileMenu();
    }
  }

  function onLogout() {
    utils.removeSession(utils.STORAGE_KEYS.SESSION);
    window.location.href = "index.html";
  }

  function onDashboardApply() {
    const from = utils.toISODate(dom.dashboardFrom.value);
    const to = utils.toISODate(dom.dashboardTo.value);

    if (from && to && utils.compareISODate(from, to) > 0) {
      showToast("Periodo invalido no dashboard.", "error");
      return;
    }

    ui.dashboardRange.from = from;
    ui.dashboardRange.to = to;
    requestRender("dashboard");
  }

  function onDashboardMonthsChange() {
    ui.dashboardMonths = Number(dom.dashboardMonthRange.value || 6);
    requestRender("dashboard");
  }

  function onEntriesFiltersChange() {
    ui.entriesFilters.from = utils.toISODate(dom.entriesFrom.value);
    ui.entriesFilters.to = utils.toISODate(dom.entriesTo.value);
    ui.entriesFilters.type = dom.entriesType.value;
    ui.entriesFilters.category = dom.entriesCategory.value;
    ui.entriesFilters.tags = dom.entriesTags.value;
    ui.entriesFilters.text = dom.entriesSearch.value;
    requestRender("entries");
  }

  function onEntriesSortClick(event) {
    const key = event.currentTarget.dataset.sortKey;
    if (!key) {
      return;
    }

    if (ui.entriesSort.key === key) {
      ui.entriesSort.direction = ui.entriesSort.direction === "asc" ? "desc" : "asc";
    } else {
      ui.entriesSort.key = key;
      ui.entriesSort.direction = "desc";
    }

    requestRender("entries");
  }

  function onReportApply() {
    const from = utils.toISODate(dom.reportFrom.value);
    const to = utils.toISODate(dom.reportTo.value);

    if (from && to && utils.compareISODate(from, to) > 0) {
      showToast("Periodo invalido no relatorio.", "error");
      return;
    }

    ui.reportRange.from = from;
    ui.reportRange.to = to;
    requestRender("reports");
  }

  function onEntryRecurringToggle() {
    dom.entryPeriodicity.disabled = !dom.entryRecurring.checked;
  }

  function onEntryTypeChange() {
    renderEntryCategoryOptions(dom.entryType.value);
  }

  function onEntryFormSubmit(event) {
    event.preventDefault();
    dom.entryFormError.textContent = "";

    const id = Number(dom.entryId.value || 0);
    const payload = readEntryForm();

    if (!payload) {
      return;
    }

    if (id > 0) {
      const updated = updateEntry(id, payload);
      if (!updated) {
        dom.entryFormError.textContent = "Lancamento nao encontrado.";
        return;
      }
      recalculateAndRender(["entries", "dashboard", "reports"], "Lancamento atualizado.", "success");
    } else {
      addEntry(payload);
      recalculateAndRender(["entries", "dashboard", "reports"], "Lancamento salvo.", "success");
    }

    closeModal("entry-modal");
  }

  function onPurchaseFormSubmit(event) {
    event.preventDefault();
    dom.purchaseFormError.textContent = "";

    const id = Number(dom.purchaseId.value || 0);
    const payload = readPurchaseForm();

    if (!payload) {
      return;
    }

    if (id > 0) {
      const updated = updatePurchase(id, payload);
      if (!updated) {
        dom.purchaseFormError.textContent = "Compra nao encontrada.";
        return;
      }
      recalculateAndRender(["purchases"], "Compra atualizada.", "success");
    } else {
      addPurchase(payload);
      recalculateAndRender(["purchases"], "Compra salva.", "success");
    }

    closeModal("purchase-modal");
  }

  function onStockFormSubmit(event) {
    event.preventDefault();
    dom.stockFormError.textContent = "";

    const id = Number(dom.stockId.value || 0);
    const payload = readStockForm();

    if (!payload) {
      return;
    }

    if (id > 0) {
      const updated = updateStock(id, payload);
      if (!updated) {
        dom.stockFormError.textContent = "Item de estoque nao encontrado.";
        return;
      }
      recalculateAndRender(["stock"], "Estoque atualizado.", "success");
    } else {
      addStock(payload);
      recalculateAndRender(["stock"], "Item de estoque salvo.", "success");
    }

    closeModal("stock-modal");
  }

  function onPartnerFormSubmit(event) {
    event.preventDefault();
    if (!dom.partnerFormError) {
      return;
    }
    dom.partnerFormError.textContent = "";

    const payload = readPartnerForm();
    if (!payload) {
      return;
    }

    const created = addPartner(payload);
    if (!created) {
      return;
    }

    dom.partnerForm.reset();
    recalculateAndRender(["partners"], "Socio adicionado.", "success");
  }

  function onReminderFormSubmit(event) {
    event.preventDefault();
    if (!dom.reminderTitle || !dom.reminderDate || !dom.reminderNotes) {
      return;
    }
    if (dom.reminderFormError) {
      dom.reminderFormError.textContent = "";
    }

    const title = utils.sanitizeText(dom.reminderTitle.value, 90);
    const date = utils.toISODate(dom.reminderDate.value);
    const notes = utils.sanitizeText(dom.reminderNotes.value, 160);

    if (!title || !date) {
      if (dom.reminderFormError) {
        dom.reminderFormError.textContent = "Preencha o lembrete e a data.";
      }
      return;
    }

    addReminder({ title, date, notes });
    if (dom.reminderForm) {
      dom.reminderForm.reset();
    }
    if (dom.reminderDate) {
      dom.reminderDate.value = utils.todayISO();
    }
    recalculateAndRender(["notifications"], "Lembrete criado com sucesso.", "success");
  }

  function onAssistantSubmit(event) {
    event.preventDefault();
    if (!dom.assistantInput) {
      return;
    }
    const message = utils.sanitizeText(dom.assistantInput.value, 300);
    if (!message) {
      return;
    }

    pushAssistantMessage("user", message);
    const reply = buildAssistantReply(message);
    pushAssistantMessage("assistant", reply);

    dom.assistantForm.reset();
    saveState();
    requestRender("assistant");
  }

  function onClearAssistantChat() {
    if (!window.confirm("Limpar a conversa do Auxiliar?")) {
      return;
    }

    state.assistantChat = [];
    ensureAssistantBootstrap();
    saveState();
    requestRender("assistant");
    showToast("Conversa reiniciada.", "warn");
  }

  function onMarkAllRead() {
    for (let i = 0; i < state.notifications.length; i += 1) {
      state.notifications[i].read = true;
    }
    recalculateAndRender(["notifications"], "Alertas marcados como lidos.", "success");
  }

  function onClearSilencedAlerts() {
    state.settings.silencedAlertTypes = [];
    generateNotifications();
    saveState();
    requestRender("notifications");
    requestRender("settings");
    requestRender("shell");
    showToast("Alertas silenciados foram reativados.", "success");
  }

  function onSaveSettings() {
    state.settings.recurringReminderDays = utils.clamp(utils.toNumber(dom.cfgRecurringDays.value, 7), 1, 30);
    state.settings.pendingPurchaseDays = utils.clamp(utils.toNumber(dom.cfgPendingDays.value, 8), 1, 60);
    state.settings.outlierPercent = utils.clamp(utils.toNumber(dom.cfgOutlierPercent.value, 30), 5, 100);
    state.settings.suggestionWindowDays = utils.clamp(utils.toNumber(dom.cfgSuggestionWindow.value, 30), 7, 120);
    state.settings.autoExpenseOnPurchase = Boolean(dom.cfgAutoExpense.checked);

    recalculateAndRender(["settings", "notifications", "purchases", "dashboard", "reports"], "Configuracoes salvas.", "success");
  }
  function onLoadSampleData() {
    if (!window.confirm("Carregar dados de exemplo? Isso adiciona registros de teste.")) {
      return;
    }

    const today = utils.todayISO();

    addEntry({
      type: "income",
      date: utils.addDays(today, -4),
      value: 3600,
      category: "Venda de leite",
      source: "Laticinio Vale Verde",
      paymentMethod: "Pix",
      recurringEnabled: false,
      periodicity: "monthly",
      notes: "Pagamento semanal do leite",
      tags: ["leite", "gado"]
    });

    addEntry({
      type: "income",
      date: utils.addDays(today, -17),
      value: 12400,
      category: "Venda de gado",
      source: "Feira regional",
      paymentMethod: "Boleto",
      recurringEnabled: false,
      periodicity: "monthly",
      notes: "Venda de 4 animais",
      tags: ["gado"]
    });

    addEntry({
      type: "expense",
      date: utils.addDays(today, -3),
      value: 1380,
      category: "Racao",
      source: "Fornecedor Boa Safra",
      paymentMethod: "Pix",
      recurringEnabled: false,
      periodicity: "monthly",
      notes: "Compra de suplemento para o lote 3",
      tags: ["racao", "gado"]
    });

    addEntry({
      type: "expense",
      date: utils.addDays(today, -11),
      value: 890,
      category: "Combustivel",
      source: "Posto Central",
      paymentMethod: "Cartao",
      recurringEnabled: true,
      periodicity: "monthly",
      notes: "Abastecimento de tratores",
      tags: ["trator", "combustivel"]
    });

    addEntry({
      type: "expense",
      date: utils.addDays(today, -35),
      value: 640,
      category: "Manutencao",
      source: "Mecanica Rural Rocha",
      paymentMethod: "Dinheiro",
      recurringEnabled: false,
      periodicity: "monthly",
      notes: "Troca de pecas",
      tags: ["trator"]
    });

    addPurchase({
      name: "Sal mineral",
      quantity: 10,
      unit: "saco",
      priority: "alta",
      category: "Racao",
      estimatedCost: 920,
      supplier: "Boa Safra",
      desiredDate: utils.addDays(today, 3),
      status: "pending",
      createExpenseOnBuy: true
    });

    addPurchase({
      name: "Oleo diesel",
      quantity: 600,
      unit: "litro",
      priority: "media",
      category: "Combustivel",
      estimatedCost: 3540,
      supplier: "Distribuidora Norte",
      desiredDate: utils.addDays(today, 5),
      status: "pending",
      createExpenseOnBuy: false
    });

    addStock({
      name: "Milho triturado",
      quantity: 140,
      unit: "kg",
      min: 120,
      avgCost: 1.7,
      location: "Deposito principal"
    });

    addStock({
      name: "Vacina A",
      quantity: 18,
      unit: "dose",
      min: 25,
      avgCost: 12.2,
      location: "Sala fria"
    });

    addStock({
      name: "Graxa",
      quantity: 4,
      unit: "lata",
      min: 3,
      avgCost: 32,
      location: "Oficina"
    });

    if (!state.partners.length) {
      addPartner({
        name: "Joao Samambaia",
        amount: 1800,
        paid: false
      });
      addPartner({
        name: "Maria Samambaia",
        amount: 1200,
        paid: true,
        paidValue: 1200,
        paidAt: new Date().toISOString()
      });
    }

    addReminder({
      title: "Levar adubo para talhao 2",
      date: utils.addDays(today, 1),
      notes: "Conferir pulverizador antes de sair"
    });

    recalculateAndRender([
      "entries",
      "dashboard",
      "reports",
      "purchases",
      "stock",
      "notifications",
      "assistant",
      "partners",
      "settings"
    ], "Dados de exemplo carregados.", "success");
  }

  function onClearData() {
    if (!window.confirm("Deseja limpar todos os dados da fazenda?")) {
      return;
    }

    state.categories = {
      expense: DEFAULT_CATEGORIES.expense.slice(),
      income: DEFAULT_CATEGORIES.income.slice()
    };
    state.entries = [];
    state.stock = [];
    state.purchases = [];
    state.notifications = [];
    state.reminders = [];
    state.assistantChat = [];
    state.partners = [];
    ensureAssistantBootstrap();

    recalculateAndRender([
      "entries",
      "dashboard",
      "reports",
      "purchases",
      "stock",
      "notifications",
      "assistant",
      "partners",
      "settings"
    ], "Dados da fazenda foram limpos.", "warn");
  }

  function onExportJson() {
    const payload = {
      version: state.version,
      user: state.user,
      settings: state.settings,
      categories: state.categories,
      entries: state.entries,
      stock: state.stock,
      purchases: state.purchases,
      reminders: state.reminders,
      notifications: state.notifications,
      assistantChat: state.assistantChat,
      partners: state.partners,
      lastId: state.lastId,
      exportedAt: new Date().toISOString()
    };

    utils.createDownload(`samambaia-export-${utils.todayISO()}.json`, JSON.stringify(payload, null, 2));
    showToast("Exportacao concluida.", "success");
  }

  async function onImportJson(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }

    try {
      const text = await utils.readFileText(file);
      const parsed = JSON.parse(text);
      const imported = normalizeState(parsed);
      const mode = dom.importReplaceAll.value;

      if (mode === "replace") {
        state = imported;
        state.user = {
          id: session.userId,
          name: utils.sanitizeText(session.name || state.user.name || "Administrador", 60),
          email: utils.sanitizeText(session.email || state.user.email || "", 120)
        };
      } else {
        mergeImportedState(imported);
      }

      ensureAssistantBootstrap();

      recalculateAndRender([
        "entries",
        "dashboard",
        "reports",
        "purchases",
        "stock",
        "notifications",
        "assistant",
        "partners",
        "settings"
      ], mode === "replace" ? "Importacao aplicada com substituicao." : "Importacao aplicada com mesclagem.", "success");
    } catch (_error) {
      showToast("Arquivo JSON invalido para importacao.", "error");
    } finally {
      dom.importJsonInput.value = "";
    }
  }

  function mergeImportedState(imported) {
    const categoryExpense = new Set(state.categories.expense);
    const categoryIncome = new Set(state.categories.income);

    for (let i = 0; i < imported.categories.expense.length; i += 1) {
      categoryExpense.add(imported.categories.expense[i]);
    }
    for (let i = 0; i < imported.categories.income.length; i += 1) {
      categoryIncome.add(imported.categories.income[i]);
    }

    state.categories.expense = Array.from(categoryExpense);
    state.categories.income = Array.from(categoryIncome);

    for (let i = 0; i < imported.entries.length; i += 1) {
      const entry = imported.entries[i];
      entry.id = nextId();
      entry.generatedFrom = null;
      state.entries.push(entry);
    }

    for (let i = 0; i < imported.stock.length; i += 1) {
      const item = imported.stock[i];
      item.id = nextId();
      state.stock.push(item);
    }

    for (let i = 0; i < imported.purchases.length; i += 1) {
      const purchase = imported.purchases[i];
      purchase.id = nextId();
      state.purchases.push(purchase);
    }

    for (let i = 0; i < imported.reminders.length; i += 1) {
      const reminder = imported.reminders[i];
      reminder.id = nextId();
      state.reminders.push(reminder);
    }

    for (let i = 0; i < imported.assistantChat.length; i += 1) {
      const message = imported.assistantChat[i];
      message.id = nextId();
      state.assistantChat.push(message);
    }

    for (let i = 0; i < imported.partners.length; i += 1) {
      const partner = imported.partners[i];
      partner.id = nextId();
      state.partners.push(partner);
    }

    const silencedSet = new Set(state.settings.silencedAlertTypes);
    for (let i = 0; i < imported.settings.silencedAlertTypes.length; i += 1) {
      silencedSet.add(imported.settings.silencedAlertTypes[i]);
    }
    state.settings.silencedAlertTypes = Array.from(silencedSet);
  }

  function setView(view) {
    ui.currentView = view;

    for (let i = 0; i < dom.views.length; i += 1) {
      dom.views[i].classList.toggle("active", dom.views[i].dataset.view === view);
    }

    for (let i = 0; i < dom.navButtons.length; i += 1) {
      dom.navButtons[i].classList.toggle("active", dom.navButtons[i].dataset.view === view);
    }

    if (dom.mobileViewTitle) {
      const mapping = {
        dashboard: "Dashboard",
        entries: "Lancamentos",
        purchases: "Compras",
        stock: "Estoque",
        notifications: "Alertas",
        partners: "Socios",
        assistant: "Auxiliar",
        reports: "Relatorios",
        settings: "Configuracoes"
      };
      dom.mobileViewTitle.textContent = mapping[view] || "Painel";
    }

    requestRender(view);
  }

  function requestRenderAll() {
    requestRender("shell");
    requestRender("dashboard");
    requestRender("entries");
    requestRender("purchases");
    requestRender("stock");
    requestRender("notifications");
    requestRender("partners");
    requestRender("assistant");
    requestRender("reports");
    requestRender("settings");
  }

  function requestRender(section) {
    renderQueue.add(section);
    if (renderFrame) {
      return;
    }
    renderFrame = window.requestAnimationFrame(flushRender);
  }

  function flushRender() {
    renderFrame = 0;
    const queue = Array.from(renderQueue);
    renderQueue.clear();

    for (let i = 0; i < queue.length; i += 1) {
      const section = queue[i];
      if (section === "shell") {
        renderShell();
      } else if (section === "dashboard") {
        renderDashboard();
      } else if (section === "entries") {
        renderEntries();
      } else if (section === "purchases") {
        renderPurchases();
      } else if (section === "stock") {
        renderStock();
      } else if (section === "notifications") {
        renderNotifications();
      } else if (section === "partners") {
        renderPartners();
      } else if (section === "assistant") {
        renderAssistant();
      } else if (section === "reports") {
        renderReports();
      } else if (section === "settings") {
        renderSettings();
      }
    }
  }

  function renderShell() {
    const unread = state.notifications.filter((item) => !item.read).length;
    dom.navNotificationPill.textContent = String(unread);

    if (dom.userName && state.user) {
      dom.userName.textContent = state.user.name;
      dom.userEmail.textContent = state.user.email;
    }
  }

  function renderDashboard() {
    const range = {
      from: utils.toISODate(ui.dashboardRange.from),
      to: utils.toISODate(ui.dashboardRange.to)
    };
    const monthRange = utils.currentMonthRange();

    const selectedKpis = computeKpis(range);
    const monthKpis = computeKpis(monthRange);

    dom.kpiExpense.textContent = utils.formatCurrency(selectedKpis.expense);
    dom.kpiIncome.textContent = utils.formatCurrency(selectedKpis.income);
    dom.kpiProfit.textContent = utils.formatCurrency(selectedKpis.profit);
    dom.kpiMargin.textContent = utils.formatPercent(selectedKpis.margin);

    dom.kpiExpenseMeta.textContent = `Mes atual: ${utils.formatCurrency(monthKpis.expense)}`;
    dom.kpiIncomeMeta.textContent = `Mes atual: ${utils.formatCurrency(monthKpis.income)}`;
    dom.kpiProfitMeta.textContent = `Mes atual: ${utils.formatCurrency(monthKpis.profit)}`;
    dom.kpiMarginMeta.textContent = `Mes atual: ${utils.formatPercent(monthKpis.margin)}`;

    renderRankingList(
      dom.topExpenseCategories,
      selectedKpis.topExpenseCategories,
      (item) => `${item.key} - ${utils.formatCurrency(item.value)}`
    );

    renderRankingList(
      dom.topProfitSources,
      selectedKpis.topProfitSources,
      (item) => `${item.key} - ${utils.formatCurrency(item.value)}`
    );

    renderQuickGuide(selectedKpis);
    renderScenarioOutcome(selectedKpis, range);
    drawProfitChart(getMonthlyProfitSeries(ui.dashboardMonths || 6));
    drawExpenseCategoryChart(selectedKpis.expenseByCategory);
  }

  function renderEntries() {
    const filtered = getFilteredEntries();

    const fragment = document.createDocumentFragment();

    for (let i = 0; i < filtered.length; i += 1) {
      fragment.appendChild(createEntryRow(filtered[i]));
    }

    dom.entriesBody.replaceChildren(fragment);
    dom.entriesEmpty.classList.toggle("hidden", filtered.length > 0);

    renderSpendingRanking(filtered);
    renderEntryCategoryOptions(dom.entryType.value || "expense");
  }

  function renderPurchases() {
    const filtered = getFilteredPurchases();
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < filtered.length; i += 1) {
      fragment.appendChild(createPurchaseRow(filtered[i]));
    }

    dom.purchasesBody.replaceChildren(fragment);
    dom.purchasesEmpty.classList.toggle("hidden", filtered.length > 0);

    renderPurchaseSuggestions();
    renderPurchasesSummary();
  }

  function renderStock() {
    const filtered = getFilteredStock();
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < filtered.length; i += 1) {
      fragment.appendChild(createStockRow(filtered[i]));
    }

    dom.stockBody.replaceChildren(fragment);
    dom.stockEmpty.classList.toggle("hidden", filtered.length > 0);
  }
  function renderNotifications() {
    const notifications = state.notifications.slice().sort((a, b) => {
      if (a.read !== b.read) {
        return a.read ? 1 : -1;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < notifications.length; i += 1) {
      fragment.appendChild(createNotificationCard(notifications[i]));
    }

    dom.notificationsList.replaceChildren(fragment);
    dom.notificationsEmpty.classList.toggle("hidden", notifications.length > 0);
    renderReminders();
  }

  function renderPartners() {
    if (!dom.partnersList || !dom.partnersEmpty || !dom.partnersSummary) {
      return;
    }

    const partners = state.partners.slice().sort((a, b) => a.name.localeCompare(b.name));
    const totalAmount = utils.sumBy(partners, (item) => item.amount || 0);
    const totalPaid = utils.sumBy(partners, (item) => (item.paid ? (item.paidValue || item.amount || 0) : 0));
    const pendingAmount = Math.max(0, totalAmount - totalPaid);

    const summaryFragment = document.createDocumentFragment();
    const summaryRows = [
      { title: "Socios cadastrados", text: `${partners.length}` },
      { title: "Total de valores", text: utils.formatCurrency(totalAmount) },
      { title: "Total pago", text: utils.formatCurrency(totalPaid) },
      { title: "Total pendente", text: utils.formatCurrency(pendingAmount) }
    ];
    for (let i = 0; i < summaryRows.length; i += 1) {
      const row = utils.createNode("article", "list-item");
      const left = document.createElement("div");
      left.append(
        utils.createNode("strong", "", summaryRows[i].title),
        utils.createNode("p", "", summaryRows[i].text)
      );
      row.appendChild(left);
      summaryFragment.appendChild(row);
    }
    dom.partnersSummary.replaceChildren(summaryFragment);

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < partners.length; i += 1) {
      const partner = partners[i];
      const amountInputId = `partner-amount-${partner.id}`;
      const paidAmount = partner.paidValue || partner.amount || 0;
      const paidDate = partner.paidAt ? utils.formatDate(utils.toISODate(partner.paidAt)) : "";
      const statusText = partner.paid
        ? `Pago: ${utils.formatCurrency(paidAmount)}${paidDate ? ` em ${paidDate}` : ""}`
        : `Pendente: ${utils.formatCurrency(partner.amount || 0)}`;

      const item = utils.createNode("article", "list-item");
      const left = document.createElement("div");
      left.append(
        utils.createNode("strong", "", partner.name),
        utils.createNode("p", "", statusText)
      );

      const actions = utils.createNode("div", "notification-actions");
      const amountInput = document.createElement("input");
      amountInput.id = amountInputId;
      amountInput.className = "partner-amount-input";
      amountInput.type = "number";
      amountInput.min = "0";
      amountInput.step = "0.01";
      amountInput.value = partner.amount > 0 ? String(partner.amount) : "";
      amountInput.placeholder = "Valor";
      amountInput.setAttribute("aria-label", `Valor do socio ${partner.name}`);
      actions.appendChild(amountInput);

      const saveBtn = createActionButton("Salvar valor", "partner-save-amount", partner.id, "btn-secondary");
      saveBtn.dataset.inputId = amountInputId;
      actions.appendChild(saveBtn);

      const paidBtn = createActionButton(
        partner.paid ? "Desmarcar pago" : "Marcar pago",
        "partner-toggle-paid",
        partner.id,
        partner.paid ? "btn-warning" : "btn-primary"
      );
      paidBtn.dataset.inputId = amountInputId;
      actions.appendChild(paidBtn);

      actions.appendChild(createActionButton("Excluir", "partner-delete", partner.id, "btn-danger"));
      item.append(left, actions);
      fragment.appendChild(item);
    }

    dom.partnersList.replaceChildren(fragment);
    dom.partnersEmpty.classList.toggle("hidden", partners.length > 0);
  }

  function renderAssistant() {
    if (!dom.assistantChatLog || !dom.assistantEmpty) {
      return;
    }

    const messages = state.assistantChat.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < messages.length; i += 1) {
      const message = messages[i];
      const bubble = utils.createNode("article", `chat-bubble ${message.role}`);
      if (message.role === "assistant") {
        const structured = parseAssistantValidationPayload(message.text);
        if (structured) {
          bubble.appendChild(createAssistantValidationCard(structured));
        } else {
          bubble.appendChild(utils.createNode("p", "", message.text));
        }
      } else {
        bubble.appendChild(utils.createNode("p", "", message.text));
      }
      bubble.appendChild(
        utils.createNode(
          "div",
          "chat-meta",
          `${message.role === "assistant" ? "Auxiliar" : "Voce"} | ${new Date(message.createdAt).toLocaleString("pt-BR")}`
        )
      );
      fragment.appendChild(bubble);
    }

    dom.assistantChatLog.replaceChildren(fragment);
    dom.assistantEmpty.classList.toggle("hidden", messages.length > 0);

    if (messages.length > 0) {
      dom.assistantChatLog.scrollTop = dom.assistantChatLog.scrollHeight;
    }
  }

  function parseAssistantValidationPayload(text) {
    const raw = typeof text === "string" ? text.trim() : "";
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (!raw || start < 0 || end <= start) {
      return null;
    }

    const candidate = raw.slice(start, end + 1);

    let parsed = null;
    try {
      parsed = JSON.parse(candidate);
    } catch (_error) {
      return null;
    }

    if (!parsed || typeof parsed !== "object") {
      return null;
    }

    if (
      !Object.prototype.hasOwnProperty.call(parsed, "approved") &&
      !Array.isArray(parsed.findings) &&
      !Array.isArray(parsed.checklist)
    ) {
      return null;
    }

    const findings = Array.isArray(parsed.findings) ? parsed.findings : [];
    const checklist = Array.isArray(parsed.checklist) ? parsed.checklist : [];

    return {
      approved: Boolean(parsed.approved),
      findings: findings
        .map((item) => ({
          severity: utils.normalizeText(item && item.severity ? item.severity : "warn"),
          message: utils.sanitizeText(item && item.message ? item.message : "", 140)
        }))
        .filter((item) => item.message),
      checklist: checklist
        .map((item) => ({
          label: utils.sanitizeText(item && item.label ? item.label : "", 60),
          ok: Boolean(item && item.ok)
        }))
        .filter((item) => item.label)
    };
  }

  function createAssistantValidationCard(payload) {
    const summary = computeValidationSummary(payload);
    const card = utils.createNode("section", "assistant-analysis");
    if (summary.success >= 70) {
      card.classList.add("tone-good");
    } else if (summary.success >= 45) {
      card.classList.add("tone-mid");
    } else {
      card.classList.add("tone-bad");
    }

    const head = utils.createNode("div", "assistant-analysis-head");
    head.append(
      utils.createNode("strong", "", "Resultado visual"),
      utils.createNode("span", "tag", summary.approved ? "Aprovado" : "Revisar")
    );

    const main = utils.createNode("div", "assistant-analysis-main");
    const kpis = utils.createNode("div", "assistant-analysis-kpis");
    kpis.append(
      utils.createNode("p", "", `Chance de dar certo: ${summary.success}%`),
      utils.createNode("p", "", `Risco estimado: ${summary.risk}%`),
      utils.createNode("p", "", `Confianca: ${summary.confidence}%`),
      utils.createNode("p", "", summary.tip)
    );
    main.append(kpis);

    const list = utils.createNode("div", "assistant-analysis-vars");
    for (let i = 0; i < summary.variables.length; i += 1) {
      const item = summary.variables[i];
      const row = utils.createNode("article", `assistant-analysis-var ${item.impact >= 0 ? "good" : "bad"}`);
      row.append(
        utils.createNode("strong", "", item.title),
        utils.createNode("p", "", item.detail)
      );
      list.appendChild(row);
    }

    card.append(head, main, list);
    return card;
  }

  function computeValidationSummary(payload) {
    const findings = payload.findings || [];
    const checklist = payload.checklist || [];
    const okCount = checklist.filter((item) => item.ok).length;
    const errorCount = findings.filter((item) => item.severity.includes("error")).length;
    const warnCount = findings.filter((item) => item.severity.includes("warn")).length;

    const checklistBase = checklist.length > 0 ? (okCount / checklist.length) * 100 : payload.approved ? 78 : 52;

    let success = checklistBase;
    success += payload.approved ? 8 : -8;
    success -= errorCount * 16;
    success -= warnCount * 7;
    success = utils.clamp(Math.round(success), 5, 95);

    const risk = 100 - success;
    const confidence = utils.clamp(Math.round(42 + checklist.length * 7 + findings.length * 5), 32, 96);

    const variables = [
      {
        title: "Checklist atendido",
        detail: `${okCount}/${checklist.length || 0} item(ns) concluido(s).`,
        impact: checklist.length > 0 ? Math.round((okCount / checklist.length) * 10) - 5 : 0
      },
      {
        title: "Falhas criticas",
        detail: `${errorCount} erro(s) critico(s) encontrado(s).`,
        impact: -errorCount * 4
      },
      {
        title: "Pontos de atencao",
        detail: `${warnCount} alerta(s) pendente(s).`,
        impact: -warnCount * 2
      },
      {
        title: "Status final",
        detail: payload.approved ? "Validacao aprovada." : "Validacao exige ajustes.",
        impact: payload.approved ? 5 : -5
      }
    ];

    let tip = "Ajuste os pontos de atencao para reduzir risco.";
    if (success >= 75) {
      tip = "Cenario positivo. Mantenha o padrao atual e monitore novos alertas.";
    } else if (success < 45) {
      tip = "Risco alto. Resolva erros criticos antes de prosseguir.";
    }

    return {
      approved: payload.approved,
      success,
      risk,
      confidence,
      tip,
      variables
    };
  }

  function renderReports() {
    const range = {
      from: utils.toISODate(ui.reportRange.from),
      to: utils.toISODate(ui.reportRange.to)
    };

    const report = buildReport(range);
    const previousRange = utils.previousRange(range.from || utils.currentMonthRange().from, range.to || utils.currentMonthRange().to);
    const previousReport = buildReport(previousRange);

    dom.reportIncome.textContent = utils.formatCurrency(report.income);
    dom.reportExpense.textContent = utils.formatCurrency(report.expense);
    dom.reportProfit.textContent = utils.formatCurrency(report.profit);

    const trend = calculateTrend(report.profit, previousReport.profit);
    dom.reportTrend.textContent = utils.formatPercent(trend);

    renderRankingList(dom.reportIncomeCategory, report.incomeByCategory, (item) => `${item.key} - ${utils.formatCurrency(item.value)}`);
    renderRankingList(dom.reportExpenseCategory, report.expenseByCategory, (item) => `${item.key} - ${utils.formatCurrency(item.value)}`);
    renderRankingList(dom.reportProfitSource, report.profitBySource, (item) => `${item.key} - ${utils.formatCurrency(item.value)}`);

    renderInsights(report, trend);
  }

  function renderSettings() {
    dom.cfgRecurringDays.value = String(state.settings.recurringReminderDays);
    dom.cfgPendingDays.value = String(state.settings.pendingPurchaseDays);
    dom.cfgOutlierPercent.value = String(state.settings.outlierPercent);
    dom.cfgSuggestionWindow.value = String(state.settings.suggestionWindowDays);
    dom.cfgAutoExpense.checked = Boolean(state.settings.autoExpenseOnPurchase);

    const fragment = document.createDocumentFragment();
    const list = state.settings.silencedAlertTypes;

    if (!list.length) {
      const empty = utils.createNode("span", "tag", "Nenhum tipo silenciado");
      fragment.appendChild(empty);
    } else {
      for (let i = 0; i < list.length; i += 1) {
        const type = list[i];
        const button = utils.createNode("button", "btn btn-ghost btn-sm", `${ALERT_TYPE_LABEL[type] || type} x`);
        button.type = "button";
        button.dataset.action = "unsilence-type";
        button.dataset.type = type;
        fragment.appendChild(button);
      }
    }

    dom.silencedTypes.replaceChildren(fragment);
  }

  function renderEntryCategoryOptions(type) {
    const values = type === "income" ? state.categories.income : state.categories.expense;
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < values.length; i += 1) {
      const option = document.createElement("option");
      option.value = values[i];
      fragment.appendChild(option);
    }

    dom.entryCategoryOptions.replaceChildren(fragment);
  }

  function renderRankingList(container, list, lineFormatter) {
    const fragment = document.createDocumentFragment();

    if (!list || !list.length) {
      const empty = utils.createNode("div", "state-empty", "Sem dados suficientes no periodo.");
      fragment.appendChild(empty);
      container.replaceChildren(fragment);
      return;
    }

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const row = utils.createNode("article", "list-item");
      const left = document.createElement("div");
      const title = utils.createNode("strong", "", `${i + 1}. ${item.key}`);
      const info = utils.createNode("p", "", lineFormatter(item));

      left.append(title, info);
      row.appendChild(left);
      fragment.appendChild(row);
    }

    container.replaceChildren(fragment);
  }

  function renderQuickGuide(kpis) {
    if (!dom.dashboardGuideList) {
      return;
    }

    const items = [
      "1. Lance receitas e despesas pelos botoes rapidos (+ Despesa / + Receita).",
      "2. Veja no painel onde voce mais gasta e o lucro do periodo.",
      "3. Cadastre compras e estoque para receber alertas automaticos.",
      `4. Lucro atual no periodo: ${utils.formatCurrency(kpis.profit)}.`,
      "5. Abra o Tutorial rapido na barra lateral para ver o passo a passo completo."
    ];

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < items.length; i += 1) {
      const row = utils.createNode("article", "list-item");
      const text = utils.createNode("p", "", items[i]);
      row.appendChild(text);
      fragment.appendChild(row);
    }

    dom.dashboardGuideList.replaceChildren(fragment);
  }

  function renderScenarioOutcome(kpis, range) {
    if (
      !dom.scenarioStatusText ||
      !dom.scenarioResultText ||
      !dom.scenarioActionText ||
      !dom.scenarioSteps
    ) {
      return;
    }

    const outcome = computeScenarioOutcome(kpis, range);
    dom.scenarioStatusText.textContent = outcome.status;
    dom.scenarioResultText.textContent = outcome.resultText;
    dom.scenarioActionText.textContent = outcome.actionText;

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < outcome.steps.length; i += 1) {
      const step = outcome.steps[i];
      const item = utils.createNode("article", `list-item scenario-step ${step.tone}`);
      const left = document.createElement("div");
      left.append(
        utils.createNode("strong", "", step.title),
        utils.createNode("p", "", step.detail)
      );
      item.appendChild(left);
      fragment.appendChild(item);
    }
    dom.scenarioSteps.replaceChildren(fragment);
  }

  function computeScenarioOutcome(kpis, range) {
    const today = utils.todayISO();
    const periodEntries = filterEntriesByRange(state.entries, range);
    const lowStockCount = state.stock.filter((item) => item.quantity <= item.min).length;
    const unreadAlerts = state.notifications.filter((item) => !item.read).length;

    let pendingLateCount = 0;
    for (let i = 0; i < state.purchases.length; i += 1) {
      const purchase = state.purchases[i];
      if (purchase.status !== "pending") {
        continue;
      }
      const created = utils.toISODate(purchase.createdAt) || today;
      if (utils.diffDays(created, today) >= state.settings.pendingPurchaseDays) {
        pendingLateCount += 1;
      }
    }

    let status = "Boa";
    let actionText = "Continue registrando as movimentacoes e mantendo o controle semanal.";

    if (kpis.profit < 0 || kpis.margin < 0) {
      status = "Critica";
      actionText = "Priorize corte de custos e aumento de receita nas proximas 2 semanas.";
    } else if (kpis.margin < 10 || lowStockCount > 0 || pendingLateCount > 0 || unreadAlerts > 0) {
      status = "Atencao";
      actionText = "Resolva os alertas pendentes e acompanhe o caixa diariamente.";
    }

    const steps = [];
    steps.push({
      tone: kpis.profit >= 0 ? "good" : "bad",
      title: "Financeiro",
      detail: `${kpis.profit >= 0 ? "Lucro" : "Prejuizo"} de ${utils.formatCurrency(kpis.profit)} no periodo.`
    });
    steps.push({
      tone: periodEntries.length >= 1 ? "good" : "bad",
      title: "Base de calculo",
      detail: `${periodEntries.length} lancamento(s) registrado(s) no periodo selecionado.`
    });
    steps.push({
      tone: lowStockCount > 0 ? "bad" : "good",
      title: "Estoque",
      detail: lowStockCount > 0 ? `${lowStockCount} item(ns) abaixo do minimo.` : "Sem itens abaixo do minimo."
    });
    steps.push({
      tone: pendingLateCount > 0 ? "bad" : "good",
      title: "Compras pendentes",
      detail: pendingLateCount > 0
        ? `${pendingLateCount} compra(s) antiga(s) pendente(s).`
        : "Sem compras antigas pendentes."
    });
    steps.push({
      tone: unreadAlerts > 0 ? "bad" : "good",
      title: "Alertas",
      detail: unreadAlerts > 0 ? `${unreadAlerts} alerta(s) nao lido(s).` : "Nenhum alerta pendente."
    });

    return {
      status,
      resultText: kpis.profit >= 0 ? `Lucro: ${utils.formatCurrency(kpis.profit)}` : `Prejuizo: ${utils.formatCurrency(kpis.profit)}`,
      actionText,
      steps
    };
  }

  function renderReminders() {
    if (!dom.remindersList) {
      return;
    }

    const reminders = state.reminders.slice().sort((a, b) => a.date.localeCompare(b.date));
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < reminders.length; i += 1) {
      const reminder = reminders[i];
      const item = utils.createNode("article", `list-item reminder-item ${reminder.done ? "done" : ""}`.trim());
      const content = document.createElement("div");
      const title = utils.createNode("strong", "", reminder.title);
      const noteText = reminder.notes
        ? `${utils.formatDate(reminder.date)} | ${reminder.notes}`
        : `${utils.formatDate(reminder.date)}`;
      const note = utils.createNode("p", "", noteText);
      content.append(title, note);

      const actions = utils.createNode("div", "notification-actions");
      actions.appendChild(
        createActionButton(reminder.done ? "Reabrir" : "Concluir", "reminder-toggle", reminder.id, reminder.done ? "btn-ghost" : "btn-secondary")
      );
      actions.appendChild(createActionButton("Excluir", "reminder-delete", reminder.id, "btn-danger"));

      item.append(content, actions);
      fragment.appendChild(item);
    }

    dom.remindersList.replaceChildren(fragment);
    dom.remindersEmpty.classList.toggle("hidden", reminders.length > 0);
  }

  function renderTutorialStep() {
    const index = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, ui.tutorialStepIndex));
    const step = TUTORIAL_STEPS[index];
    ui.tutorialStepIndex = index;

    if (
      !dom.tutorialStepTitle ||
      !dom.tutorialStepText ||
      !dom.tutorialProgress ||
      !dom.tutorialPrevBtn ||
      !dom.tutorialNextBtn
    ) {
      return;
    }

    dom.tutorialStepTitle.textContent = step.title;
    dom.tutorialStepText.textContent = step.text;
    dom.tutorialProgress.textContent = `Passo ${index + 1} de ${TUTORIAL_STEPS.length}`;
    dom.tutorialPrevBtn.disabled = index === 0;
    dom.tutorialNextBtn.textContent = index === TUTORIAL_STEPS.length - 1 ? "Concluir" : "Proximo";
  }

  function renderSpendingRanking(entries) {
    const expenses = entries.filter((entry) => entry.type === "expense");
    const total = utils.sumBy(expenses, (entry) => entry.value);
    const bySource = utils.groupSum(expenses, (entry) => entry.source || "Sem origem", (entry) => entry.value);
    const sorted = utils.mapToSortedArray(bySource).slice(0, 5);

    const fragment = document.createDocumentFragment();
    if (!sorted.length) {
      fragment.appendChild(utils.createNode("div", "state-empty", "Sem despesas filtradas para ranking."));
      dom.spendingRanking.replaceChildren(fragment);
      return;
    }

    for (let i = 0; i < sorted.length; i += 1) {
      const current = sorted[i];
      const percentage = total > 0 ? (current.value / total) * 100 : 0;
      const row = utils.createNode("article", "list-item");
      const left = document.createElement("div");
      const title = utils.createNode("strong", "", `${i + 1}. ${current.key}`);
      const text = utils.createNode("p", "", `${utils.formatCurrency(current.value)} (${utils.formatPercent(percentage)})`);
      left.append(title, text);
      row.appendChild(left);
      fragment.appendChild(row);
    }

    dom.spendingRanking.replaceChildren(fragment);
  }

  function renderPurchaseSuggestions() {
    const suggestions = buildPurchaseSuggestions();
    const fragment = document.createDocumentFragment();

    if (!suggestions.length) {
      fragment.appendChild(utils.createNode("div", "state-empty", "Sem sugestoes no momento."));
      dom.purchaseSuggestions.replaceChildren(fragment);
      return;
    }

    for (let i = 0; i < suggestions.length; i += 1) {
      const row = utils.createNode("article", "list-item");
      const left = document.createElement("div");
      const title = utils.createNode("strong", "", suggestions[i].title);
      const text = utils.createNode("p", "", suggestions[i].message);
      left.append(title, text);
      row.appendChild(left);
      fragment.appendChild(row);
    }

    dom.purchaseSuggestions.replaceChildren(fragment);
  }

  function renderPurchasesSummary() {
    const pending = state.purchases.filter((item) => item.status === "pending");
    const bought = state.purchases.filter((item) => item.status === "bought");
    const totalEstimated = utils.sumBy(pending, (item) => item.estimatedCost || 0);

    const list = [
      { title: "Pendentes", text: `${pending.length} item(ns)` },
      { title: "Comprados", text: `${bought.length} item(ns)` },
      { title: "Custo estimado pendente", text: utils.formatCurrency(totalEstimated) }
    ];

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < list.length; i += 1) {
      const row = utils.createNode("article", "list-item");
      const left = document.createElement("div");
      const title = utils.createNode("strong", "", list[i].title);
      const text = utils.createNode("p", "", list[i].text);
      left.append(title, text);
      row.appendChild(left);
      fragment.appendChild(row);
    }

    dom.purchasesSummary.replaceChildren(fragment);
  }

  function renderInsights(report, trend) {
    const fragment = document.createDocumentFragment();
    const insights = [];

    if (report.profitBySource[0]) {
      insights.push({
        title: "O que esta dando mais lucro?",
        text: `${report.profitBySource[0].key} com ${utils.formatCurrency(report.profitBySource[0].value)}.`
      });
    }

    if (report.expenseByCategory[0]) {
      insights.push({
        title: "Onde estou gastando mais?",
        text: `${report.expenseByCategory[0].key} com ${utils.formatCurrency(report.expenseByCategory[0].value)}.`
      });
    }

    insights.push({
      title: "Tendencia do lucro",
      text: `Comparado ao periodo anterior: ${utils.formatPercent(trend)}.`
    });

    for (let i = 0; i < insights.length; i += 1) {
      const item = utils.createNode("article", "list-item");
      const left = document.createElement("div");
      left.append(
        utils.createNode("strong", "", insights[i].title),
        utils.createNode("p", "", insights[i].text)
      );
      item.appendChild(left);
      fragment.appendChild(item);
    }

    dom.reportInsights.replaceChildren(fragment);
  }

  function drawProfitChart(series) {
    const setup = setupCanvas(dom.profitChart);
    if (!setup) {
      return;
    }

    const { ctx, width, height } = setup;
    const margins = { top: 18, right: 18, bottom: 38, left: 54 };

    if (!series.length) {
      drawCanvasMessage(ctx, width, height, "Sem dados para lucro por mes.");
      return;
    }

    const values = series.map((item) => item.value);
    let min = Math.min(0, ...values);
    let max = Math.max(0, ...values);

    if (min === max) {
      max += 1;
      min -= 1;
    }

    const chartWidth = width - margins.left - margins.right;
    const chartHeight = height - margins.top - margins.bottom;

    drawGrid(ctx, margins, chartWidth, chartHeight);

    const points = [];
    for (let i = 0; i < series.length; i += 1) {
      const ratioX = series.length === 1 ? 0.5 : i / (series.length - 1);
      const x = margins.left + ratioX * chartWidth;
      const ratioY = (series[i].value - min) / (max - min);
      const y = margins.top + chartHeight - ratioY * chartHeight;
      points.push({ x, y, value: series[i].value, label: series[i].label });
    }

    const zeroRatio = (0 - min) / (max - min);
    const zeroY = margins.top + chartHeight - zeroRatio * chartHeight;

    ctx.strokeStyle = "#8a5f2f";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(margins.left, zeroY);
    ctx.lineTo(margins.left + chartWidth, zeroY);
    ctx.stroke();

    ctx.strokeStyle = "#2f6c43";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 1) {
      if (i === 0) {
        ctx.moveTo(points[i].x, points[i].y);
      } else {
        ctx.lineTo(points[i].x, points[i].y);
      }
    }
    ctx.stroke();

    ctx.fillStyle = "#2f6c43";
    for (let i = 0; i < points.length; i += 1) {
      ctx.beginPath();
      ctx.arc(points[i].x, points[i].y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#415241";
    ctx.font = "12px Trebuchet MS";
    ctx.textAlign = "center";

    for (let i = 0; i < points.length; i += 1) {
      ctx.fillText(points[i].label, points[i].x, height - 14);
    }
  }

  function drawExpenseCategoryChart(byCategory) {
    const setup = setupCanvas(dom.expenseCategoryChart);
    if (!setup) {
      return;
    }

    const { ctx, width, height } = setup;
    const list = utils.mapToSortedArray(byCategory).slice(0, 6);

    if (!list.length) {
      drawCanvasMessage(ctx, width, height, "Sem despesas por categoria no periodo.");
      return;
    }

    const margins = { top: 20, right: 16, bottom: 24, left: 112 };
    const chartWidth = width - margins.left - margins.right;
    const chartHeight = height - margins.top - margins.bottom;
    const rowHeight = chartHeight / list.length;

    const max = list[0].value || 1;

    ctx.font = "12px Trebuchet MS";

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const ratio = item.value / max;
      const barWidth = Math.max(2, chartWidth * ratio);
      const y = margins.top + i * rowHeight + 4;

      ctx.fillStyle = "rgba(62, 107, 59, 0.18)";
      ctx.fillRect(margins.left, y, chartWidth, rowHeight - 10);

      ctx.fillStyle = "#3e6b3b";
      ctx.fillRect(margins.left, y, barWidth, rowHeight - 10);

      ctx.fillStyle = "#2a372a";
      ctx.textAlign = "right";
      ctx.fillText(item.key.slice(0, 16), margins.left - 8, y + (rowHeight - 10) / 2 + 4);

      ctx.textAlign = "left";
      ctx.fillText(utils.formatCurrency(item.value), margins.left + barWidth + 6, y + (rowHeight - 10) / 2 + 4);
    }
  }

  function setupCanvas(canvas) {
    if (!canvas) {
      return null;
    }

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(220, Math.floor(rect.width));
    const height = Math.max(180, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    const targetWidth = Math.floor(width * dpr);
    const targetHeight = Math.floor(height * dpr);

    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    return { ctx, width, height };
  }

  function drawGrid(ctx, margins, chartWidth, chartHeight) {
    ctx.strokeStyle = "rgba(88, 100, 88, 0.23)";
    ctx.lineWidth = 1;

    const steps = 4;
    for (let i = 0; i <= steps; i += 1) {
      const y = margins.top + (chartHeight / steps) * i;
      ctx.beginPath();
      ctx.moveTo(margins.left, y);
      ctx.lineTo(margins.left + chartWidth, y);
      ctx.stroke();
    }
  }

  function drawCanvasMessage(ctx, width, height, message) {
    ctx.fillStyle = "#586458";
    ctx.font = "14px Trebuchet MS";
    ctx.textAlign = "center";
    ctx.fillText(message, width / 2, height / 2);
  }
  function createEntryRow(entry) {
    const row = document.createElement("tr");

    row.appendChild(createCell(utils.formatDate(entry.date)));
    row.appendChild(createCell(entry.type === "expense" ? "Despesa" : "Receita"));
    row.appendChild(createCell(utils.formatCurrency(entry.value)));
    row.appendChild(createCell(entry.category));
    row.appendChild(createCell(entry.source));
    row.appendChild(createCell(entry.paymentMethod));

    const recurringText = entry.recurringEnabled
      ? `Sim (${entry.periodicity === "weekly" ? "Semanal" : "Mensal"}) proxima: ${utils.formatDate(entry.nextDate)}`
      : "Nao";
    row.appendChild(createCell(recurringText));

    const tagsCell = document.createElement("td");
    if (!entry.tags.length) {
      tagsCell.textContent = "-";
    } else {
      const tagsWrap = utils.createNode("div", "inline-tags");
      for (let i = 0; i < entry.tags.length; i += 1) {
        tagsWrap.appendChild(utils.createNode("span", "tag", entry.tags[i]));
      }
      tagsCell.appendChild(tagsWrap);
    }
    row.appendChild(tagsCell);

    const actions = document.createElement("td");
    actions.className = "cell-actions";
    actions.appendChild(createActionButton("Editar", "entry-edit", entry.id));
    actions.appendChild(createActionButton("Duplicar", "entry-duplicate", entry.id));
    actions.appendChild(createActionButton("Excluir", "entry-delete", entry.id, "btn-danger"));
    row.appendChild(actions);

    return row;
  }

  function createPurchaseRow(purchase) {
    const row = document.createElement("tr");
    row.appendChild(createCell(purchase.name));
    row.appendChild(createCell(`${purchase.quantity} ${purchase.unit}`));
    row.appendChild(createCell(purchase.category));
    row.appendChild(createCell(capitalize(purchase.priority)));
    row.appendChild(createCell(utils.formatCurrency(purchase.estimatedCost || 0)));
    row.appendChild(createCell(purchase.supplier || "-"));
    row.appendChild(createCell(utils.formatDate(purchase.desiredDate)));

    const statusCell = document.createElement("td");
    const status = utils.createNode("span", `status ${purchase.status === "pending" ? "pending" : "done"}`, purchase.status === "pending" ? "Pendente" : "Comprado");
    statusCell.appendChild(status);
    row.appendChild(statusCell);

    const actions = document.createElement("td");
    actions.className = "cell-actions";
    actions.appendChild(createActionButton("Editar", "purchase-edit", purchase.id));
    actions.appendChild(createActionButton(purchase.status === "pending" ? "Marcar comprado" : "Voltar pendente", "purchase-toggle", purchase.id));
    actions.appendChild(createActionButton("Excluir", "purchase-delete", purchase.id, "btn-danger"));
    row.appendChild(actions);

    return row;
  }

  function createStockRow(item) {
    const row = document.createElement("tr");
    const low = item.quantity <= item.min;

    row.appendChild(createCell(item.name));
    row.appendChild(createCell(String(item.quantity)));
    row.appendChild(createCell(item.unit));
    row.appendChild(createCell(String(item.min)));
    row.appendChild(createCell(item.avgCost > 0 ? utils.formatCurrency(item.avgCost) : "-"));
    row.appendChild(createCell(item.location || "-"));

    const statusCell = document.createElement("td");
    statusCell.appendChild(
      utils.createNode("span", `status ${low ? "alert" : "done"}`, low ? "Abaixo do minimo" : "Ok")
    );
    row.appendChild(statusCell);

    const actions = document.createElement("td");
    actions.className = "cell-actions";
    actions.appendChild(createActionButton("Editar", "stock-edit", item.id));
    actions.appendChild(createActionButton("Excluir", "stock-delete", item.id, "btn-danger"));
    row.appendChild(actions);

    return row;
  }

  function createNotificationCard(notification) {
    const article = utils.createNode("article", `notification-item ${notification.read ? "" : "unread"}`.trim());

    const title = utils.createNode("h4", "", notification.title);
    const message = utils.createNode("p", "", notification.message);
    const meta = utils.createNode(
      "div",
      "notification-meta",
      `${ALERT_TYPE_LABEL[notification.type] || notification.type} | ${new Date(notification.createdAt).toLocaleString("pt-BR")}`
    );

    const actions = utils.createNode("div", "notification-actions");
    actions.appendChild(
      createActionButton(notification.read ? "Marcar nao lida" : "Marcar lida", "notification-toggle-read", notification.id)
    );
    actions.appendChild(createActionButton("Silenciar tipo", "notification-silence", notification.id, "btn-warning", notification.type));

    article.append(title, message, meta, actions);
    return article;
  }

  function createActionButton(label, action, id, extraClass, type) {
    const button = utils.createNode("button", `btn btn-sm ${extraClass || "btn-ghost"}`, label);
    button.type = "button";
    button.dataset.action = action;
    button.dataset.id = String(id);
    if (type) {
      button.dataset.type = type;
    }
    return button;
  }

  function createCell(text) {
    const cell = document.createElement("td");
    cell.textContent = text == null ? "" : String(text);
    return cell;
  }

  function openEntryModal(mode, context) {
    dom.entryForm.reset();
    dom.entryFormError.textContent = "";
    dom.entryId.value = "";
    dom.entryDate.value = utils.todayISO();
    dom.entryType.value = context && context.type === "income" ? "income" : "expense";
    dom.entryPayment.value = "Pix";
    dom.entryRecurring.checked = false;
    dom.entryPeriodicity.disabled = true;
    dom.entryPeriodicity.value = "monthly";
    dom.entryModalTitle.textContent = "Novo lancamento";

    if (mode === "edit" && context && context.id) {
      const entry = findById(state.entries, context.id);
      if (!entry) {
        showToast("Lancamento nao encontrado.", "error");
        return;
      }

      dom.entryModalTitle.textContent = "Editar lancamento";
      dom.entryId.value = String(entry.id);
      dom.entryType.value = entry.type;
      dom.entryDate.value = entry.date;
      dom.entryValue.value = String(entry.value);
      dom.entryCategoryInput.value = entry.category;
      dom.entrySource.value = entry.source;
      dom.entryPayment.value = entry.paymentMethod;
      dom.entryRecurring.checked = Boolean(entry.recurringEnabled);
      dom.entryPeriodicity.disabled = !entry.recurringEnabled;
      dom.entryPeriodicity.value = entry.periodicity || "monthly";
      dom.entryNotes.value = entry.notes;
      dom.entryTags.value = entry.tags.join(", ");
    }

    renderEntryCategoryOptions(dom.entryType.value);
    openModal("entry-modal", dom.entryType);
  }

  function openPurchaseModal(mode, context) {
    dom.purchaseForm.reset();
    dom.purchaseFormError.textContent = "";
    dom.purchaseId.value = "";
    dom.purchaseModalTitle.textContent = "Nova compra";
    dom.purchaseCreateExpense.checked = Boolean(state.settings.autoExpenseOnPurchase);

    if (mode === "edit" && context && context.id) {
      const purchase = findById(state.purchases, context.id);
      if (!purchase) {
        showToast("Compra nao encontrada.", "error");
        return;
      }

      dom.purchaseModalTitle.textContent = "Editar compra";
      dom.purchaseId.value = String(purchase.id);
      dom.purchaseName.value = purchase.name;
      dom.purchaseQuantity.value = String(purchase.quantity);
      dom.purchaseUnit.value = purchase.unit;
      dom.purchasePriority.value = purchase.priority;
      dom.purchaseCategory.value = purchase.category;
      dom.purchaseEstimatedCost.value = purchase.estimatedCost ? String(purchase.estimatedCost) : "";
      dom.purchaseSupplier.value = purchase.supplier;
      dom.purchaseDesiredDate.value = purchase.desiredDate;
      dom.purchaseCreateExpense.checked = Boolean(purchase.createExpenseOnBuy);
    }

    openModal("purchase-modal", dom.purchaseName);
  }

  function openStockModal(mode, context) {
    dom.stockForm.reset();
    dom.stockFormError.textContent = "";
    dom.stockId.value = "";
    dom.stockModalTitle.textContent = "Novo item de estoque";

    if (mode === "edit" && context && context.id) {
      const stock = findById(state.stock, context.id);
      if (!stock) {
        showToast("Item de estoque nao encontrado.", "error");
        return;
      }

      dom.stockModalTitle.textContent = "Editar item de estoque";
      dom.stockId.value = String(stock.id);
      dom.stockName.value = stock.name;
      dom.stockQuantity.value = String(stock.quantity);
      dom.stockUnit.value = stock.unit;
      dom.stockMin.value = String(stock.min);
      dom.stockAvgCost.value = stock.avgCost > 0 ? String(stock.avgCost) : "";
      dom.stockLocation.value = stock.location;
    }

    openModal("stock-modal", dom.stockName);
  }

  function openModal(id, focusTarget) {
    const modal = document.getElementById(id);
    if (!modal) {
      return;
    }

    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    ui.openModalId = id;

    if (focusTarget) {
      window.requestAnimationFrame(() => focusTarget.focus());
    }
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) {
      return;
    }

    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    ui.openModalId = "";
  }

  function toggleMobileMenu() {
    dom.appShell.classList.toggle("menu-open");
  }

  function closeMobileMenu() {
    dom.appShell.classList.remove("menu-open");
  }

  function readEntryForm() {
    const type = dom.entryType.value === "income" ? "income" : "expense";
    const date = utils.toISODate(dom.entryDate.value) || utils.todayISO();
    const value = utils.parseAmount(dom.entryValue.value);
    const category = utils.sanitizeText(dom.entryCategoryInput.value, 40);
    const source = utils.sanitizeText(dom.entrySource.value, 80);
    const paymentMethod = PAYMENT_METHODS.includes(dom.entryPayment.value) ? dom.entryPayment.value : "Pix";
    const recurringEnabled = Boolean(dom.entryRecurring.checked);
    const periodicity = dom.entryPeriodicity.value === "weekly" ? "weekly" : "monthly";
    const notes = utils.sanitizeText(dom.entryNotes.value, 280);
    const tags = utils.parseTags(dom.entryTags.value);

    if (!date || !category || !source || value <= 0) {
      dom.entryFormError.textContent = "Preencha data, valor, categoria e origem.";
      return null;
    }

    return {
      type,
      date,
      value,
      category,
      source,
      paymentMethod,
      recurringEnabled,
      periodicity,
      notes,
      tags
    };
  }

  function readPurchaseForm() {
    const name = utils.sanitizeText(dom.purchaseName.value, 80);
    const quantity = utils.parseAmount(dom.purchaseQuantity.value);
    const unit = utils.sanitizeText(dom.purchaseUnit.value, 20);
    const priority = ["alta", "media", "baixa"].includes(dom.purchasePriority.value) ? dom.purchasePriority.value : "media";
    const category = utils.sanitizeText(dom.purchaseCategory.value, 40);
    const estimatedCost = utils.parseAmount(dom.purchaseEstimatedCost.value);
    const supplier = utils.sanitizeText(dom.purchaseSupplier.value, 80);
    const desiredDate = utils.toISODate(dom.purchaseDesiredDate.value);
    const createExpenseOnBuy = Boolean(dom.purchaseCreateExpense.checked);

    if (!name || !unit || !category || quantity <= 0) {
      dom.purchaseFormError.textContent = "Preencha item, quantidade, unidade e categoria.";
      return null;
    }

    return {
      name,
      quantity,
      unit,
      priority,
      category,
      estimatedCost,
      supplier,
      desiredDate,
      createExpenseOnBuy,
      status: "pending"
    };
  }

  function readStockForm() {
    const name = utils.sanitizeText(dom.stockName.value, 80);
    const quantity = utils.parseAmount(dom.stockQuantity.value);
    const unit = utils.sanitizeText(dom.stockUnit.value, 20);
    const min = utils.parseAmount(dom.stockMin.value);
    const avgCost = utils.parseAmount(dom.stockAvgCost.value);
    const location = utils.sanitizeText(dom.stockLocation.value, 80);

    if (!name || !unit || quantity < 0 || min < 0) {
      dom.stockFormError.textContent = "Preencha nome, unidade, quantidade e minimo validos.";
      return null;
    }

    return {
      name,
      quantity,
      unit,
      min,
      avgCost,
      location
    };
  }

  function readPartnerForm() {
    const name = utils.sanitizeText(dom.partnerName ? dom.partnerName.value : "", 80);

    if (!name) {
      dom.partnerFormError.textContent = "Preencha o nome do socio.";
      return null;
    }

    return { name };
  }

  function readPartnerAmountInput(inputId) {
    const node = inputId ? document.getElementById(inputId) : null;
    if (!node) {
      return 0;
    }
    const amount = Math.max(0, utils.parseAmount(node.value));
    return amount;
  }

  function addEntry(payload) {
    const now = new Date().toISOString();
    const data = normalizeEntry(payload);

    data.id = nextId();
    data.createdAt = now;
    data.updatedAt = now;

    state.entries.push(data);
    ensureCategory(data.type, data.category);
    return data;
  }

  function updateEntry(id, payload) {
    const index = findIndexById(state.entries, id);
    if (index < 0) {
      return null;
    }

    const current = state.entries[index];
    const data = normalizeEntry(payload, current);

    data.id = current.id;
    data.createdAt = current.createdAt;
    data.updatedAt = new Date().toISOString();
    data.generatedFrom = current.generatedFrom || null;

    state.entries[index] = data;
    ensureCategory(data.type, data.category);
    return data;
  }

  function deleteEntry(id) {
    const index = findIndexById(state.entries, id);
    if (index < 0) {
      return false;
    }
    state.entries.splice(index, 1);
    return true;
  }

  function duplicateEntry(id) {
    const current = findById(state.entries, id);
    if (!current) {
      showToast("Lancamento nao encontrado para duplicar.", "error");
      return;
    }

    addEntry({
      type: current.type,
      date: utils.todayISO(),
      value: current.value,
      category: current.category,
      source: current.source,
      paymentMethod: current.paymentMethod,
      recurringEnabled: false,
      periodicity: "monthly",
      notes: current.notes,
      tags: current.tags
    });

    recalculateAndRender(["entries", "dashboard", "reports"], "Lancamento duplicado.", "success");
  }

  function removeEntryWithConfirm(id) {
    if (!window.confirm("Excluir este lancamento?")) {
      return;
    }
    if (deleteEntry(id)) {
      recalculateAndRender(["entries", "dashboard", "reports"], "Lancamento excluido.", "warn");
    }
  }

  function addPurchase(payload) {
    const now = new Date().toISOString();
    const data = normalizePurchase(payload);

    data.id = nextId();
    data.createdAt = now;
    data.updatedAt = now;

    state.purchases.push(data);
    return data;
  }

  function updatePurchase(id, payload) {
    const index = findIndexById(state.purchases, id);
    if (index < 0) {
      return null;
    }

    const current = state.purchases[index];
    const data = normalizePurchase(payload, current);

    data.id = current.id;
    data.createdAt = current.createdAt;
    data.status = current.status;
    data.boughtAt = current.boughtAt;
    data.updatedAt = new Date().toISOString();

    state.purchases[index] = data;
    return data;
  }
  function deletePurchase(id) {
    const index = findIndexById(state.purchases, id);
    if (index < 0) {
      return false;
    }
    state.purchases.splice(index, 1);
    return true;
  }

  function removePurchaseWithConfirm(id) {
    if (!window.confirm("Excluir esta compra?")) {
      return;
    }
    if (deletePurchase(id)) {
      recalculateAndRender(["purchases"], "Compra excluida.", "warn");
    }
  }

  function togglePurchaseStatus(id) {
    const purchase = findById(state.purchases, id);
    if (!purchase) {
      showToast("Compra nao encontrada.", "error");
      return;
    }

    if (purchase.status === "pending") {
      purchase.status = "bought";
      purchase.boughtAt = new Date().toISOString();
      purchase.updatedAt = new Date().toISOString();

      if (purchase.createExpenseOnBuy && purchase.estimatedCost > 0) {
        addEntry({
          type: "expense",
          date: utils.todayISO(),
          value: purchase.estimatedCost,
          category: purchase.category,
          source: `Compra: ${purchase.name}`,
          paymentMethod: "Pix",
          recurringEnabled: false,
          periodicity: "monthly",
          notes: `Gerado ao concluir compra #${purchase.id}`,
          tags: ["compra", normalizeTagFromName(purchase.name)]
        });
      }

      recalculateAndRender(["purchases", "entries", "dashboard", "reports"], "Compra marcada como comprada.", "success");
      return;
    }

    purchase.status = "pending";
    purchase.boughtAt = "";
    purchase.updatedAt = new Date().toISOString();
    recalculateAndRender(["purchases"], "Compra voltou para pendente.", "warn");
  }

  function addStock(payload) {
    const data = normalizeStock(payload);
    data.id = nextId();
    data.updatedAt = new Date().toISOString();
    state.stock.push(data);
    return data;
  }

  function updateStock(id, payload) {
    const index = findIndexById(state.stock, id);
    if (index < 0) {
      return null;
    }

    const data = normalizeStock(payload);
    data.id = id;
    data.updatedAt = new Date().toISOString();
    state.stock[index] = data;
    return data;
  }

  function deleteStock(id) {
    const index = findIndexById(state.stock, id);
    if (index < 0) {
      return false;
    }
    state.stock.splice(index, 1);
    return true;
  }

  function removeStockWithConfirm(id) {
    if (!window.confirm("Excluir este item de estoque?")) {
      return;
    }
    if (deleteStock(id)) {
      recalculateAndRender(["stock"], "Item de estoque excluido.", "warn");
    }
  }

  function addPartner(payload) {
    const now = new Date().toISOString();
    const partner = {
      id: nextId(),
      name: utils.sanitizeText(payload.name, 80),
      amount: Math.max(0, utils.parseAmount(payload.amount)),
      paid: Boolean(payload.paid),
      paidValue: Math.max(0, utils.parseAmount(payload.paidValue)),
      paidAt: payload.paidAt || "",
      createdAt: now,
      updatedAt: now
    };

    if (!partner.name) {
      return null;
    }

    state.partners.push(partner);
    return partner;
  }

  function deletePartner(id) {
    const index = findIndexById(state.partners, id);
    if (index < 0) {
      return false;
    }
    state.partners.splice(index, 1);
    return true;
  }

  function savePartnerAmount(id, inputId) {
    const partner = findById(state.partners, id);
    if (!partner) {
      showToast("Socio nao encontrado.", "error");
      return;
    }

    const amount = readPartnerAmountInput(inputId);
    partner.amount = amount;
    if (partner.paid) {
      if (amount <= 0) {
        partner.paid = false;
        partner.paidAt = "";
        partner.paidValue = 0;
      } else {
        partner.paidValue = amount;
      }
    }
    partner.updatedAt = new Date().toISOString();
    recalculateAndRender(["partners"], "Valor salvo.", "success");
  }

  function togglePartnerPaid(id, inputId) {
    const partner = findById(state.partners, id);
    if (!partner) {
      showToast("Socio nao encontrado.", "error");
      return;
    }

    if (partner.paid) {
      partner.paid = false;
      partner.paidAt = "";
      partner.updatedAt = new Date().toISOString();
      recalculateAndRender(["partners"], "Pagamento desmarcado.", "warn");
      return;
    }

    const amountFromInput = readPartnerAmountInput(inputId);
    const baseAmount = amountFromInput > 0 ? amountFromInput : partner.amount;

    if (baseAmount <= 0) {
      showToast("Informe um valor antes de marcar como pago.", "error");
      return;
    }

    partner.amount = baseAmount;
    partner.paid = true;
    partner.paidValue = baseAmount;
    partner.paidAt = new Date().toISOString();
    partner.updatedAt = partner.paidAt;
    recalculateAndRender(["partners"], "Pagamento marcado como pago.", "success");
  }

  function removePartnerWithConfirm(id) {
    if (!window.confirm("Excluir este socio?")) {
      return;
    }
    if (deletePartner(id)) {
      recalculateAndRender(["partners"], "Socio removido.", "warn");
    }
  }

  function addReminder(payload) {
    const reminder = {
      id: nextId(),
      title: utils.sanitizeText(payload.title, 90),
      date: utils.toISODate(payload.date) || utils.todayISO(),
      notes: utils.sanitizeText(payload.notes, 160),
      done: false,
      createdAt: new Date().toISOString()
    };
    state.reminders.push(reminder);
    return reminder;
  }

  function toggleReminderDone(id) {
    const reminder = findById(state.reminders, id);
    if (!reminder) {
      return;
    }
    reminder.done = !reminder.done;
    reminder.updatedAt = new Date().toISOString();
    recalculateAndRender(["notifications"], reminder.done ? "Lembrete concluido." : "Lembrete reaberto.", "success");
  }

  function deleteReminder(id) {
    const index = findIndexById(state.reminders, id);
    if (index < 0) {
      return false;
    }
    state.reminders.splice(index, 1);
    return true;
  }

  function deleteReminderWithConfirm(id) {
    if (!window.confirm("Excluir este lembrete?")) {
      return;
    }
    if (deleteReminder(id)) {
      recalculateAndRender(["notifications"], "Lembrete excluido.", "warn");
    }
  }

  function ensureAssistantBootstrap() {
    if (!Array.isArray(state.assistantChat)) {
      state.assistantChat = [];
    }
    if (state.assistantChat.length === 0) {
      pushAssistantMessage("assistant", ASSISTANT_START_MESSAGE);
    }
  }

  function pushAssistantMessage(role, text) {
    const cleanText = utils.sanitizeText(text, 2400);
    if (!cleanText) {
      return null;
    }
    const message = {
      id: nextId(),
      role: role === "user" ? "user" : "assistant",
      text: cleanText,
      createdAt: new Date().toISOString()
    };
    state.assistantChat.push(message);
    return message;
  }

  function buildAssistantReply(inputText) {
    const raw = utils.sanitizeText(inputText, 300);
    const text = utils.normalizeText(raw);
    const searchUrl = buildGoogleSearchLink(raw);

    if (!raw) {
      return "Escreva sua pergunta que eu respondo em modo livre.";
    }

    const mathResult = trySolveMathExpression(raw);
    if (mathResult) {
      return `Resultado: ${mathResult}. Se quiser, eu tambem monto o passo a passo da conta.`;
    }

    const asksSearch =
      text.includes("google") ||
      text.includes("pesquis") ||
      text.includes("noticia") ||
      text.includes("atualizad") ||
      text.includes("ultimas");
    if (asksSearch) {
      return `Para esse tema com dados atuais, abra esta busca: ${searchUrl}`;
    }

    const asksComparison = text.includes(" ou ") || text.includes("vs");
    if (asksComparison) {
      return "Comparacao rapida: 1) custo inicial 2) custo mensal 3) risco 4) retorno esperado 5) prazo para retorno. Se quiser, eu comparo item por item com voce.";
    }

    if (text.includes("renda") || text.includes("ganhar dinheiro") || text.includes("faturar")) {
      return "Para aumentar renda: 1) diversifique fontes 2) aumente margem dos produtos com maior saida 3) venda com contrato recorrente 4) corte desperdicios com medicao semanal. Posso montar um plano de 30 dias.";
    }

    if (text.includes("econom") || text.includes("reduzir custo") || text.includes("gasto")) {
      return "Para reduzir custos: 1) liste top 5 gastos 2) renegocie os 2 maiores 3) padronize consumo 4) defina teto semanal 5) revise resultado toda semana. Se quiser, eu te passo um checklist pronto.";
    }

    const farmSystemRelated =
      text.includes("dashboard") ||
      text.includes("lancamento") ||
      text.includes("estoque") ||
      text.includes("compras") ||
      text.includes("relatorio") ||
      text.includes("alerta") ||
      text.includes("fazenda");

    if (farmSystemRelated) {
      const month = utils.currentMonthRange();
      const monthKpis = computeKpis(month);
      return `No sistema da fazenda, hoje o resumo do mes esta em: lucro ${utils.formatCurrency(
        monthKpis.profit
      )}, receitas ${utils.formatCurrency(monthKpis.income)} e despesas ${utils.formatCurrency(
        monthKpis.expense
      )}. Se quiser, eu traduzo os numeros em acoes praticas.`;
    }

    if (text.startsWith("como ")) {
      return "Metodo rapido para executar bem: 1) defina objetivo claro 2) quebre em 3 etapas 3) escolha a primeira acao de hoje 4) meca resultado em 7 dias 5) ajuste o plano. Se quiser, eu aplico isso no seu caso agora.";
    }

    if (text.startsWith("o que e") || text.startsWith("oque e") || text.startsWith("o que significa")) {
      return "Posso te explicar de forma simples e depois aprofundar com exemplos. Se quiser confirmar com fontes recentes, use esta busca: " + searchUrl;
    }

    return `Posso responder quase qualquer tema em linguagem simples. Se voce quiser dados atualizados da internet, use esta busca: ${searchUrl}`;
  }

  function buildGoogleSearchLink(query) {
    const clean = utils.sanitizeText(query, 200);
    if (!clean) {
      return "https://www.google.com";
    }
    return `https://www.google.com/search?q=${encodeURIComponent(clean)}`;
  }

  function trySolveMathExpression(inputText) {
    const raw = String(inputText || "").trim().replace(",", ".");
    if (!raw || raw.length > 80) {
      return "";
    }

    // Allow only basic arithmetic symbols to avoid unsafe evaluation.
    if (!/^[0-9+\-*/().%\s^]+$/.test(raw) || !/[0-9]/.test(raw)) {
      return "";
    }

    const normalized = raw.replace(/\^/g, "**").replace(/%/g, "/100");
    try {
      const result = Function(`"use strict"; return (${normalized});`)();
      if (!Number.isFinite(result)) {
        return "";
      }
      return Number(result).toLocaleString("pt-BR", { maximumFractionDigits: 6 });
    } catch (_error) {
      return "";
    }
  }

  function toggleNotificationRead(id) {
    const notification = findById(state.notifications, id);
    if (!notification) {
      return;
    }

    notification.read = !notification.read;
    notification.updatedAt = new Date().toISOString();
    saveState();
    requestRender("notifications");
    requestRender("shell");
  }

  function silenceNotificationType(type) {
    const normalizedType = utils.sanitizeText(type, 40);
    if (!normalizedType) {
      return;
    }

    if (!state.settings.silencedAlertTypes.includes(normalizedType)) {
      state.settings.silencedAlertTypes.push(normalizedType);
    }

    generateNotifications();
    saveState();
    requestRender("notifications");
    requestRender("settings");
    requestRender("shell");
    showToast(`Tipo de alerta silenciado: ${ALERT_TYPE_LABEL[normalizedType] || normalizedType}.`, "warn");
  }

  function unsilenceType(type) {
    const index = state.settings.silencedAlertTypes.indexOf(type);
    if (index < 0) {
      return;
    }

    state.settings.silencedAlertTypes.splice(index, 1);
    generateNotifications();
    saveState();
    requestRender("settings");
    requestRender("notifications");
    requestRender("shell");
    showToast("Tipo de alerta reativado.", "success");
  }

  function recalculateAndRender(sections, message, tone) {
    // Recompute generated data and notifications before persisting.
    const recurringCreated = applyRecurringEntries();
    generateNotifications();
    saveState();

    const sectionSet = new Set(sections || []);
    if (recurringCreated > 0) {
      sectionSet.add("entries");
      sectionSet.add("dashboard");
      sectionSet.add("reports");
      showToast(`${recurringCreated} recorrencia(s) gerada(s) automaticamente.`, "warn");
    }

    sectionSet.add("shell");
    sectionSet.add("notifications");
    sectionSet.add("partners");
    sectionSet.add("settings");

    sectionSet.forEach((section) => requestRender(section));

    if (message) {
      showToast(message, tone || "success");
    }
  }

  function applyRecurringEntries() {
    // Recurring templates generate concrete occurrences up to the current day.
    const today = utils.todayISO();
    let created = 0;
    const safetyLimit = 180;

    for (let i = 0; i < state.entries.length; i += 1) {
      const entry = state.entries[i];
      if (!entry.recurringEnabled || !entry.nextDate) {
        continue;
      }

      let steps = 0;
      while (entry.nextDate && utils.compareISODate(entry.nextDate, today) <= 0 && steps < safetyLimit) {
        addEntry({
          type: entry.type,
          date: entry.nextDate,
          value: entry.value,
          category: entry.category,
          source: entry.source,
          paymentMethod: entry.paymentMethod,
          recurringEnabled: false,
          periodicity: "monthly",
          notes: entry.notes,
          tags: entry.tags
        }).generatedFrom = entry.id;

        entry.nextDate = utils.addPeriod(entry.nextDate, entry.periodicity);
        entry.updatedAt = new Date().toISOString();
        created += 1;
        steps += 1;
      }
    }

    return created;
  }

  function generateNotifications() {
    // Keep read status whenever the same alert key still exists.
    const previousByKey = new Map();
    for (let i = 0; i < state.notifications.length; i += 1) {
      previousByKey.set(state.notifications[i].key, state.notifications[i]);
    }

    const candidates = [];
    collectLowStockNotifications(candidates);
    collectRecurringNotifications(candidates);
    collectOutlierNotifications(candidates);
    collectPendingPurchaseNotifications(candidates);
    collectReminderNotifications(candidates);

    const silenced = new Set(state.settings.silencedAlertTypes);
    const nextNotifications = [];

    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      if (silenced.has(candidate.type)) {
        continue;
      }

      const previous = previousByKey.get(candidate.key);

      nextNotifications.push({
        id: previous ? previous.id : nextId(),
        key: candidate.key,
        type: candidate.type,
        title: candidate.title,
        message: candidate.message,
        createdAt: previous ? previous.createdAt : new Date().toISOString(),
        read: previous ? Boolean(previous.read) : false
      });
    }

    state.notifications = nextNotifications;
  }

  function collectLowStockNotifications(target) {
    for (let i = 0; i < state.stock.length; i += 1) {
      const item = state.stock[i];
      if (item.quantity <= item.min) {
        target.push({
          key: `low-stock-${item.id}`,
          type: "low_stock",
          title: "Estoque abaixo do minimo",
          message: `${item.name} esta com ${item.quantity} ${item.unit} (minimo ${item.min}).`
        });
      }
    }
  }

  function collectRecurringNotifications(target) {
    const today = utils.todayISO();
    const limit = state.settings.recurringReminderDays;

    for (let i = 0; i < state.entries.length; i += 1) {
      const entry = state.entries[i];
      if (!entry.recurringEnabled || !entry.nextDate) {
        continue;
      }

      const diff = utils.diffDays(today, entry.nextDate);
      if (diff >= 0 && diff <= limit) {
        target.push({
          key: `recurring-${entry.id}`,
          type: "recurring_due",
          title: "Lancamento recorrente proximo",
          message: `${entry.category} vence em ${utils.formatDate(entry.nextDate)} (${diff} dia(s)).`
        });
      }
    }
  }

  function collectOutlierNotifications(target) {
    const expenses = state.entries.filter((entry) => entry.type === "expense");
    const totals = new Map();
    const counts = new Map();

    for (let i = 0; i < expenses.length; i += 1) {
      const entry = expenses[i];
      totals.set(entry.category, (totals.get(entry.category) || 0) + entry.value);
      counts.set(entry.category, (counts.get(entry.category) || 0) + 1);
    }

    const threshold = 1 + state.settings.outlierPercent / 100;
    const currentMonth = utils.currentMonthRange();

    for (let i = 0; i < expenses.length; i += 1) {
      const entry = expenses[i];
      if (!utils.isWithinPeriod(entry.date, currentMonth.from, currentMonth.to)) {
        continue;
      }

      const count = counts.get(entry.category) || 0;
      if (count < 3) {
        continue;
      }

      const avg = (totals.get(entry.category) || 0) / count;
      if (avg > 0 && entry.value > avg * threshold) {
        target.push({
          key: `outlier-${entry.id}`,
          type: "spending_outlier",
          title: "Gasto fora do padrao",
          message: `${entry.category}: ${utils.formatCurrency(entry.value)} (media ${utils.formatCurrency(avg)}).`
        });
      }
    }
  }

  function collectPendingPurchaseNotifications(target) {
    const today = utils.todayISO();
    const thresholdDays = state.settings.pendingPurchaseDays;

    for (let i = 0; i < state.purchases.length; i += 1) {
      const item = state.purchases[i];
      if (item.status !== "pending") {
        continue;
      }

      const createdDate = utils.toISODate(item.createdAt) || utils.todayISO();
      const age = utils.diffDays(createdDate, today);

      if (age >= thresholdDays) {
        target.push({
          key: `pending-${item.id}`,
          type: "purchase_pending",
          title: "Compra pendente ha muito tempo",
          message: `${item.name} esta pendente ha ${age} dia(s).`
        });
      }
    }
  }

  function collectReminderNotifications(target) {
    const today = utils.todayISO();
    const limit = state.settings.recurringReminderDays;
    for (let i = 0; i < state.reminders.length; i += 1) {
      const reminder = state.reminders[i];
      if (reminder.done) {
        continue;
      }

      const diff = utils.diffDays(today, reminder.date);
      if (diff >= 0 && diff <= limit) {
        target.push({
          key: `reminder-${reminder.id}`,
          type: "reminder_due",
          title: "Lembrete da roca",
          message: `${reminder.title} | data ${utils.formatDate(reminder.date)}${reminder.notes ? ` | ${reminder.notes}` : ""}`
        });
      }
    }
  }

  function computeKpis(range) {
    const filtered = filterEntriesByRange(state.entries, range);

    const expense = utils.sumBy(filtered, (entry) => (entry.type === "expense" ? entry.value : 0));
    const income = utils.sumBy(filtered, (entry) => (entry.type === "income" ? entry.value : 0));

    const profit = income - expense;
    const margin = income > 0 ? (profit / income) * 100 : 0;

    const expenseByCategoryMap = utils.groupSum(
      filtered.filter((entry) => entry.type === "expense"),
      (entry) => entry.category,
      (entry) => entry.value
    );

    const sourceBalanceMap = new Map();
    for (let i = 0; i < filtered.length; i += 1) {
      const entry = filtered[i];
      const key = entry.source || "Sem origem";
      const current = sourceBalanceMap.get(key) || 0;
      sourceBalanceMap.set(key, current + (entry.type === "income" ? entry.value : -entry.value));
    }

    return {
      expense,
      income,
      profit,
      margin,
      topExpenseCategories: utils.mapToSortedArray(expenseByCategoryMap, 3),
      topProfitSources: utils.mapToSortedArray(sourceBalanceMap)
        .filter((item) => item.value > 0)
        .slice(0, 3),
      expenseByCategory: expenseByCategoryMap,
      sourceBalance: sourceBalanceMap
    };
  }

  function buildReport(range) {
    const filtered = filterEntriesByRange(state.entries, range);
    const income = utils.sumBy(filtered, (entry) => (entry.type === "income" ? entry.value : 0));
    const expense = utils.sumBy(filtered, (entry) => (entry.type === "expense" ? entry.value : 0));

    const incomeByCategory = utils.groupSum(
      filtered.filter((entry) => entry.type === "income"),
      (entry) => entry.category,
      (entry) => entry.value
    );

    const expenseByCategory = utils.groupSum(
      filtered.filter((entry) => entry.type === "expense"),
      (entry) => entry.category,
      (entry) => entry.value
    );

    const sourceMap = new Map();
    for (let i = 0; i < filtered.length; i += 1) {
      const entry = filtered[i];
      const key = entry.source || "Sem origem";
      sourceMap.set(key, (sourceMap.get(key) || 0) + (entry.type === "income" ? entry.value : -entry.value));
    }

    return {
      income,
      expense,
      profit: income - expense,
      incomeByCategory: utils.mapToSortedArray(incomeByCategory),
      expenseByCategory: utils.mapToSortedArray(expenseByCategory),
      profitBySource: utils.mapToSortedArray(sourceMap)
    };
  }

  function calculateTrend(currentValue, previousValue) {
    if (previousValue === 0) {
      if (currentValue === 0) {
        return 0;
      }
      return currentValue > 0 ? 100 : -100;
    }

    return ((currentValue - previousValue) / Math.abs(previousValue)) * 100;
  }
  function getMonthlyProfitSeries(months) {
    const count = utils.clamp(Number(months) || 6, 3, 12);
    const list = [];
    const now = new Date();

    for (let i = count - 1; i >= 0; i -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const start = date.toISOString().slice(0, 10);
      const end = utils.endOfMonth(start);

      const monthEntries = filterEntriesByRange(state.entries, { from: start, to: end });
      const income = utils.sumBy(monthEntries, (entry) => (entry.type === "income" ? entry.value : 0));
      const expense = utils.sumBy(monthEntries, (entry) => (entry.type === "expense" ? entry.value : 0));

      list.push({
        label: `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getFullYear()).slice(-2)}`,
        value: income - expense
      });
    }

    return list;
  }

  function getFilteredEntries() {
    const range = {
      from: ui.entriesFilters.from,
      to: ui.entriesFilters.to
    };

    let filtered = filterEntriesByRange(state.entries, range);

    const type = ui.entriesFilters.type;
    if (type === "expense" || type === "income") {
      filtered = filtered.filter((entry) => entry.type === type);
    }

    const categoryTerm = utils.normalizeText(ui.entriesFilters.category);
    if (categoryTerm) {
      filtered = filtered.filter((entry) => utils.normalizeText(entry.category).includes(categoryTerm));
    }

    const textTerm = utils.normalizeText(ui.entriesFilters.text);
    if (textTerm) {
      filtered = filtered.filter((entry) => {
        const target = `${entry.source} ${entry.notes}`;
        return utils.normalizeText(target).includes(textTerm);
      });
    }

    const tagFilter = utils.parseTags(ui.entriesFilters.tags);
    if (tagFilter.length) {
      filtered = filtered.filter((entry) => {
        for (let i = 0; i < tagFilter.length; i += 1) {
          if (!entry.tags.includes(tagFilter[i])) {
            return false;
          }
        }
        return true;
      });
    }

    const direction = ui.entriesSort.direction === "asc" ? 1 : -1;
    const key = ui.entriesSort.key;

    filtered.sort((a, b) => {
      if (key === "value") {
        if (a.value === b.value) {
          return direction * (a.id - b.id);
        }
        return direction * (a.value - b.value);
      }

      const comparison = utils.compareISODate(a.date, b.date);
      if (comparison === 0) {
        return direction * (a.id - b.id);
      }
      return direction * comparison;
    });

    return filtered;
  }

  function getFilteredPurchases() {
    const text = utils.normalizeText(ui.purchasesFilters.text);
    const status = ui.purchasesFilters.status;

    return state.purchases
      .filter((item) => {
        if (status !== "all" && item.status !== status) {
          return false;
        }

        if (!text) {
          return true;
        }

        return utils
          .normalizeText(`${item.name} ${item.supplier} ${item.category}`)
          .includes(text);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function getFilteredStock() {
    const search = utils.normalizeText(ui.stockSearch);

    return state.stock
      .filter((item) => {
        if (!search) {
          return true;
        }
        return utils.normalizeText(`${item.name} ${item.location}`).includes(search);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function filterEntriesByRange(entries, range) {
    const from = utils.toISODate(range.from);
    const to = utils.toISODate(range.to);

    if (!from && !to) {
      return entries.slice();
    }

    return entries.filter((entry) => utils.isWithinPeriod(entry.date, from, to));
  }

  function buildPurchaseSuggestions() {
    const suggestions = [];
    const today = utils.todayISO();

    const windowDays = state.settings.suggestionWindowDays;
    const grouped = new Map();

    for (let i = 0; i < state.purchases.length; i += 1) {
      const item = state.purchases[i];
      const key = normalizeTagFromName(item.name);
      if (!key) {
        continue;
      }

      const createdDate = utils.toISODate(item.createdAt) || today;
      const age = utils.diffDays(createdDate, today);
      if (age <= windowDays) {
        grouped.set(key, (grouped.get(key) || 0) + 1);
      }
    }

    grouped.forEach((count, key) => {
      if (count >= 2) {
        suggestions.push({
          title: "Sugestao de recorrencia",
          message: `O item "${key}" apareceu ${count} vezes em ${windowDays} dias. Avalie compra recorrente.`
        });
      }
    });

    for (let i = 0; i < state.stock.length; i += 1) {
      const stockItem = state.stock[i];
      if (stockItem.quantity <= stockItem.min) {
        suggestions.push({
          title: "Alerta de estoque baixo",
          message: `${stockItem.name} abaixo do minimo. Considere adicionar na lista de compras.`
        });
      }
    }

    return suggestions.slice(0, 8);
  }

  function normalizeEntry(payload, existing) {
    const type = payload.type === "income" ? "income" : "expense";
    const date = utils.toISODate(payload.date) || utils.todayISO();
    const value = Math.max(0, utils.parseAmount(payload.value));
    const category = utils.sanitizeText(payload.category, 40) || "Sem categoria";
    const source = utils.sanitizeText(payload.source, 80) || "Sem origem";
    const paymentMethod = PAYMENT_METHODS.includes(payload.paymentMethod) ? payload.paymentMethod : "Pix";
    const recurringEnabled = Boolean(payload.recurringEnabled);
    const periodicity = payload.periodicity === "weekly" ? "weekly" : "monthly";
    const notes = utils.sanitizeText(payload.notes, 280);
    const tags = Array.isArray(payload.tags) ? utils.uniqueStrings(payload.tags) : utils.parseTags(payload.tags);

    let nextDate = "";
    if (recurringEnabled) {
      if (existing && existing.recurringEnabled && existing.periodicity === periodicity && existing.nextDate) {
        nextDate = existing.nextDate;
      } else {
        nextDate = utils.addPeriod(date, periodicity);
      }
    }

    return {
      id: 0,
      type,
      date,
      value,
      category,
      source,
      paymentMethod,
      recurringEnabled,
      periodicity,
      nextDate,
      notes,
      tags,
      generatedFrom: existing ? existing.generatedFrom || null : null,
      createdAt: existing ? existing.createdAt : "",
      updatedAt: new Date().toISOString()
    };
  }

  function normalizePurchase(payload, existing) {
    return {
      id: 0,
      name: utils.sanitizeText(payload.name, 80),
      quantity: Math.max(0, utils.parseAmount(payload.quantity)),
      unit: utils.sanitizeText(payload.unit, 20),
      priority: ["alta", "media", "baixa"].includes(payload.priority) ? payload.priority : "media",
      category: utils.sanitizeText(payload.category, 40),
      estimatedCost: Math.max(0, utils.parseAmount(payload.estimatedCost)),
      supplier: utils.sanitizeText(payload.supplier, 80),
      desiredDate: utils.toISODate(payload.desiredDate),
      status: existing ? existing.status : payload.status || "pending",
      createExpenseOnBuy: Boolean(payload.createExpenseOnBuy),
      createdAt: existing ? existing.createdAt : "",
      updatedAt: new Date().toISOString(),
      boughtAt: existing ? existing.boughtAt : ""
    };
  }

  function normalizeStock(payload) {
    return {
      id: 0,
      name: utils.sanitizeText(payload.name, 80),
      quantity: Math.max(0, utils.parseAmount(payload.quantity)),
      unit: utils.sanitizeText(payload.unit, 20),
      min: Math.max(0, utils.parseAmount(payload.min)),
      avgCost: Math.max(0, utils.parseAmount(payload.avgCost)),
      location: utils.sanitizeText(payload.location, 80),
      updatedAt: new Date().toISOString()
    };
  }

  function normalizeState(raw) {
    const source = raw && typeof raw === "object" ? raw : {};

    const normalized = {
      version: STATE_VERSION,
      user: normalizeUser(source.user),
      settings: normalizeSettings(source.settings),
      categories: normalizeCategories(source.categories),
      entries: normalizeEntries(source.entries),
      stock: normalizeStockItems(source.stock),
      purchases: normalizePurchases(source.purchases),
      partners: normalizePartners(source.partners),
      reminders: normalizeReminders(source.reminders),
      notifications: normalizeNotifications(source.notifications),
      assistantChat: normalizeAssistantChat(source.assistantChat),
      lastId: utils.toNumber(source.lastId, 0)
    };

    const maxKnownId = findMaxKnownId(normalized);
    if (normalized.lastId < maxKnownId) {
      normalized.lastId = maxKnownId;
    }

    return normalized;
  }

  function normalizeUser(user) {
    const source = user && typeof user === "object" ? user : {};
    return {
      id: utils.toNumber(source.id, session ? session.userId : 0),
      name: utils.sanitizeText(source.name || (session ? session.name : "Administrador"), 60),
      email: utils.sanitizeText(source.email || (session ? session.email : ""), 120)
    };
  }

  function normalizeSettings(settings) {
    const source = settings && typeof settings === "object" ? settings : {};
    return {
      autoExpenseOnPurchase: source.autoExpenseOnPurchase == null ? DEFAULT_SETTINGS.autoExpenseOnPurchase : Boolean(source.autoExpenseOnPurchase),
      recurringReminderDays: utils.clamp(utils.toNumber(source.recurringReminderDays, DEFAULT_SETTINGS.recurringReminderDays), 1, 30),
      pendingPurchaseDays: utils.clamp(utils.toNumber(source.pendingPurchaseDays, DEFAULT_SETTINGS.pendingPurchaseDays), 1, 60),
      outlierPercent: utils.clamp(utils.toNumber(source.outlierPercent, DEFAULT_SETTINGS.outlierPercent), 5, 100),
      suggestionWindowDays: utils.clamp(utils.toNumber(source.suggestionWindowDays, DEFAULT_SETTINGS.suggestionWindowDays), 7, 120),
      silencedAlertTypes: Array.isArray(source.silencedAlertTypes) ? utils.uniqueStrings(source.silencedAlertTypes) : []
    };
  }

  function normalizeCategories(categories) {
    const source = categories && typeof categories === "object" ? categories : {};

    return {
      expense: Array.isArray(source.expense) ? utils.uniqueStrings(source.expense) : DEFAULT_CATEGORIES.expense.slice(),
      income: Array.isArray(source.income) ? utils.uniqueStrings(source.income) : DEFAULT_CATEGORIES.income.slice()
    };
  }

  function normalizeEntries(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const result = [];

    for (let i = 0; i < list.length; i += 1) {
      const source = list[i] && typeof list[i] === "object" ? list[i] : null;
      if (!source) {
        continue;
      }

      const entry = normalizeEntry(source, source);
      entry.id = utils.toNumber(source.id, 0);
      entry.createdAt = source.createdAt || new Date().toISOString();
      entry.updatedAt = source.updatedAt || entry.createdAt;
      entry.generatedFrom = utils.toNumber(source.generatedFrom, 0) || null;

      if (!entry.id) {
        continue;
      }

      result.push(entry);
    }

    return result;
  }
  function normalizeStockItems(items) {
    const list = Array.isArray(items) ? items : [];
    const result = [];

    for (let i = 0; i < list.length; i += 1) {
      const source = list[i] && typeof list[i] === "object" ? list[i] : null;
      if (!source) {
        continue;
      }

      const stock = normalizeStock(source);
      stock.id = utils.toNumber(source.id, 0);
      stock.updatedAt = source.updatedAt || new Date().toISOString();
      if (!stock.id) {
        continue;
      }
      result.push(stock);
    }

    return result;
  }

  function normalizePurchases(items) {
    const list = Array.isArray(items) ? items : [];
    const result = [];

    for (let i = 0; i < list.length; i += 1) {
      const source = list[i] && typeof list[i] === "object" ? list[i] : null;
      if (!source) {
        continue;
      }

      const purchase = normalizePurchase(source, source);
      purchase.id = utils.toNumber(source.id, 0);
      purchase.createdAt = source.createdAt || new Date().toISOString();
      purchase.updatedAt = source.updatedAt || purchase.createdAt;
      purchase.boughtAt = source.boughtAt || "";
      if (!purchase.id) {
        continue;
      }
      result.push(purchase);
    }

    return result;
  }

  function normalizePartners(items) {
    const list = Array.isArray(items) ? items : [];
    const result = [];

    for (let i = 0; i < list.length; i += 1) {
      const source = list[i] && typeof list[i] === "object" ? list[i] : null;
      if (!source) {
        continue;
      }

      const id = utils.toNumber(source.id, 0);
      if (!id) {
        continue;
      }

      const amount = Math.max(0, utils.parseAmount(source.amount));
      const paid = Boolean(source.paid);
      const paidValueRaw = Math.max(0, utils.parseAmount(source.paidValue));
      const paidValue = paid ? (paidValueRaw > 0 ? paidValueRaw : amount) : paidValueRaw;
      const name = utils.sanitizeText(source.name, 80);
      if (!name) {
        continue;
      }

      result.push({
        id,
        name,
        amount,
        paid,
        paidValue,
        paidAt: source.paidAt || "",
        createdAt: source.createdAt || new Date().toISOString(),
        updatedAt: source.updatedAt || ""
      });
    }

    return result;
  }

  function normalizeNotifications(items) {
    const list = Array.isArray(items) ? items : [];
    const result = [];

    for (let i = 0; i < list.length; i += 1) {
      const source = list[i] && typeof list[i] === "object" ? list[i] : null;
      if (!source) {
        continue;
      }

      const id = utils.toNumber(source.id, 0);
      if (!id) {
        continue;
      }

      result.push({
        id,
        key: utils.sanitizeText(source.key, 120),
        type: utils.sanitizeText(source.type, 40),
        title: utils.sanitizeText(source.title, 120),
        message: utils.sanitizeText(source.message, 220),
        createdAt: source.createdAt || new Date().toISOString(),
        read: Boolean(source.read)
      });
    }

    return result;
  }

  function normalizeReminders(items) {
    const list = Array.isArray(items) ? items : [];
    const result = [];

    for (let i = 0; i < list.length; i += 1) {
      const source = list[i] && typeof list[i] === "object" ? list[i] : null;
      if (!source) {
        continue;
      }

      const id = utils.toNumber(source.id, 0);
      if (!id) {
        continue;
      }

      result.push({
        id,
        title: utils.sanitizeText(source.title, 90),
        date: utils.toISODate(source.date) || utils.todayISO(),
        notes: utils.sanitizeText(source.notes, 160),
        done: Boolean(source.done),
        createdAt: source.createdAt || new Date().toISOString(),
        updatedAt: source.updatedAt || ""
      });
    }

    return result;
  }

  function normalizeAssistantChat(items) {
    const list = Array.isArray(items) ? items : [];
    const result = [];

    for (let i = 0; i < list.length; i += 1) {
      const source = list[i] && typeof list[i] === "object" ? list[i] : null;
      if (!source) {
        continue;
      }

      const id = utils.toNumber(source.id, 0);
      if (!id) {
        continue;
      }

      result.push({
        id,
        role: source.role === "user" ? "user" : "assistant",
        text: utils.sanitizeText(source.text, 2400),
        createdAt: source.createdAt || new Date().toISOString()
      });
    }

    return result;
  }

  function loadState() {
    const stored = utils.loadJSON(utils.STORAGE_KEYS.APP_STATE, null);

    if (!stored || typeof stored !== "object") {
      return normalizeState({ version: STATE_VERSION });
    }

    return normalizeState(stored);
  }

  function saveState() {
    utils.saveJSON(utils.STORAGE_KEYS.APP_STATE, state);
  }

  function nextId() {
    state.lastId += 1;
    return state.lastId;
  }

  function findMaxKnownId(snapshot) {
    let max = utils.toNumber(snapshot.lastId, 0);

    const groups = [
      snapshot.entries,
      snapshot.stock,
      snapshot.purchases,
      snapshot.partners,
      snapshot.reminders,
      snapshot.notifications,
      snapshot.assistantChat
    ];
    for (let g = 0; g < groups.length; g += 1) {
      const group = groups[g] || [];
      for (let i = 0; i < group.length; i += 1) {
        if (group[i].id > max) {
          max = group[i].id;
        }
      }
    }

    return max;
  }

  function ensureCategory(type, value) {
    const list = type === "income" ? state.categories.income : state.categories.expense;
    const normalized = utils.sanitizeText(value, 40);
    if (!normalized) {
      return;
    }

    for (let i = 0; i < list.length; i += 1) {
      if (list[i].toLowerCase() === normalized.toLowerCase()) {
        return;
      }
    }

    list.push(normalized);
  }

  function findById(list, id) {
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].id === id) {
        return list[i];
      }
    }
    return null;
  }

  function findIndexById(list, id) {
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].id === id) {
        return i;
      }
    }
    return -1;
  }

  function capitalize(value) {
    const text = String(value || "");
    if (!text) {
      return "";
    }
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function normalizeTagFromName(value) {
    const text = utils.normalizeText(value).replace(/[^a-z0-9\s-]/g, "").trim();
    if (!text) {
      return "item";
    }
    return text.slice(0, 22);
  }

  function showToast(message, tone) {
    if (!dom.toastWrap) {
      return;
    }

    const toast = utils.createNode("div", `toast ${tone || "success"}`.trim(), message);
    dom.toastWrap.appendChild(toast);

    window.setTimeout(() => {
      toast.remove();
    }, 2800);
  }
})();
