"use strict";

const STORAGE_KEY = "finara.personal-finance.v1";
const ALLOCATION_ITEMS = [
    { key: "needs", label: "Kebutuhan", color: "var(--blue)" },
    { key: "savings", label: "Tabungan", color: "var(--emerald)" },
    { key: "emergency", label: "Dana darurat", color: "var(--amber)" },
    { key: "investment", label: "Investasi", color: "var(--purple)" },
    { key: "family", label: "Keluarga", color: "var(--red)" },
    { key: "fun", label: "Hiburan", color: "#e5a84d" }
];
const ASSET_CATEGORIES = new Set(["Tabungan", "Dana darurat", "Investasi"]);
const CATEGORY_BUCKETS = {
    Tabungan: "savings",
    "Dana darurat": "emergency",
    Investasi: "investment",
    "Bantuan keluarga": "family",
    Hiburan: "fun"
};
const DAILY_INCOME_SOURCES = ["Uang jajan", "Gaji", "Pemberian", "Lainnya"];
const DAILY_EXPENSE_CATEGORIES = [
    "Makanan dan minuman",
    "Transportasi",
    "Jajan",
    "Kebutuhan kuliah atau sekolah",
    "Hiburan",
    "Bantuan keluarga",
    "Belanja",
    "Lainnya"
];
const CATEGORY_OPTIONS = {
    student: {
        income: ["Uang jajan", "Beasiswa", "Bonus", "Pemasukan lain"],
        expense: ["Makan", "Transportasi", "Kebutuhan kuliah", "Hiburan", "Tagihan bulanan", "Bantuan keluarga", "Tabungan", "Dana darurat", "Investasi", "Lainnya"]
    },
    worker: {
        income: ["Gaji", "Bonus", "Pendapatan sampingan", "Pemasukan lain"],
        expense: ["Kebutuhan rumah tangga", "Tagihan bulanan", "Kebutuhan pribadi", "Makan", "Transportasi", "Hiburan", "Bantuan keluarga", "Tabungan", "Dana darurat", "Investasi", "Lainnya"]
    }
};
const VIEW_TITLES = {
    dashboard: "Dashboard",
    daily: "Uang Harian",
    transactions: "Transaksi",
    calendar: "Kalender",
    goals: "Target keuangan",
    settings: "Pengaturan"
};

const byId = id => document.getElementById(id);
const toastElement = byId("toast");
let toastTimer;
let selectedCalendarDate = "";
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let deferredInstallPrompt = null;

function createDefaultState() {
    return {
        profile: {
            name: "Pengguna",
            mode: "student",
            allowanceFrequency: "monthly",
            plannedIncome: 0
        },
        allocations: {
            needs: 30,
            savings: 20,
            emergency: 15,
            investment: 15,
            family: 10,
            fun: 10
        },
        transactions: [],
        goals: [],
        daily: {
            budgetLimit: 0,
            savingTarget: 0,
            alerts: {}
        },
        theme: "dark"
    };
}

function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day;
}

function normalizeState(value) {
    const defaults = createDefaultState();
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return defaults;
    }

    const profile = value.profile && typeof value.profile === "object"
        ? value.profile
        : {};
    const name = typeof profile.name === "string" ? profile.name.trim().slice(0, 60) : "";
    const mode = profile.mode === "worker" ? "worker" : "student";
    const allowanceFrequency = profile.allowanceFrequency === "daily" ? "daily" : "monthly";
    const plannedIncome = Number.isSafeInteger(profile.plannedIncome) && profile.plannedIncome >= 0
        ? profile.plannedIncome
        : 0;

    const rawAllocations = value.allocations && typeof value.allocations === "object"
        ? value.allocations
        : {};
    const allocations = {};
    let allocationTotal = 0;
    for (const item of ALLOCATION_ITEMS) {
        const amount = Number(rawAllocations[item.key]);
        if (!Number.isFinite(amount) || amount < 0 || amount > 100) {
            allocationTotal = -1;
            break;
        }
        allocations[item.key] = amount;
        allocationTotal += amount;
    }
    const validAllocations = allocationTotal >= 0 && Math.abs(allocationTotal - 100) < 0.000001;

    const transactions = Array.isArray(value.transactions)
        ? value.transactions.slice(0, 10000).flatMap(item => {
            if (!item || typeof item !== "object" ||
                !["income", "expense"].includes(item.type) ||
                !Number.isSafeInteger(item.amount) || item.amount <= 0 ||
                !isValidDate(item.date)) {
                return [];
            }
            const category = typeof item.category === "string" ? item.category.trim().slice(0, 50) : "";
            const description = typeof item.description === "string" ? item.description.trim().slice(0, 100) : "";
            const flow = ["savingDeposit", "savingWithdrawal"].includes(item.flow) ? item.flow : "";
            if (!category || !description) {
                return [];
            }
            if ((flow === "savingDeposit" && (item.type !== "expense" || category !== "Tabungan")) ||
                (flow === "savingWithdrawal" && (item.type !== "income" || category !== "Penarikan tabungan"))) {
                return [];
            }
            return [{
                id: typeof item.id === "string" && item.id ? item.id : createId(),
                type: item.type,
                amount: item.amount,
                date: item.date,
                category,
                description,
                flow,
                module: item.module === "daily" ? "daily" : "main",
                goalId: typeof item.goalId === "string" ? item.goalId : "",
                createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now()
            }];
        })
        : [];
    const goals = Array.isArray(value.goals)
        ? value.goals.slice(0, 500).flatMap(goal => {
            if (!goal || typeof goal !== "object" ||
                typeof goal.title !== "string" || !goal.title.trim() ||
                !Number.isSafeInteger(goal.target) || goal.target <= 0 ||
                (goal.deadline && !isValidDate(goal.deadline))) {
                return [];
            }
            return [{
                id: typeof goal.id === "string" && goal.id ? goal.id : createId(),
                title: goal.title.trim().slice(0, 80),
                target: goal.target,
                deadline: typeof goal.deadline === "string" ? goal.deadline : "",
                createdAt: Number.isFinite(goal.createdAt) ? goal.createdAt : Date.now()
            }];
        })
        : [];
    const rawDaily = value.daily && typeof value.daily === "object" ? value.daily : {};
    const daily = {
        budgetLimit: Number.isSafeInteger(rawDaily.budgetLimit) && rawDaily.budgetLimit > 0
            ? rawDaily.budgetLimit
            : 0,
        savingTarget: Number.isSafeInteger(rawDaily.savingTarget) && rawDaily.savingTarget > 0
            ? rawDaily.savingTarget
            : 0,
        alerts: {}
    };
    if (rawDaily.alerts && typeof rawDaily.alerts === "object" && !Array.isArray(rawDaily.alerts)) {
        for (const [date, thresholds] of Object.entries(rawDaily.alerts).slice(-90)) {
            if (isValidDate(date) && Array.isArray(thresholds)) {
                daily.alerts[date] = [...new Set(thresholds.filter(value => [75, 90, 100].includes(value)))];
            }
        }
    }

    return {
        profile: {
            name: name || defaults.profile.name,
            mode,
            allowanceFrequency,
            plannedIncome
        },
        allocations: validAllocations ? allocations : defaults.allocations,
        transactions,
        goals,
        daily,
        theme: value.theme === "light" ? "light" : "dark"
    };
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? normalizeState(JSON.parse(raw)) : createDefaultState();
    } catch (error) {
        window.setTimeout(() => showToast("Data lokal tidak dapat dibaca. Periksa penyimpanan browser.", "error"), 0);
        return createDefaultState();
    }
}

let state = loadState();

function showToast(message, kind = "success") {
    toastElement.textContent = message;
    toastElement.classList.toggle("is-error", kind === "error");
    toastElement.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastElement.classList.remove("is-visible"), 3200);
}

function setupIntroSplash() {
    const splash = byId("introSplash");
    if (!splash) return;

    const fadeDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 100 : 250;
    const fadeStart = 1500 - fadeDuration;
    window.setTimeout(() => {
        splash.classList.add("is-exiting");
        window.setTimeout(() => splash.remove(), fadeDuration);
    }, fadeStart);
}

function isPwaInstalled() {
    return window.matchMedia("(display-mode: standalone)").matches ||
        window.navigator.standalone === true;
}

function updateInstallStatus() {
    const button = byId("installAppButton");
    const hint = byId("installAppHint");
    if (isPwaInstalled()) {
        button.textContent = "Aplikasi sudah terpasang";
        button.disabled = true;
        hint.textContent = "HSR Finance sudah terpasang di perangkat ini.";
    } else {
        button.textContent = "Install HSR Finance";
        button.disabled = false;
        hint.textContent = deferredInstallPrompt
            ? "Perangkat ini siap memasang aplikasi."
            : "Buka menu browser dan pilih Install HSR Finance jika tombol instalasi belum tersedia.";
    }
}

function getInstallInstructions() {
    const userAgent = window.navigator.userAgent;
    if (/iPhone|iPad|iPod/i.test(userAgent)) {
        return "Di Safari, tekan Bagikan lalu pilih Tambahkan ke Layar Utama.";
    }
    if (/Android/i.test(userAgent)) {
        return "Di Chrome Android, buka menu ⋮ lalu pilih Install app atau Tambahkan ke layar utama.";
    }
    return "Di Chrome Windows, buka menu ⋮ lalu pilih Cast, simpan, dan bagikan > Install HSR Finance.";
}

function setupInstallPrompt() {
    const button = byId("installAppButton");
    const hint = byId("installAppHint");

    window.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        deferredInstallPrompt = event;
        updateInstallStatus();
    });

    window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        updateInstallStatus();
        showToast("HSR Finance berhasil dipasang.");
    });

    button.addEventListener("click", async () => {
        if (isPwaInstalled()) {
            updateInstallStatus();
            return;
        }
        if (!deferredInstallPrompt) {
            hint.textContent = getInstallInstructions();
            return;
        }

        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        updateInstallStatus();
        try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice.outcome === "accepted") {
                hint.textContent = "Permintaan diterima. Menunggu konfirmasi pemasangan dari browser.";
                showToast("Permintaan pemasangan HSR Finance diterima.");
            } else {
                hint.textContent = "Pemasangan dibatalkan. Anda dapat mencoba lagi kapan saja.";
            }
        } catch (error) {
            console.error("Prompt pemasangan HSR Finance gagal dibuka.", error);
            hint.textContent = "Browser tidak dapat membuka prompt. Ikuti petunjuk pemasangan di sini.";
            showToast("Browser tidak dapat membuka prompt instalasi.", "error");
        }
    });

    updateInstallStatus();
}

function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || window.location.protocol === "file:") {
        return;
    }
    navigator.serviceWorker.register("./service-worker.js")
        .catch(error => {
            console.error("Service worker HSR Finance gagal didaftarkan.", error);
            showToast("Mode offline belum aktif. Buka aplikasi melalui koneksi HTTPS.", "error");
        });
}

function saveState(message) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        if (message) {
            showToast(message);
        }
        return true;
    } catch (error) {
        showToast("Data gagal disimpan. Ruang penyimpanan browser mungkin penuh.", "error");
        return false;
    }
}

function parseCurrency(value) {
    const normalized = String(value).trim();
    const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(normalized);
    if (!/^\d+$/.test(normalized) && !grouped) {
        return NaN;
    }
    const amount = Number(normalized.replace(/[.,]/g, ""));
    return Number.isSafeInteger(amount) ? amount : NaN;
}

function formatMoney(value) {
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0
    }).format(Math.round(value));
}

function formatCompactMoney(value) {
    if (!value) {
        return "Rp 0";
    }
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        notation: "compact",
        maximumFractionDigits: 1
    }).format(value);
}

function formatInputCurrency(value) {
    return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(value);
}

function todayString() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthKey(date) {
    return date.slice(0, 7);
}

function monthKeyOffset(offset) {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function formatDate(value, options = {}) {
    if (!isValidDate(value)) {
        return "—";
    }
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", options).format(new Date(year, month - 1, day));
}

function formatMonth(value, options = { month: "long", year: "numeric" }) {
    const [year, month] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", options).format(new Date(year, month - 1, 1));
}

function getIncomeTotal(entries = state.transactions) {
    return entries.reduce((sum, item) => {
        return sum + (item.type === "income" && item.flow !== "savingWithdrawal" ? item.amount : 0);
    }, 0);
}

function getOutflowTotal(entries = state.transactions) {
    return entries.reduce((sum, item) => {
        if (item.flow === "savingWithdrawal") {
            return sum - item.amount;
        }
        return sum + (item.type === "expense" ? item.amount : 0);
    }, 0);
}

function getConsumptionTotal(entries = state.transactions) {
    return entries.reduce((sum, item) => {
        return sum + (item.type === "expense" && !ASSET_CATEGORIES.has(item.category) ? item.amount : 0);
    }, 0);
}

function getAssetTotal(category) {
    return state.transactions.reduce((sum, item) => {
        if (category === "Tabungan" && item.flow === "savingWithdrawal") {
            return sum - item.amount;
        }
        return sum + (item.type === "expense" && item.category === category ? item.amount : 0);
    }, 0);
}

function getSavingsContribution(transaction) {
    if (transaction.flow === "savingWithdrawal") {
        return -transaction.amount;
    }
    return transaction.type === "expense" && transaction.category === "Tabungan"
        ? transaction.amount
        : 0;
}

function getBucketForCategory(category) {
    return CATEGORY_BUCKETS[category] || "needs";
}

function getBucketTotals(entries = state.transactions) {
    const totals = Object.fromEntries(ALLOCATION_ITEMS.map(item => [item.key, 0]));
    for (const transaction of entries) {
        if (transaction.flow === "savingWithdrawal") {
            totals.savings -= transaction.amount;
        } else if (transaction.type === "expense") {
            totals[getBucketForCategory(transaction.category)] += transaction.amount;
        }
    }
    return totals;
}

function allocateIncome(amount, allocations = state.allocations) {
    const shares = ALLOCATION_ITEMS.map((item, index) => {
        const exact = amount * allocations[item.key] / 100;
        const whole = Math.floor(exact);
        return { key: item.key, index, amount: whole, remainder: exact - whole };
    });
    let unallocated = amount - shares.reduce((sum, share) => sum + share.amount, 0);
    const byRemainder = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    for (let index = 0; index < unallocated; index += 1) {
        byRemainder[index].amount += 1;
    }
    return Object.fromEntries(shares.map(share => [share.key, share.amount]));
}

function getIncomeTransactions(entries = state.transactions) {
    const seen = new Set();
    return entries.filter(transaction => {
        if (transaction.type !== "income" || transaction.flow === "savingWithdrawal" || seen.has(transaction.id)) {
            return false;
        }
        seen.add(transaction.id);
        return true;
    });
}

function getAllocatedTotals(entries = state.transactions) {
    const totals = Object.fromEntries(ALLOCATION_ITEMS.map(item => [item.key, 0]));
    for (const transaction of getIncomeTransactions(entries)) {
        const allocation = allocateIncome(transaction.amount);
        for (const item of ALLOCATION_ITEMS) {
            totals[item.key] += allocation[item.key];
        }
    }
    return totals;
}

function getMonthEntries(key) {
    return state.transactions.filter(item => monthKey(item.date) === key);
}

function getMonthTotals(key) {
    const entries = getMonthEntries(key);
    return {
        income: getIncomeTotal(entries),
        expense: getConsumptionTotal(entries),
        outflow: getOutflowTotal(entries)
    };
}

function updateTheme() {
    document.body.dataset.theme = state.theme;
    byId("themeIcon").textContent = state.theme === "dark" ? "☼" : "☾";
    byId("themeLabel").textContent = state.theme === "dark" ? "Mode terang" : "Mode gelap";
}

function updateProfileMeta() {
    const name = state.profile.name || "Pengguna";
    const initial = Array.from(name.trim())[0] || "P";
    byId("sidebarUserName").textContent = name;
    byId("sidebarMode").textContent = state.profile.mode === "student" ? "Mode mahasiswa" : "Mode pekerja";
    byId("sidebarAvatar").textContent = initial.toUpperCase();
    byId("topbarAvatar").textContent = initial.toUpperCase();
    byId("greetingName").textContent = name;
    const period = state.profile.mode === "student" && state.profile.allowanceFrequency === "daily"
        ? "uang jajan harian"
        : state.profile.mode === "student" ? "uang jajan" : "gaji";
    byId("plannedIncomeLabel").textContent = period;
}

function updateDateHeading() {
    byId("todayLabel").textContent = new Intl.DateTimeFormat("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    }).format(new Date());
}

function setView(viewName) {
    if (!Object.hasOwn(VIEW_TITLES, viewName)) {
        return;
    }
    document.querySelectorAll(".view").forEach(view => {
        const isCurrent = view.id === `view-${viewName}`;
        view.classList.toggle("is-active", isCurrent);
        view.hidden = !isCurrent;
    });
    document.querySelectorAll("[data-view]").forEach(button => {
        button.classList.toggle("is-active", button.dataset.view === viewName);
    });
    byId("pageTitle").textContent = VIEW_TITLES[viewName];
    closeMobileNavigation();
    if (viewName === "settings") {
        renderSettingsForms();
    }
    if (viewName === "calendar") {
        renderCalendar();
    }
    if (viewName === "daily") {
        renderDailyView();
    }
}

function closeMobileNavigation() {
    byId("sidebar").classList.remove("is-open");
    document.querySelector(".app-shell").classList.remove("sidebar-open");
    byId("sidebarBackdrop").hidden = true;
    byId("mobileMenuToggle").setAttribute("aria-expanded", "false");
}

function getTransactionCategories(type) {
    return CATEGORY_OPTIONS[state.profile.mode][type];
}

function updateTransactionCategories(selected = "") {
    const type = byId("transactionType").value;
    const select = byId("transactionCategory");
    const options = getTransactionCategories(type);
    select.replaceChildren();
    for (const category of options) {
        const option = document.createElement("option");
        option.value = category;
        option.textContent = category;
        select.appendChild(option);
    }
    if (selected && !options.includes(selected)) {
        const option = document.createElement("option");
        option.value = selected;
        option.textContent = selected;
        select.appendChild(option);
    }
    if (selected) {
        select.value = selected;
    }
    updateGoalSelector();
}

function updateTransactionCategoryFilter() {
    const select = byId("transactionCategoryFilter");
    const currentValue = select.value;
    const categories = new Set([
        ...CATEGORY_OPTIONS.student.income,
        ...CATEGORY_OPTIONS.student.expense,
        ...CATEGORY_OPTIONS.worker.income,
        ...CATEGORY_OPTIONS.worker.expense,
        ...DAILY_INCOME_SOURCES,
        ...DAILY_EXPENSE_CATEGORIES,
        "Penarikan tabungan",
        ...state.transactions.map(item => item.category)
    ]);
    select.replaceChildren(new Option("Semua kategori", ""));
    for (const category of [...categories].sort((a, b) => a.localeCompare(b, "id"))) {
        select.appendChild(new Option(category, category));
    }
    select.value = categories.has(currentValue) ? currentValue : "";
}

function updateGoalSelector() {
    const category = byId("transactionCategory").value;
    const isSavings = byId("transactionType").value === "expense" && category === "Tabungan";
    const group = byId("goalSelectGroup");
    const select = byId("transactionGoal");
    const previousValue = select.value;
    group.hidden = !isSavings;
    select.replaceChildren(new Option("Tanpa target tertentu", ""));
    for (const goal of state.goals) {
        select.appendChild(new Option(goal.title, goal.id));
    }
    select.value = state.goals.some(goal => goal.id === previousValue) ? previousValue : "";
    select.disabled = state.goals.length === 0;

    const hint = byId("transactionHint");
    if (byId("transactionType").value === "income") {
        hint.textContent = "Pemasukan akan menambah total pemasukan dan saldo tersedia.";
    } else if (ASSET_CATEGORIES.has(category)) {
        hint.textContent = "Setoran aset mengurangi saldo tersedia, tetapi tercatat terpisah dari pengeluaran konsumsi.";
    } else {
        hint.textContent = "Pengeluaran mengurangi saldo tersedia dan anggaran kategori terkait.";
    }
}

function renderDashboard() {
    const income = getIncomeTotal();
    const outflow = getOutflowTotal();
    const expense = getConsumptionTotal();
    const balance = income - outflow;
    const savings = getAssetTotal("Tabungan");
    const emergency = getAssetTotal("Dana darurat");
    const investments = getAssetTotal("Investasi");

    byId("totalIncome").textContent = formatMoney(income);
    byId("totalExpense").textContent = formatMoney(expense);
    byId("totalSavings").textContent = formatMoney(savings);
    byId("totalEmergency").textContent = formatMoney(emergency);
    byId("totalInvestments").textContent = formatMoney(investments);
    byId("availableBalance").textContent = formatMoney(balance);
    byId("availableBalance").classList.toggle("is-negative", balance < 0);

    const currentKey = monthKeyOffset(0);
    const previousKey = monthKeyOffset(-1);
    const current = getMonthTotals(currentKey);
    const previous = getMonthTotals(previousKey);
    const net = current.income - current.outflow;
    byId("currentMonthLabel").textContent = formatMonth(currentKey, { month: "short", year: "numeric" });
    byId("currentMonthIncome").textContent = formatMoney(current.income);
    byId("currentMonthExpense").textContent = formatMoney(current.expense);
    byId("currentMonthNet").textContent = formatMoney(net);
    byId("currentMonthNet").classList.toggle("is-negative", net < 0);

    const difference = current.expense - previous.expense;
    const differencePercent = previous.expense > 0
        ? `${difference >= 0 ? "+" : ""}${Math.round(difference / previous.expense * 100)}%`
        : current.expense > 0 ? "baru bulan ini" : "0%";
    byId("monthComparison").textContent = `${formatMoney(current.expense)} (${differencePercent} vs bulan lalu)`;

    const expenseByCategory = new Map();
    for (const transaction of state.transactions) {
        if (transaction.type === "expense" && !ASSET_CATEGORIES.has(transaction.category)) {
            expenseByCategory.set(
                transaction.category,
                (expenseByCategory.get(transaction.category) || 0) + transaction.amount
            );
        }
    }
    const largest = [...expenseByCategory.entries()].sort((a, b) => b[1] - a[1])[0];
    byId("largestCategory").textContent = largest
        ? `${largest[0]} · ${formatMoney(largest[1])}`
        : "Belum ada data";

    renderHealth(income, expense, balance, current, previous);
    renderCashflowChart();
    renderAllocationSummary();
}

function renderHealth(income, expense, balance, current, previous) {
    const indicator = byId("healthIndicator");
    indicator.classList.remove("is-good", "is-bad");
    let status;
    let summary;
    let recommendation;

    if (state.transactions.length === 0) {
        status = "Mulai catat transaksi";
        summary = "Ringkasan kondisi akan muncul setelah ada data.";
        recommendation = "Catat pemasukan dan pengeluaran untuk mendapatkan rekomendasi personal.";
    } else if (balance < 0) {
        status = "Perlu perhatian";
        summary = "Total arus keluar sudah melebihi pemasukan yang tercatat.";
        recommendation = "Tinjau transaksi terbaru dan prioritaskan kebutuhan penting sebelum pengeluaran lainnya.";
        indicator.classList.add("is-bad");
    } else {
        const actualBuckets = getBucketTotals();
        const overBudget = ALLOCATION_ITEMS.find(item => {
            const planned = income * state.allocations[item.key] / 100;
            return actualBuckets[item.key] > planned;
        });
        if (overBudget) {
            status = "Pantau anggaran";
            summary = `Realisasi kategori ${overBudget.label.toLowerCase()} sudah melewati rencana pembagiannya.`;
            recommendation = `Tinjau pengeluaran ${overBudget.label.toLowerCase()} atau sesuaikan persentase anggaran agar tetap sesuai kemampuan.`;
            indicator.classList.add("is-bad");
        } else if (current.expense > current.income && current.income > 0) {
            status = "Pengeluaran meningkat";
            summary = "Pengeluaran konsumsi bulan ini lebih besar daripada pemasukan bulan ini.";
            recommendation = "Kurangi pengeluaran non-esensial bulan ini dan pastikan saldo tersedia tetap positif.";
            indicator.classList.add("is-bad");
        } else if (income > 0 && balance / income >= 0.2) {
            status = "Kondisi sehat";
            summary = "Saldo tersedia positif dan setidaknya 20% dari pemasukan masih tersisa.";
            recommendation = "Pertahankan kebiasaan mencatat dan gunakan rencana pembagian untuk menjaga konsistensi.";
            indicator.classList.add("is-good");
        } else {
            status = "Tetap terencana";
            summary = "Saldo tersedia masih positif. Perhatikan perubahan pengeluaran dari bulan ke bulan.";
            recommendation = current.expense > previous.expense && previous.expense > 0
                ? "Pengeluaran bulan ini naik dibanding bulan lalu. Periksa kategori terbesar untuk mencari ruang penghematan."
                : "Pertimbangkan menyisihkan sebagian pemasukan secara rutin untuk tabungan dan dana darurat.";
        }
    }

    byId("healthStatus").textContent = status;
    byId("healthSummary").textContent = summary;
    byId("recommendationText").textContent = recommendation;
}

function renderCashflowChart() {
    const chart = byId("cashflowChart");
    chart.replaceChildren();
    const months = Array.from({ length: 6 }, (_, index) => {
        const key = monthKeyOffset(index - 5);
        const totals = getMonthTotals(key);
        return { key, ...totals };
    });
    const maxValue = Math.max(0, ...months.flatMap(item => [item.income, item.expense]));
    const hasChartData = maxValue > 0;
    byId("chartEmptyNote").hidden = hasChartData;

    for (const item of months) {
        const row = document.createElement("div");
        row.className = "chart-row";
        const monthButton = document.createElement("button");
        monthButton.type = "button";
        monthButton.className = "chart-month-button";
        monthButton.textContent = formatMonth(item.key, { month: "short" });
        monthButton.setAttribute("aria-label", `Lihat transaksi ${formatMonth(item.key)}`);
        monthButton.addEventListener("click", () => filterTransactionsByMonth(item.key));

        const bars = document.createElement("div");
        bars.className = "chart-bars";
        bars.appendChild(createChartBar(item, "income", maxValue));
        bars.appendChild(createChartBar(item, "expense", maxValue));
        row.append(monthButton, bars);
        chart.appendChild(row);
    }
}

function createChartBar(month, type, maxValue) {
    const value = month[type];
    const typeLabel = type === "income" ? "Pemasukan" : "Pengeluaran";
    const line = document.createElement("div");
    line.className = "chart-bar-line";
    const track = document.createElement("span");
    track.className = "chart-track";
    const bar = document.createElement("button");
    bar.type = "button";
    bar.className = type === "income" ? "chart-bar" : "chart-bar chart-bar-expense";
    const width = value === 0 || maxValue === 0 ? 0 : Math.max(2, value / maxValue * 100);
    bar.style.setProperty("--bar-width", `${width}%`);
    bar.title = `${typeLabel} ${formatMonth(month.key)}: ${formatMoney(value)}`;
    bar.setAttribute("aria-label", bar.title);
    bar.addEventListener("click", () => filterTransactionsByMonth(month.key));
    track.appendChild(bar);
    const valueLabel = document.createElement("span");
    valueLabel.className = "chart-value";
    valueLabel.textContent = formatCompactMoney(value);
    line.append(track, valueLabel);
    return line;
}

function renderAllocationSummary() {
    const container = byId("allocationSummary");
    container.replaceChildren();
    const actual = getBucketTotals();
    const plannedTotals = getAllocatedTotals();
    for (const item of ALLOCATION_ITEMS) {
        const planned = plannedTotals[item.key];
        const value = actual[item.key];
        const percent = planned > 0 ? Math.min(value / planned * 100, 100) : value > 0 ? 100 : 0;
        const over = value > planned;

        const row = document.createElement("div");
        row.className = "allocation-item";
        row.classList.toggle("is-over", over);
        const heading = document.createElement("div");
        heading.className = "allocation-item-heading";
        const label = document.createElement("span");
        label.textContent = `${item.label} · ${state.allocations[item.key]}%`;
        const amount = document.createElement("strong");
        amount.textContent = formatMoney(planned);
        heading.append(label, amount);

        const track = document.createElement("div");
        track.className = "allocation-track";
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", `Penggunaan alokasi ${item.label}`);
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        track.setAttribute("aria-valuenow", String(Math.round(percent)));
        const fill = document.createElement("span");
        fill.style.setProperty("--progress", `${percent}%`);
        fill.style.setProperty("--allocation-color", over ? "var(--red)" : item.color);
        track.appendChild(fill);

        const usage = document.createElement("div");
        usage.className = "allocation-item-summary";
        const usageLabel = document.createElement("span");
        usageLabel.textContent = `Terpakai · ${Math.round(percent)}%`;
        const usageAmount = document.createElement("strong");
        usageAmount.textContent = formatMoney(value);
        usage.append(usageLabel, usageAmount);

        const remaining = document.createElement("div");
        remaining.className = "allocation-item-summary";
        const remainingLabel = document.createElement("span");
        remainingLabel.textContent = "Sisa saldo";
        const remainingAmount = document.createElement("strong");
        remainingAmount.textContent = formatMoney(planned - value);
        remaining.append(remainingLabel, remainingAmount);
        row.append(heading, track, usage, remaining);
        container.appendChild(row);
    }
    renderAllocationHistory();
}

function renderAllocationHistory() {
    const container = byId("allocationHistory");
    container.replaceChildren();
    const incomes = getIncomeTransactions()
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
        .slice(0, 10);
    if (incomes.length === 0) {
        const empty = document.createElement("p");
        empty.className = "allocation-history-empty";
        empty.textContent = "Riwayat pembagian akan muncul setelah Anda mencatat pemasukan harian atau bulanan.";
        container.appendChild(empty);
        return;
    }

    for (const transaction of incomes) {
        const entry = document.createElement("article");
        entry.className = "allocation-history-entry";
        const heading = document.createElement("div");
        heading.className = "allocation-history-entry-heading";
        const description = document.createElement("span");
        const source = transaction.module === "daily" ? "Harian" : "Utama";
        description.textContent = `${formatDate(transaction.date, { day: "numeric", month: "short", year: "numeric" })} · ${source} · ${transaction.description}`;
        const total = document.createElement("strong");
        total.textContent = formatMoney(transaction.amount);
        heading.append(description, total);

        const breakdown = document.createElement("div");
        breakdown.className = "allocation-history-breakdown";
        const allocation = allocateIncome(transaction.amount);
        for (const item of ALLOCATION_ITEMS) {
            const detail = document.createElement("span");
            detail.textContent = `${item.label} ${formatMoney(allocation[item.key])}`;
            breakdown.appendChild(detail);
        }
        entry.append(heading, breakdown);
        container.appendChild(entry);
    }
}

function updateIncomeAllocationPreview(amountInputId, typeInputId, previewId) {
    const preview = byId(previewId);
    const type = byId(typeInputId).value;
    if (type !== "income") {
        preview.hidden = true;
        preview.replaceChildren();
        return;
    }

    preview.hidden = false;
    preview.replaceChildren();
    const rawAmount = byId(amountInputId).value.trim();
    if (!rawAmount) {
        preview.hidden = true;
        return;
    }
    const amount = parseCurrency(rawAmount);
    if (!Number.isSafeInteger(amount) || amount < 0) {
        const hint = document.createElement("p");
        hint.className = "allocation-history-empty";
        hint.textContent = "Masukkan nominal pemasukan untuk melihat pembagian otomatis.";
        preview.appendChild(hint);
        return;
    }

    const allocationInputs = [...document.querySelectorAll("[data-allocation]")];
    const values = allocationInputs.map(input => Number(input.value));
    const draftTotal = values.reduce((sum, value) => sum + value, 0);
    const validDraft = values.length === ALLOCATION_ITEMS.length &&
        values.every(value => Number.isFinite(value) && value >= 0 && value <= 100) &&
        Math.abs(draftTotal - 100) < 0.000001;
    const draftAllocations = validDraft
        ? Object.fromEntries(ALLOCATION_ITEMS.map(item => [
            item.key,
            Number(byId(`allocation${capitalize(item.key)}`).value)
        ]))
        : state.allocations;
    const allocation = allocateIncome(amount, draftAllocations);
    for (const item of ALLOCATION_ITEMS) {
        const detail = document.createElement("div");
        detail.className = "income-allocation-preview-item";
        const label = document.createElement("span");
        label.textContent = `${item.label} · ${draftAllocations[item.key]}%`;
        const value = document.createElement("strong");
        value.textContent = formatMoney(allocation[item.key]);
        detail.append(label, value);
        preview.appendChild(detail);
    }
}

function renderTransactions() {
    const tbody = byId("transactionTableBody");
    tbody.replaceChildren();
    updateTransactionCategoryFilter();
    const query = byId("transactionSearch").value.trim().toLocaleLowerCase("id");
    const typeFilter = byId("transactionTypeFilter").value;
    const categoryFilter = byId("transactionCategoryFilter").value;
    const monthFilter = byId("transactionMonthFilter").value;
    const filtered = state.transactions
        .filter(item => {
            const matchesQuery = !query ||
                item.description.toLocaleLowerCase("id").includes(query) ||
                item.category.toLocaleLowerCase("id").includes(query);
            const transactionKind = item.flow || item.type;
            return matchesQuery &&
                (!typeFilter || transactionKind === typeFilter) &&
                (!categoryFilter || item.category === categoryFilter) &&
                (!monthFilter || monthKey(item.date) === monthFilter) &&
                (!selectedCalendarDate || item.date === selectedCalendarDate);
        })
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

    byId("transactionCount").textContent = `${filtered.length} transaksi`;
    byId("transactionResultCount").textContent = filtered.length === state.transactions.length
        ? `Menampilkan ${filtered.length} dari ${state.transactions.length} transaksi`
        : `Menampilkan ${filtered.length} dari ${state.transactions.length} transaksi · filter aktif`;

    const dateFilter = byId("activeDateFilter");
    dateFilter.hidden = !selectedCalendarDate;
    if (selectedCalendarDate) {
        byId("activeDateFilterText").textContent = `Tanggal: ${formatDate(selectedCalendarDate, { day: "numeric", month: "long", year: "numeric" })}`;
    }

    if (filtered.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "table-empty";
        cell.textContent = state.transactions.length === 0
            ? "Belum ada transaksi. Tambahkan transaksi pertama Anda."
            : "Tidak ada transaksi yang cocok dengan filter.";
        row.appendChild(cell);
        tbody.appendChild(row);
        return;
    }

    for (const transaction of filtered) {
        tbody.appendChild(createTransactionRow(transaction));
    }
}

function createTransactionRow(transaction, dailyContext = false) {
    const row = document.createElement("tr");
    const descriptionCell = document.createElement("td");
    const description = document.createElement("span");
    description.className = "transaction-name";
    description.textContent = transaction.description;
    const subtitle = document.createElement("small");
    subtitle.className = "transaction-subtitle";
    const linkedGoal = state.goals.find(goal => goal.id === transaction.goalId);
    subtitle.textContent = transaction.flow === "savingDeposit"
        ? "Setoran tabungan"
        : transaction.flow === "savingWithdrawal"
            ? "Penarikan tabungan"
            : transaction.type === "income"
        ? "Pemasukan"
        : ASSET_CATEGORIES.has(transaction.category)
            ? (linkedGoal ? `Setoran · ${linkedGoal.title}` : "Setoran aset")
            : "Pengeluaran";
    descriptionCell.append(description, subtitle);

    const categoryCell = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = "category-badge";
    badge.textContent = transaction.category;
    categoryCell.appendChild(badge);

    const dateCell = document.createElement("td");
    dateCell.textContent = formatDate(transaction.date, { day: "numeric", month: "short", year: "numeric" });

    const amountCell = document.createElement("td");
    amountCell.className = `transaction-amount ${transaction.type === "income" ? "is-income" : "is-expense"}`;
    amountCell.textContent = `${transaction.type === "income" ? "+" : "−"} ${formatMoney(transaction.amount)}`;

    const actionsCell = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "row-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "icon-button";
    edit.textContent = "✎";
    edit.setAttribute("aria-label", `Edit ${transaction.description}`);
    edit.addEventListener("click", () => {
        if (dailyContext) {
            editDailyTransaction(transaction.id);
        } else {
            editTransaction(transaction.id);
        }
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "icon-button is-danger";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Hapus ${transaction.description}`);
    remove.addEventListener("click", () => deleteTransaction(transaction.id));
    actions.append(edit, remove);
    actionsCell.appendChild(actions);

    row.append(descriptionCell, categoryCell, dateCell, amountCell, actionsCell);
    return row;
}

function renderCalendar() {
    const grid = byId("calendarGrid");
    grid.replaceChildren();
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    byId("calendarMonthLabel").textContent = formatMonth(`${year}-${String(month + 1).padStart(2, "0")}`);
    const first = new Date(year, month, 1);
    const mondayOffset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - mondayOffset);
    const dailyTotals = new Map();
    for (const transaction of state.transactions) {
        const day = dailyTotals.get(transaction.date) || { income: 0, outflow: 0, count: 0 };
        if (transaction.flow === "savingDeposit" || transaction.flow === "savingWithdrawal") {
            day.count += 1;
            dailyTotals.set(transaction.date, day);
            continue;
        }
        if (transaction.type === "income") {
            day.income += transaction.amount;
        } else {
            day.outflow += transaction.amount;
        }
        day.count += 1;
        dailyTotals.set(transaction.date, day);
    }

    const today = todayString();
    for (let index = 0; index < 42; index += 1) {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        const summary = dailyTotals.get(key);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "calendar-day";
        if (date.getMonth() !== month) {
            button.classList.add("is-outside");
        }
        if (key === today) {
            button.classList.add("is-today");
        }
        if (key === selectedCalendarDate) {
            button.classList.add("is-selected");
        }
        button.setAttribute("role", "gridcell");
        button.setAttribute("aria-label", `${formatDate(key, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}${summary ? `, ${summary.count} transaksi` : ", tidak ada transaksi"}`);

        const number = document.createElement("span");
        number.className = "calendar-day-number";
        number.textContent = String(date.getDate());
        button.appendChild(number);
        if (summary) {
            const details = document.createElement("span");
            details.className = "calendar-day-data";
            if (summary.income > 0) {
                const income = document.createElement("span");
                income.className = "income-text";
                income.textContent = `↙ ${formatCompactMoney(summary.income)}`;
                details.appendChild(income);
            }
            if (summary.outflow > 0) {
                const expense = document.createElement("span");
                expense.className = "expense-text";
                expense.textContent = `↗ ${formatCompactMoney(summary.outflow)}`;
                details.appendChild(expense);
            }
            button.appendChild(details);
        }
        button.addEventListener("click", () => {
            selectedCalendarDate = key;
            byId("transactionMonthFilter").value = monthKey(key);
            setView("transactions");
            renderTransactions();
        });
        grid.appendChild(button);
    }
}

function getGoalProgress(goalId) {
    return state.transactions.reduce((sum, item) => {
        return sum + (item.type === "expense" && item.category === "Tabungan" && item.goalId === goalId
            ? item.amount
            : 0);
    }, 0);
}

function renderGoals() {
    const list = byId("goalList");
    list.replaceChildren();
    if (state.goals.length === 0) {
        const empty = document.createElement("div");
        empty.className = "goal-empty";
        empty.textContent = "Belum ada target. Buat target di samping, lalu tautkan setoran tabungan agar progresnya terhitung otomatis.";
        list.appendChild(empty);
        return;
    }

    const today = todayString();
    for (const goal of state.goals) {
        const saved = getGoalProgress(goal.id);
        const remaining = Math.max(goal.target - saved, 0);
        const percent = Math.min(saved / goal.target * 100, 100);
        const card = document.createElement("article");
        card.className = "goal-card";

        const header = document.createElement("div");
        header.className = "goal-card-header";
        const titleGroup = document.createElement("div");
        const title = document.createElement("h3");
        title.textContent = goal.title;
        const deadline = document.createElement("span");
        deadline.className = "goal-deadline";
        deadline.textContent = goal.deadline
            ? `${goal.deadline < today && remaining > 0 ? "Terlambat · " : "Batas waktu · "}${formatDate(goal.deadline, { day: "numeric", month: "long", year: "numeric" })}`
            : "Tanpa batas waktu";
        titleGroup.append(title, deadline);
        const goalPercent = document.createElement("span");
        goalPercent.className = "period-pill";
        goalPercent.textContent = `${Math.round(percent)}%`;
        header.append(titleGroup, goalPercent);

        const numbers = document.createElement("div");
        numbers.className = "goal-progress-numbers";
        const savedLabel = document.createElement("strong");
        savedLabel.textContent = formatMoney(saved);
        const targetLabel = document.createElement("span");
        targetLabel.textContent = `dari ${formatMoney(goal.target)}`;
        numbers.append(savedLabel, targetLabel);

        const track = document.createElement("div");
        track.className = "goal-progress-track";
        const fill = document.createElement("span");
        fill.style.setProperty("--progress", `${percent}%`);
        track.appendChild(fill);
        const remainingText = document.createElement("p");
        remainingText.className = "goal-remaining";
        remainingText.textContent = remaining === 0
            ? "Target tercapai. Hebat!"
            : `Kurang ${formatMoney(remaining)} lagi`;

        const actions = document.createElement("div");
        actions.className = "goal-card-actions";
        const deposit = document.createElement("button");
        deposit.type = "button";
        deposit.className = "button button-primary";
        deposit.textContent = "＋ Catat setoran";
        deposit.addEventListener("click", () => startGoalDeposit(goal));
        const secondaryActions = document.createElement("div");
        secondaryActions.className = "goal-actions-secondary";
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "icon-button";
        edit.textContent = "✎";
        edit.setAttribute("aria-label", `Edit target ${goal.title}`);
        edit.addEventListener("click", () => editGoal(goal));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "icon-button is-danger";
        remove.textContent = "×";
        remove.setAttribute("aria-label", `Hapus target ${goal.title}`);
        remove.addEventListener("click", () => deleteGoal(goal));
        secondaryActions.append(edit, remove);
        actions.append(deposit, secondaryActions);
        card.append(header, numbers, track, remainingText, actions);
        list.appendChild(card);
    }
}

function renderSettingsForms() {
    byId("profileName").value = state.profile.name;
    byId("profileMode").value = state.profile.mode;
    byId("allowanceFrequency").value = state.profile.allowanceFrequency;
    byId("plannedIncome").value = state.profile.plannedIncome
        ? formatInputCurrency(state.profile.plannedIncome)
        : "";
    for (const item of ALLOCATION_ITEMS) {
        byId(`allocation${capitalize(item.key)}`).value = state.allocations[item.key];
    }
    updateProfileModeFields();
    updateAllocationValidation();
    updateIncomeAllocationPreview("transactionAmount", "transactionType", "transactionAllocationPreview");
    updateIncomeAllocationPreview("dailyTransactionAmount", "dailyTransactionType", "dailyAllocationPreview");
}

function capitalize(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function updateProfileModeFields() {
    const isStudent = byId("profileMode").value === "student";
    byId("allowanceFrequencyGroup").hidden = !isStudent;
    if (isStudent) {
        const frequency = byId("allowanceFrequency").value;
        byId("plannedIncomeFieldLabel").textContent = `Rencana uang jajan ${frequency === "daily" ? "harian" : "bulanan"} (Rp)`;
        byId("plannedIncomeHint").textContent = "Nilai ini menjadi pengingat saat mencatat pemasukan; tidak menambah saldo otomatis.";
    } else {
        byId("plannedIncomeFieldLabel").textContent = "Rencana gaji bulanan (Rp)";
        byId("plannedIncomeHint").textContent = "Nilai ini menjadi pengingat saat mencatat gaji; tidak menambah saldo otomatis.";
    }
}

function updateAllocationValidation() {
    const inputs = [...document.querySelectorAll("[data-allocation]")];
    const values = inputs.map(input => Number(input.value));
    const validValues = values.every(value => Number.isFinite(value) && value >= 0 && value <= 100);
    const total = values.reduce((sum, value) => sum + value, 0);
    const validTotal = validValues && Math.abs(total - 100) < 0.000001;
    const displayTotal = Number.isInteger(total) ? total : total.toFixed(1);
    byId("allocationTotal").textContent = `Total ${displayTotal}%`;
    byId("allocationTotal").classList.toggle("is-invalid", !validTotal);
    byId("allocationMessage").classList.toggle("allocation-message-error", !validTotal);
    byId("allocationMessage").textContent = validTotal
        ? "Pembagian berjumlah tepat 100%."
        : "Sesuaikan persentase hingga totalnya tepat 100%.";
    byId("saveAllocationsButton").disabled = !validTotal;
    return validTotal;
}

function renderAll() {
    updateProfileMeta();
    renderDashboard();
    renderTransactions();
    renderCalendar();
    renderGoals();
    renderDailyView();
}

function getDailyTransactions(date) {
    return state.transactions.filter(item => item.date === date);
}

function getDailyConsumption(entries) {
    return entries.reduce((sum, item) => {
        return sum + (item.type === "expense" && !ASSET_CATEGORIES.has(item.category) ? item.amount : 0);
    }, 0);
}

function getDailyCashIn(entries) {
    return entries.reduce((sum, item) => sum + (item.type === "income" ? item.amount : 0), 0);
}

function getDailyCashOut(entries) {
    return entries.reduce((sum, item) => {
        if (item.flow === "savingWithdrawal") {
            return sum;
        }
        return sum + (item.type === "expense" ? item.amount : 0);
    }, 0);
}

function updateDailyCategories(selectedCategory = "") {
    const type = byId("dailyTransactionType").value;
    const select = byId("dailyTransactionCategory");
    const label = byId("dailyCategoryLabel");
    let categories;
    if (type === "income") {
        categories = DAILY_INCOME_SOURCES;
        label.textContent = "Sumber uang";
    } else if (type === "savingDeposit") {
        categories = ["Tabungan"];
        label.textContent = "Tujuan tabungan";
    } else if (type === "savingWithdrawal") {
        categories = ["Penarikan tabungan"];
        label.textContent = "Sumber penarikan";
    } else {
        categories = DAILY_EXPENSE_CATEGORIES;
        label.textContent = "Kategori pengeluaran";
    }
    select.replaceChildren(...categories.map(category => new Option(category, category)));
    if (categories.includes(selectedCategory)) {
        select.value = selectedCategory;
    }
    byId("dailyTransactionHint").textContent = type === "savingDeposit"
        ? "Setoran mengurangi saldo tunai dan menambah tabungan, tanpa dihitung sebagai pengeluaran konsumtif."
        : type === "savingWithdrawal"
            ? "Penarikan menambah saldo tunai dan mengurangi tabungan, tanpa dihitung sebagai pemasukan."
            : "Transaksi harian langsung tercatat juga pada riwayat dan laporan utama.";
}

function getDailyRangeExpenses(startDate, endDate) {
    const totals = new Map();
    for (const transaction of state.transactions) {
        if (transaction.date < startDate || transaction.date > endDate ||
            transaction.type !== "expense" || ASSET_CATEGORIES.has(transaction.category)) {
            continue;
        }
        totals.set(transaction.date, (totals.get(transaction.date) || 0) + transaction.amount);
    }
    return totals;
}

function renderDailyChart() {
    const chart = byId("dailyExpenseChart");
    chart.replaceChildren();
    const today = new Date();
    const days = Array.from({ length: 7 }, (_, index) => {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + index);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        return { key, date, total: 0 };
    });
    const totals = getDailyRangeExpenses(days[0].key, days[6].key);
    days.forEach(day => {
        day.total = totals.get(day.key) || 0;
    });
    const max = Math.max(0, ...days.map(day => day.total));
    byId("dailyChartEmpty").hidden = max > 0;

    for (const day of days) {
        const column = document.createElement("div");
        column.className = "daily-chart-column";
        const amount = document.createElement("span");
        amount.className = "daily-chart-amount";
        amount.textContent = day.total ? formatCompactMoney(day.total) : "—";
        const track = document.createElement("div");
        track.className = "daily-chart-track";
        const bar = document.createElement("span");
        bar.className = "daily-chart-bar";
        bar.style.setProperty("--daily-bar-height", `${day.total ? Math.max(day.total / max * 100, 4) : 0}%`);
        bar.title = `${formatDate(day.key, { weekday: "long", day: "numeric", month: "long" })}: ${formatMoney(day.total)}`;
        track.appendChild(bar);
        const label = document.createElement("span");
        label.className = "daily-chart-label";
        label.textContent = new Intl.DateTimeFormat("id-ID", { weekday: "short" }).format(day.date);
        column.append(amount, track, label);
        chart.appendChild(column);
    }
}

function renderDailyBudget(todayExpense, today) {
    const limit = state.daily.budgetLimit;
    const percent = limit > 0 ? Math.round(todayExpense / limit * 100) : 0;
    const cappedPercent = Math.min(percent, 100);
    byId("dailyBudgetLimit").value = limit ? formatInputCurrency(limit) : "";
    byId("dailyBudgetPercent").textContent = limit ? `${percent}% terpakai` : "Belum diatur";
    byId("dailyBudgetSpentText").textContent = `Terpakai ${formatMoney(todayExpense)}`;
    byId("dailyBudgetLimitText").textContent = limit ? `Batas ${formatMoney(limit)}` : "Batas belum diatur";
    byId("dailyBudgetProgress").setAttribute("aria-valuenow", String(cappedPercent));
    byId("dailyBudgetProgressFill").style.setProperty("--progress", `${cappedPercent}%`);
    byId("dailyBudgetProgress").classList.toggle("is-over-budget", limit > 0 && todayExpense >= limit);
    byId("dailyUsageMetric").textContent = limit ? `${percent}%` : "—";
    byId("dailyUsageHint").textContent = limit
        ? `Batas harian ${formatMoney(limit)}`
        : "Atur batas pengeluaran harian";

    let recommendation = "Atur batas harian untuk memantau progres penggunaan uang.";
    if (limit > 0 && percent >= 100) {
        recommendation = "Batas harian terlampaui. Tunda pengeluaran non-esensial dan tinjau saldo yang tersedia.";
    } else if (limit > 0 && percent >= 90) {
        recommendation = "Pengeluaran mendekati batas. Prioritaskan kebutuhan dan hindari belanja spontan.";
    } else if (limit > 0 && percent >= 75) {
        recommendation = "Tiga perempat anggaran sudah digunakan. Sisakan dana untuk kebutuhan sampai akhir hari.";
    } else if (limit > 0) {
        recommendation = "Pengeluaran masih dalam batas. Pertahankan pencatatan dan sisakan uang untuk kebutuhan berikutnya.";
    }
    byId("dailyBudgetRecommendation").textContent = recommendation;

    if (limit > 0) {
        const thresholds = [75, 90, 100].filter(value => percent >= value);
        const shown = state.daily.alerts[today] || [];
        const reached = thresholds.filter(value => !shown.includes(value));
        if (reached.length) {
            state.daily.alerts[today] = [...new Set([...shown, ...reached])];
            saveState();
            const levels = reached.map(value => `${value}%`).join(", ");
            const reachedLimit = reached.includes(100);
            showToast(reachedLimit
                ? `Peringatan: batas pengeluaran harian tercapai (${levels}).`
                : `Pengingat: penggunaan batas harian mencapai ${levels}.`,
            reachedLimit ? "error" : "success");
        }
    }
}

function renderDailyHistory() {
    const tbody = byId("dailyHistoryBody");
    tbody.replaceChildren();
    const query = byId("dailySearch").value.trim().toLocaleLowerCase("id");
    const dateFilter = byId("dailyDateFilter").value;
    const monthFilter = byId("dailyMonthFilter").value;
    const filtered = state.transactions.filter(item => {
        return (!query || `${item.description} ${item.category}`.toLocaleLowerCase("id").includes(query)) &&
            (!dateFilter || item.date === dateFilter) &&
            (!monthFilter || monthKey(item.date) === monthFilter);
    }).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const expenseTotal = getDailyConsumption(filtered);
    byId("dailyHistoryCount").textContent = `${filtered.length} transaksi`;
    byId("dailyHistoryExpenseTotal").textContent = formatMoney(expenseTotal);
    byId("dailyHistoryFilterLabel").textContent = dateFilter
        ? formatDate(dateFilter, { day: "numeric", month: "long", year: "numeric" })
        : monthFilter ? formatMonth(monthFilter) : "Semua tanggal";

    if (!filtered.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "table-empty";
        cell.textContent = state.transactions.length
            ? "Tidak ada transaksi yang cocok dengan filter."
            : "Belum ada transaksi harian.";
        row.appendChild(cell);
        tbody.appendChild(row);
        return;
    }
    const dailyTotals = new Map();
    for (const transaction of filtered) {
        if (transaction.type === "expense" && !ASSET_CATEGORIES.has(transaction.category)) {
            dailyTotals.set(transaction.date, (dailyTotals.get(transaction.date) || 0) + transaction.amount);
        }
    }
    let activeDate = "";
    for (const transaction of filtered) {
        if (transaction.date !== activeDate) {
            activeDate = transaction.date;
            const groupRow = document.createElement("tr");
            groupRow.className = "daily-date-group";
            const cell = document.createElement("td");
            cell.colSpan = 5;
            const label = document.createElement("span");
            label.textContent = formatDate(activeDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
            const amount = document.createElement("strong");
            amount.textContent = `Pengeluaran hari itu: ${formatMoney(dailyTotals.get(activeDate) || 0)}`;
            cell.append(label, amount);
            groupRow.appendChild(cell);
            tbody.appendChild(groupRow);
        }
        const row = createTransactionRow(transaction, true);
        row.cells[0].querySelector(".transaction-subtitle").textContent =
            formatDate(transaction.date, { day: "numeric", month: "short", year: "numeric" });
        row.cells[2].textContent = transaction.flow === "savingDeposit"
            ? "Setoran tabungan"
            : transaction.flow === "savingWithdrawal"
                ? "Penarikan tabungan"
                : transaction.type === "income" ? "Uang masuk" : "Pengeluaran";
        tbody.appendChild(row);
    }
}

function renderDailyView() {
    if (!byId("dailyAvailableBalance")) {
        return;
    }
    const today = todayString();
    const entries = getDailyTransactions(today);
    const income = getDailyCashIn(entries);
    const cashOut = getDailyCashOut(entries);
    const consumption = getDailyConsumption(entries);
    const deposit = entries.reduce((sum, item) => sum + (item.flow === "savingDeposit" ? item.amount : 0), 0);
    const balance = income - cashOut;
    const date = new Date();
    byId("dailyDateLabel").textContent = new Intl.DateTimeFormat("id-ID", {
        weekday: "long", day: "numeric", month: "long", year: "numeric"
    }).format(date);
    byId("dailyAvailableBalance").textContent = formatMoney(balance);
    byId("dailyAvailableBalance").classList.toggle("is-negative", balance < 0);
    byId("dailyBalanceMessage").textContent = balance < 0
        ? "Pengeluaran dan setoran hari ini melebihi uang masuk."
        : entries.length
            ? "Saldo dihitung dari transaksi hari ini yang tercatat di seluruh aplikasi."
            : "Catat uang masuk untuk mulai mengelola saldo harian.";
    byId("dailyTodayIncome").textContent = formatMoney(income);
    byId("dailyTodayExpense").textContent = formatMoney(consumption);
    byId("dailyTodaySavings").textContent = formatMoney(deposit);
    byId("dailyIncomeMetric").textContent = formatMoney(income);
    byId("dailyExpenseMetric").textContent = formatMoney(consumption);

    renderDailyBudget(consumption, today);
    renderDailyChart();

    const month = monthKey(today);
    const todayDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const weekStart = new Date(todayDate);
    weekStart.setDate(weekStart.getDate() - 6);
    const weekFrom = `${weekStart.getFullYear()}-${String(weekStart.getMonth() + 1).padStart(2, "0")}-${String(weekStart.getDate()).padStart(2, "0")}`;
    const weeklyTotal = [...getDailyRangeExpenses(weekFrom, today)].reduce((sum, [, amount]) => sum + amount, 0);
    const currentMonthEntries = state.transactions.filter(item => monthKey(item.date) === month && item.date <= today);
    const monthTotal = getDailyConsumption(currentMonthEntries);
    const average = Math.round(monthTotal / date.getDate());
    const categoryTotals = new Map();
    for (const item of currentMonthEntries) {
        if (item.type === "expense" && !ASSET_CATEGORIES.has(item.category)) {
            categoryTotals.set(item.category, (categoryTotals.get(item.category) || 0) + item.amount);
        }
    }
    const largest = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1])[0];
    byId("dailyLargestCategory").textContent = largest
        ? `${largest[0]} · ${formatMoney(largest[1])}`
        : "Belum ada data";
    byId("dailyAverageExpense").textContent = formatMoney(average);
    byId("dailyWeekExpense").textContent = formatMoney(weeklyTotal);
    byId("dailyMonthExpense").textContent = formatMoney(monthTotal);
    byId("dailyRecommendation").textContent = largest
        ? `Kategori terbesar bulan ini adalah ${largest[0]}. Tinjau transaksi tersebut untuk mencari penghematan yang realistis.`
        : "Catat transaksi harian untuk melihat statistik dan rekomendasi.";

    const savings = Math.max(0, getAssetTotal("Tabungan"));
    const target = state.daily.savingTarget;
    const progress = target > 0 ? Math.min(savings / target * 100, 100) : 0;
    byId("dailySavingsTotal").textContent = formatMoney(savings);
    byId("dailySavingsTarget").value = target ? formatInputCurrency(target) : "";
    byId("dailySavingsProgress").setAttribute("aria-valuenow", String(Math.round(progress)));
    byId("dailySavingsProgressFill").style.setProperty("--progress", `${progress}%`);
    byId("dailySavingsProgressText").textContent = target
        ? `${Math.round(progress)}% dari target`
        : "Belum ada target";
    byId("dailySavingsRemaining").textContent = target
        ? savings >= target ? "Target tercapai" : `Kurang ${formatMoney(target - savings)}`
        : "—";
    renderDailyHistory();
}

function resetTransactionForm() {
    byId("transactionForm").reset();
    byId("transactionId").value = "";
    byId("transactionType").value = "expense";
    byId("transactionDate").value = todayString();
    byId("transactionFormTitle").textContent = "Tambah transaksi";
    byId("saveTransactionButton").textContent = "Simpan transaksi";
    byId("cancelEditButton").hidden = true;
    updateTransactionCategories();
    updateIncomeAllocationPreview("transactionAmount", "transactionType", "transactionAllocationPreview");
}

function resetDailyTransactionForm() {
    byId("dailyTransactionForm").reset();
    byId("dailyTransactionId").value = "";
    byId("dailyTransactionType").value = "income";
    byId("dailyTransactionDate").value = todayString();
    byId("dailyFormTitle").textContent = "Tambah transaksi harian";
    byId("saveDailyTransactionButton").textContent = "Simpan transaksi";
    byId("cancelDailyEditButton").hidden = true;
    updateDailyCategories();
    updateIncomeAllocationPreview("dailyTransactionAmount", "dailyTransactionType", "dailyAllocationPreview");
}

function editDailyTransaction(id) {
    const transaction = state.transactions.find(item => item.id === id);
    if (!transaction) {
        showToast("Transaksi tidak ditemukan.", "error");
        return;
    }
    setView("daily");
    const type = transaction.flow === "savingDeposit"
        ? "savingDeposit"
        : transaction.flow === "savingWithdrawal"
            ? "savingWithdrawal"
            : transaction.type;
    byId("dailyTransactionId").value = transaction.id;
    byId("dailyTransactionType").value = type;
    updateDailyCategories(transaction.category);
    byId("dailyTransactionAmount").value = formatInputCurrency(transaction.amount);
    updateIncomeAllocationPreview("dailyTransactionAmount", "dailyTransactionType", "dailyAllocationPreview");
    byId("dailyTransactionDate").value = transaction.date;
    byId("dailyTransactionDescription").value = transaction.description;
    byId("dailyFormTitle").textContent = "Edit transaksi harian";
    byId("saveDailyTransactionButton").textContent = "Simpan perubahan";
    byId("cancelDailyEditButton").hidden = false;
    byId("dailyTransactionDescription").focus();
}

function startPlannedIncomeEntry() {
    setView("transactions");
    byId("transactionType").value = "income";
    updateTransactionCategories();
    const isStudent = state.profile.mode === "student";
    const category = isStudent ? "Uang jajan" : "Gaji";
    byId("transactionCategory").value = category;
    byId("transactionDate").value = todayString();
    byId("transactionDescription").value = isStudent
        ? `Uang jajan ${state.profile.allowanceFrequency === "daily" ? "harian" : "bulanan"}`
        : "Gaji bulanan";
    byId("transactionAmount").value = state.profile.plannedIncome
        ? formatInputCurrency(state.profile.plannedIncome)
        : "";
    updateIncomeAllocationPreview("transactionAmount", "transactionType", "transactionAllocationPreview");
    byId("transactionId").value = "";
    byId("transactionFormTitle").textContent = "Catat pemasukan";
    byId("saveTransactionButton").textContent = "Simpan pemasukan";
    byId("cancelEditButton").hidden = true;
    byId("transactionDescription").focus();
}

function editTransaction(id) {
    const transaction = state.transactions.find(item => item.id === id);
    if (!transaction) {
        showToast("Transaksi tidak ditemukan.", "error");
        return;
    }
    if (transaction.module === "daily" || transaction.flow) {
        editDailyTransaction(id);
        return;
    }
    setView("transactions");
    byId("transactionId").value = transaction.id;
    byId("transactionType").value = transaction.type;
    updateTransactionCategories(transaction.category);
    byId("transactionDescription").value = transaction.description;
    byId("transactionAmount").value = formatInputCurrency(transaction.amount);
    updateIncomeAllocationPreview("transactionAmount", "transactionType", "transactionAllocationPreview");
    byId("transactionDate").value = transaction.date;
    byId("transactionGoal").value = transaction.goalId || "";
    byId("transactionFormTitle").textContent = "Edit transaksi";
    byId("saveTransactionButton").textContent = "Simpan perubahan";
    byId("cancelEditButton").hidden = false;
    byId("transactionDescription").focus();
}

function deleteTransaction(id) {
    const transaction = state.transactions.find(item => item.id === id);
    if (!transaction) {
        return;
    }
    if (getAssetTotal("Tabungan") - getSavingsContribution(transaction) < 0) {
        showToast("Setoran ini tidak dapat dihapus karena sudah dipakai untuk penarikan tabungan.", "error");
        return;
    }
    if (!window.confirm(`Hapus transaksi "${transaction.description}"?`)) {
        return;
    }
    state.transactions = state.transactions.filter(item => item.id !== id);
    if (saveState("Transaksi dihapus.")) {
        renderAll();
        resetTransactionForm();
        if (byId("dailyTransactionId").value === id) {
            resetDailyTransactionForm();
        }
    }
}

function filterTransactionsByMonth(month) {
    selectedCalendarDate = "";
    byId("transactionMonthFilter").value = month;
    setView("transactions");
    renderTransactions();
}

function editGoal(goal) {
    byId("goalId").value = goal.id;
    byId("goalName").value = goal.title;
    byId("goalAmount").value = formatInputCurrency(goal.target);
    byId("goalDeadline").value = goal.deadline;
    byId("goalFormTitle").textContent = "Edit target";
    byId("saveGoalButton").textContent = "Simpan perubahan";
    byId("cancelGoalEditButton").hidden = false;
    byId("goalName").focus();
}

function resetGoalForm() {
    byId("goalForm").reset();
    byId("goalId").value = "";
    byId("goalFormTitle").textContent = "Buat target baru";
    byId("saveGoalButton").textContent = "Simpan target";
    byId("cancelGoalEditButton").hidden = true;
}

function deleteGoal(goal) {
    if (!window.confirm(`Hapus target "${goal.title}"? Transaksi setoran tetap tersimpan.`)) {
        return;
    }
    state.goals = state.goals.filter(item => item.id !== goal.id);
    if (saveState("Target dihapus. Transaksi setoran tetap tersimpan.")) {
        renderAll();
        if (byId("goalId").value === goal.id) {
            resetGoalForm();
        }
    }
}

function startGoalDeposit(goal) {
    resetTransactionForm();
    setView("transactions");
    byId("transactionType").value = "expense";
    updateTransactionCategories("Tabungan");
    byId("transactionCategory").value = "Tabungan";
    updateGoalSelector();
    byId("transactionGoal").value = goal.id;
    byId("transactionDescription").value = `Setoran · ${goal.title}`;
    byId("transactionHint").textContent = "Setoran ini akan mengurangi saldo tersedia dan menambah progres target.";
    byId("transactionDescription").focus();
}

function downloadCsv() {
    if (state.transactions.length === 0) {
        showToast("Belum ada transaksi untuk diekspor.", "error");
        return;
    }
    const rows = [
        ["Tanggal", "Jenis", "Deskripsi", "Kategori", "Nominal (Rp)", "Target tabungan"],
        ...[...state.transactions]
            .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
            .map(item => {
                const goal = state.goals.find(entry => entry.id === item.goalId);
                const type = item.flow === "savingDeposit"
                    ? "Setoran tabungan"
                    : item.flow === "savingWithdrawal"
                        ? "Penarikan tabungan"
                        : item.type === "income"
                            ? "Pemasukan"
                            : ASSET_CATEGORIES.has(item.category) ? "Setoran aset" : "Pengeluaran";
                return [
                    item.date,
                    type,
                    item.description,
                    item.category,
                    String(item.amount),
                    goal ? goal.title : ""
                ];
            })
    ];
    const csv = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hsr-finance-laporan-${todayString()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Laporan CSV berhasil dibuat.");
}

function csvCell(value) {
    let text = String(value);
    if (/^[\t\r ]*[=+\-@]/.test(text)) {
        text = `'${text}`;
    }
    return `"${text.replace(/"/g, '""')}"`;
}

function bindEvents() {
    document.addEventListener("click", event => {
        const viewButton = event.target.closest("[data-view]");
        if (viewButton) {
            setView(viewButton.dataset.view);
        }
    });

    byId("quickIncomeButton").addEventListener("click", startPlannedIncomeEntry);
    byId("addPlannedIncomeButton").addEventListener("click", startPlannedIncomeEntry);
    byId("themeToggle").addEventListener("click", () => {
        state.theme = state.theme === "dark" ? "light" : "dark";
        updateTheme();
        saveState("Tema tampilan diperbarui.");
    });
    byId("mobileMenuToggle").addEventListener("click", () => {
        const isOpen = byId("sidebar").classList.toggle("is-open");
        document.querySelector(".app-shell").classList.toggle("sidebar-open", isOpen);
        byId("sidebarBackdrop").hidden = !isOpen;
        byId("mobileMenuToggle").setAttribute("aria-expanded", String(isOpen));
    });
    byId("sidebarBackdrop").addEventListener("click", closeMobileNavigation);

    byId("transactionType").addEventListener("change", () => updateTransactionCategories());
    byId("transactionType").addEventListener("change", () => {
        updateIncomeAllocationPreview("transactionAmount", "transactionType", "transactionAllocationPreview");
    });
    byId("transactionAmount").addEventListener("input", () => {
        updateIncomeAllocationPreview("transactionAmount", "transactionType", "transactionAllocationPreview");
    });
    byId("transactionCategory").addEventListener("change", updateGoalSelector);
    byId("transactionForm").addEventListener("submit", event => {
        event.preventDefault();
        const id = byId("transactionId").value;
        const description = byId("transactionDescription").value.trim();
        const amount = parseCurrency(byId("transactionAmount").value);
        const date = byId("transactionDate").value;
        const type = byId("transactionType").value;
        const category = byId("transactionCategory").value;
        const goalId = type === "expense" && category === "Tabungan"
            ? byId("transactionGoal").value
            : "";
        if (!description || description.length > 100 || !Number.isSafeInteger(amount) || amount <= 0 || !isValidDate(date) || !category) {
            showToast("Periksa deskripsi, tanggal, kategori, dan nominal transaksi.", "error");
            return;
        }
        const current = id ? state.transactions.find(item => item.id === id) : null;
        const transaction = {
            id: current ? current.id : createId(),
            type,
            amount,
            date,
            category,
            description,
            flow: "",
            module: current ? current.module : "main",
            goalId,
            createdAt: current ? current.createdAt : Date.now()
        };
        const savingsAfterEdit = getAssetTotal("Tabungan") -
            (current ? getSavingsContribution(current) : 0) +
            getSavingsContribution(transaction);
        if (savingsAfterEdit < 0) {
            showToast("Perubahan ini membuat saldo tabungan negatif. Sesuaikan penarikan terlebih dahulu.", "error");
            return;
        }
        if (current) {
            state.transactions = state.transactions.map(item => item.id === id ? transaction : item);
        } else {
            state.transactions.push(transaction);
        }
        if (saveState(current ? "Perubahan transaksi disimpan." : "Transaksi berhasil disimpan.")) {
            renderAll();
            resetTransactionForm();
        }
    });
    byId("cancelEditButton").addEventListener("click", resetTransactionForm);
    byId("dailyTransactionType").addEventListener("change", () => {
        updateDailyCategories();
        updateIncomeAllocationPreview("dailyTransactionAmount", "dailyTransactionType", "dailyAllocationPreview");
    });
    byId("dailyTransactionAmount").addEventListener("input", () => {
        updateIncomeAllocationPreview("dailyTransactionAmount", "dailyTransactionType", "dailyAllocationPreview");
    });
    byId("dailyTransactionForm").addEventListener("submit", event => {
        event.preventDefault();
        const id = byId("dailyTransactionId").value;
        const amount = parseCurrency(byId("dailyTransactionAmount").value);
        const date = byId("dailyTransactionDate").value;
        const description = byId("dailyTransactionDescription").value.trim();
        const selectedType = byId("dailyTransactionType").value;
        const selectedCategory = byId("dailyTransactionCategory").value;
        if (!description || description.length > 100 || !Number.isSafeInteger(amount) ||
            amount <= 0 || !isValidDate(date) || !selectedCategory) {
            showToast("Periksa nominal, tanggal, kategori, dan deskripsi transaksi.", "error");
            return;
        }

        const current = id ? state.transactions.find(item => item.id === id) : null;
        const flow = selectedType === "savingDeposit"
            ? "savingDeposit"
            : selectedType === "savingWithdrawal" ? "savingWithdrawal" : "";
        const type = selectedType === "expense" || flow === "savingDeposit" ? "expense" : "income";
        const category = flow === "savingDeposit"
            ? "Tabungan"
            : flow === "savingWithdrawal" ? "Penarikan tabungan" : selectedCategory;
        const savingsBeforeReplacement = getAssetTotal("Tabungan") -
            (current ? getSavingsContribution(current) : 0);
        if (flow === "savingWithdrawal" && amount > savingsBeforeReplacement) {
            showToast(`Penarikan melebihi tabungan tersedia (${formatMoney(Math.max(0, savingsBeforeReplacement))}).`, "error");
            return;
        }

        const transaction = {
            id: current ? current.id : createId(),
            type,
            amount,
            date,
            category,
            description,
            flow,
            module: current ? current.module : "daily",
            goalId: "",
            createdAt: current ? current.createdAt : Date.now()
        };
        const savingsAfterSave = savingsBeforeReplacement + getSavingsContribution(transaction);
        if (savingsAfterSave < 0) {
            showToast("Transaksi ini membuat saldo tabungan negatif. Sesuaikan penarikan terlebih dahulu.", "error");
            return;
        }
        const beforeToday = state.transactions.filter(item => item.date === todayString() && item.id !== transaction.id);
        const afterToday = date === todayString() ? [...beforeToday, transaction] : beforeToday;
        const balanceAfterSave = getDailyCashIn(afterToday) - getDailyCashOut(afterToday);
        state.transactions = current
            ? state.transactions.map(item => item.id === transaction.id ? transaction : item)
            : [...state.transactions, transaction];
        if (saveState(current ? "Perubahan transaksi harian disimpan." : "Transaksi harian berhasil disimpan.")) {
            renderAll();
            resetDailyTransactionForm();
            if (balanceAfterSave < 0) {
                showToast("Peringatan: pengeluaran dan setoran hari ini melebihi uang masuk.", "error");
            }
        }
    });
    byId("cancelDailyEditButton").addEventListener("click", resetDailyTransactionForm);
    byId("dailyBudgetForm").addEventListener("submit", event => {
        event.preventDefault();
        const raw = byId("dailyBudgetLimit").value.trim();
        const amount = raw ? parseCurrency(raw) : 0;
        if (!Number.isSafeInteger(amount) || amount < 0) {
            showToast("Masukkan batas pengeluaran harian yang valid.", "error");
            return;
        }
        state.daily.budgetLimit = amount;
        state.daily.alerts[todayString()] = [];
        if (saveState(amount ? "Batas pengeluaran harian disimpan." : "Batas pengeluaran harian dihapus.")) {
            renderDailyView();
        }
    });
    byId("dailySavingsGoalForm").addEventListener("submit", event => {
        event.preventDefault();
        const raw = byId("dailySavingsTarget").value.trim();
        const amount = raw ? parseCurrency(raw) : 0;
        if (!Number.isSafeInteger(amount) || amount < 0) {
            showToast("Masukkan target tabungan yang valid.", "error");
            return;
        }
        state.daily.savingTarget = amount;
        if (saveState(amount ? "Target tabungan harian disimpan." : "Target tabungan dihapus.")) {
            renderDailyView();
        }
    });
    byId("dailySearch").addEventListener("input", renderDailyHistory);
    byId("dailyDateFilter").addEventListener("change", renderDailyHistory);
    byId("dailyMonthFilter").addEventListener("change", renderDailyHistory);
    byId("clearDailyFiltersButton").addEventListener("click", () => {
        byId("dailySearch").value = "";
        byId("dailyDateFilter").value = "";
        byId("dailyMonthFilter").value = "";
        renderDailyHistory();
    });
    byId("transactionSearch").addEventListener("input", renderTransactions);
    byId("transactionTypeFilter").addEventListener("change", renderTransactions);
    byId("transactionCategoryFilter").addEventListener("change", renderTransactions);
    byId("transactionMonthFilter").addEventListener("change", () => {
        selectedCalendarDate = "";
        renderTransactions();
    });
    byId("clearDateFilterButton").addEventListener("click", () => {
        selectedCalendarDate = "";
        byId("transactionMonthFilter").value = "";
        renderTransactions();
    });
    byId("exportCsvButton").addEventListener("click", downloadCsv);

    byId("calendarPrevious").addEventListener("click", () => {
        calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
        renderCalendar();
    });
    byId("calendarNext").addEventListener("click", () => {
        calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
        renderCalendar();
    });
    byId("calendarToday").addEventListener("click", () => {
        const today = new Date();
        calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        renderCalendar();
    });

    byId("goalForm").addEventListener("submit", event => {
        event.preventDefault();
        const id = byId("goalId").value;
        const title = byId("goalName").value.trim();
        const target = parseCurrency(byId("goalAmount").value);
        const deadline = byId("goalDeadline").value;
        if (!title || title.length > 80 || !Number.isSafeInteger(target) || target <= 0 || (deadline && !isValidDate(deadline))) {
            showToast("Periksa nama, nominal, dan batas waktu target.", "error");
            return;
        }
        const existing = id ? state.goals.find(goal => goal.id === id) : null;
        const goal = {
            id: existing ? existing.id : createId(),
            title,
            target,
            deadline,
            createdAt: existing ? existing.createdAt : Date.now()
        };
        state.goals = existing
            ? state.goals.map(item => item.id === id ? goal : item)
            : [...state.goals, goal];
        if (saveState(existing ? "Target berhasil diperbarui." : "Target berhasil dibuat.")) {
            resetGoalForm();
            renderAll();
        }
    });
    byId("cancelGoalEditButton").addEventListener("click", resetGoalForm);

    byId("profileMode").addEventListener("change", updateProfileModeFields);
    byId("allowanceFrequency").addEventListener("change", updateProfileModeFields);
    byId("profileForm").addEventListener("submit", event => {
        event.preventDefault();
        const name = byId("profileName").value.trim();
        const rawPlannedIncome = byId("plannedIncome").value.trim();
        const plannedIncome = rawPlannedIncome ? parseCurrency(rawPlannedIncome) : 0;
        if (!name || name.length > 60 || !Number.isSafeInteger(plannedIncome) || plannedIncome < 0) {
            showToast("Periksa nama dan nominal rencana pemasukan.", "error");
            return;
        }
        state.profile = {
            name,
            mode: byId("profileMode").value === "worker" ? "worker" : "student",
            allowanceFrequency: byId("allowanceFrequency").value === "daily" ? "daily" : "monthly",
            plannedIncome
        };
        if (saveState("Profil berhasil disimpan.")) {
            updateProfileMeta();
            updateTransactionCategories();
            updateTransactionCategoryFilter();
            renderDashboard();
            renderTransactions();
            renderSettingsForms();
        }
    });

    document.querySelectorAll("[data-allocation]").forEach(input => {
        input.addEventListener("input", () => {
            updateAllocationValidation();
            updateIncomeAllocationPreview("transactionAmount", "transactionType", "transactionAllocationPreview");
            updateIncomeAllocationPreview("dailyTransactionAmount", "dailyTransactionType", "dailyAllocationPreview");
        });
    });
    byId("allocationForm").addEventListener("submit", event => {
        event.preventDefault();
        if (!updateAllocationValidation()) {
            showToast("Total pembagian harus tepat 100%.", "error");
            return;
        }
        state.allocations = Object.fromEntries(ALLOCATION_ITEMS.map(item => [
            item.key,
            Number(byId(`allocation${capitalize(item.key)}`).value)
        ]));
        if (saveState("Pembagian anggaran disimpan.")) {
            renderDashboard();
            renderSettingsForms();
        }
    });

    byId("resetDataButton").addEventListener("click", () => {
        if (!window.confirm("Hapus semua transaksi, target, profil, dan pengaturan HSR Finance dari browser ini? Data yang dihapus tidak dapat dipulihkan.")) {
            return;
        }
        state = createDefaultState();
        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch (error) {
            showToast("Data tidak dapat dihapus dari penyimpanan browser.", "error");
            return;
        }
        if (saveState("Semua data HSR Finance berhasil direset.")) {
            selectedCalendarDate = "";
            calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
            byId("transactionSearch").value = "";
            byId("transactionTypeFilter").value = "";
            byId("transactionCategoryFilter").value = "";
            byId("transactionMonthFilter").value = "";
            byId("dailySearch").value = "";
            byId("dailyDateFilter").value = "";
            byId("dailyMonthFilter").value = "";
            resetTransactionForm();
            resetDailyTransactionForm();
            resetGoalForm();
            renderSettingsForms();
            updateTheme();
            setView("dashboard");
            renderAll();
        }
    });
}

function init() {
    setupIntroSplash();
    updateTheme();
    updateDateHeading();
    byId("transactionDate").value = todayString();
    byId("dailyTransactionDate").value = todayString();
    updateDailyCategories();
    updateTransactionCategories();
    updateTransactionCategoryFilter();
    renderSettingsForms();
    bindEvents();
    setupInstallPrompt();
    renderAll();
    registerServiceWorker();

    window.addEventListener("storage", event => {
        if (event.key === STORAGE_KEY) {
            try {
                state = event.newValue ? normalizeState(JSON.parse(event.newValue)) : createDefaultState();
                updateTheme();
                renderSettingsForms();
                renderAll();
                showToast("Data diperbarui dari tab browser lain.");
            } catch (error) {
                showToast("Data dari tab lain tidak dapat dibaca.", "error");
            }
        }
    });
}

init();
