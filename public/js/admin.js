import {
  deleteApp,
  initializeApp as initializeSecondaryApp,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { auth, db, firebaseConfig, generateQrDataUrl } from "./firebase.js";
import {
  bindPasswordToggles,
  confirmDialog,
  escapeHtml,
  exportToCsv,
  formatTimestamp,
  normalizePhone,
  showToast,
} from "./ui.js";

const POINTS_PER_CUP = 10;
const REDEEM_COST_PER_CUP = 100;

let activeCashierMember = null;
let allMembersCache = [];
let allTransactionsCache = [];
let txFilterMode = "all";
let memberFilterMode = "all";

let qrScannerInstance = null;
let isScanning = false;
let scannerBusy = false;
let scanCooldown = false;
let currentFormQr = { dataUrl: "", code: "" };
let currentModalQr = { dataUrl: "", code: "" };

const TAB_TITLES = {
  dashboard: "Dashboard Utama",
  cashier: "Sistem Kasir & Pemindai QR",
  "member-form": "Tambah / Edit Member",
  members: "Daftar Member",
};

const authGate = document.getElementById("authGate");
const appShell = document.getElementById("appShell");
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");

function toggleMobileSidebar(force) {
  const open = typeof force === "boolean" ? force : !sidebar.classList.contains("open");
  sidebar.classList.toggle("open", open);
  sidebarBackdrop.classList.toggle("open", open);
}

document.getElementById("mobileMenuBtn").addEventListener("click", () => toggleMobileSidebar());
sidebarBackdrop.addEventListener("click", () => toggleMobileSidebar(false));

function switchTab(tabName) {
  if (tabName !== "cashier" && isScanning) {
    stopScanner();
  }

  document.querySelectorAll("main.content > section").forEach((sec) => {
    sec.classList.toggle("hidden", sec.id !== `tab-${tabName}`);
  });

  document.querySelectorAll(".sidebar-nav .nav-item[data-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });

  document.getElementById("topbarTitle").textContent = TAB_TITLES[tabName] || "Admin";
  toggleMobileSidebar(false);

  if (tabName === "dashboard") loadDashboard();
  if (tabName === "members") loadMembersList();
  if (tabName === "cashier" && allMembersCache.length === 0) {
    fetchMembersCache().catch(() => {});
  }
}

document.querySelectorAll(".sidebar-nav .nav-item[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.getElementById("quickCashierBtn").addEventListener("click", () => switchTab("cashier"));

document.getElementById("logoutBtn").addEventListener("click", async () => {
  if (isScanning) await stopScanner();
  await signOut(auth);
  window.location.replace("./login.html");
});

document.getElementById("mobileLogoutBtn").addEventListener("click", async () => {
  if (isScanning) await stopScanner();
  await signOut(auth);
  window.location.href = "/login.html";
});

// ========================
// AUTH GUARD & INIT
// ========================
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.replace("./login.html");
    return;
  }

  try {
    const profile = await getDoc(doc(db, "users", user.uid));
    if (!profile.exists()) {
      await signOut(auth);
      window.location.replace("./login.html");
      return;
    }
    const role = profile.data().role;
    if (role !== "admin") {
      window.location.replace(role === "customer" ? "./customer.html" : "./login.html");
      return;
    }

    // Authenticated as Admin — reveal dashboard shell
    authGate.classList.add("hidden");
    appShell.classList.remove("hidden");
    bindPasswordToggles(document);

    document.getElementById("adminDisplayName").textContent = "Administrator";
    document.getElementById("adminDisplayEmail").textContent = user.email || "Admin Up To You";
    await loadDashboard();
  } catch (err) {
    console.error(err);
    window.location.replace("./login.html");
  }
});

// ========================
// FIRESTORE HELPERS
// ========================
function mapMemberDoc(snap) {
  const d = snap.data();
  return {
    id: snap.id,
    name: d.nama_lengkap || "Member",
    email: d.email || "-",
    phone: d.no_whatsapp || "-",
    address: d.alamat || "-",
    points: Number(d.saldo_poin) || 0,
    authUid: d.auth_uid || null,
    createdAt: d.created_at || null,
  };
}

async function fetchMembersCache() {
  const snap = await getDocs(query(collection(db, "members"), orderBy("created_at", "desc")));
  allMembersCache = snap.docs.map(mapMemberDoc);
  return allMembersCache;
}

// ========================
// DASHBOARD OVERVIEW
// ========================
async function loadDashboard() {
  const tbody = document.getElementById("dashboardTxBody");
  try {
    const [members, txSnap] = await Promise.all([
      fetchMembersCache(),
      getDocs(query(collection(db, "memberTransactions"), orderBy("created_at", "desc"))),
    ]);

    const totalPoints = members.reduce((sum, m) => sum + m.points, 0);
    const readyRedeemMembers = members.filter((m) => m.points >= REDEEM_COST_PER_CUP).length;

    allTransactionsCache = txSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    let cupsSold = 0;
    let cupsRedeemed = 0;
    for (const tx of allTransactionsCache) {
      const cups = Number(tx.cups) || 0;
      if (tx.type === "redeem") cupsRedeemed += cups;
      else cupsSold += cups;
    }

    document.getElementById("kpiMembers").textContent = members.length.toLocaleString("id-ID");
    document.getElementById("kpiReadyMembersSub").textContent = `${readyRedeemMembers} siap redeem`;
    document.getElementById("kpiCupsSold").textContent = cupsSold.toLocaleString("id-ID");
    document.getElementById("kpiTxCountSub").textContent = `${allTransactionsCache.length.toLocaleString("id-ID")} total transaksi`;
    document.getElementById("kpiCupsRedeemed").textContent = cupsRedeemed.toLocaleString("id-ID");
    document.getElementById("kpiActivePoints").textContent = totalPoints.toLocaleString("id-ID");

    renderDashboardTransactions();
  } catch (err) {
    console.error(err);
    document.getElementById("dashboardTxBadge").textContent = "Gagal memuat";
    tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">Gagal memuat data Firestore. Periksa login admin &amp; rules Firestore.</td></tr>`;
  }
}

function renderDashboardTransactions() {
  const tbody = document.getElementById("dashboardTxBody");
  const membersMap = new Map(allMembersCache.map((m) => [m.id, m.name]));

  const filtered = allTransactionsCache.filter((tx) => {
    if (txFilterMode === "redeem") return tx.type === "redeem";
    if (txFilterMode === "purchase") return tx.type !== "redeem";
    return true;
  });

  document.getElementById("dashboardTxBadge").textContent = `${filtered.length.toLocaleString("id-ID")} transaksi`;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">Belum ada transaksi pada filter ini.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .slice(0, 20)
    .map((tx) => {
      const isRedeem = tx.type === "redeem";
      const delta = Number(tx.points_delta) || 0;
      const deltaText = `${delta > 0 ? "+" : ""}${delta.toLocaleString("id-ID")} poin`;
      const memberName = membersMap.get(tx.member_id) || "Member";

      return `
        <tr>
          <td>${escapeHtml(formatTimestamp(tx.created_at))}</td>
          <td>
            <strong>${escapeHtml(memberName)}</strong><br />
            <small style="color: var(--text-muted); font-family: monospace;">${escapeHtml(tx.member_id || "-")}</small>
          </td>
          <td>
            <span class="badge ${isRedeem ? "badge-accent" : "badge-success"}">
              ${isRedeem ? "Penukaran Reward" : "Pembelian Cup"}
            </span>
          </td>
          <td>${Number(tx.cups) || 0} cup</td>
          <td><strong style="color: ${isRedeem ? "var(--caramel)" : "var(--success)"};">${deltaText}</strong></td>
        </tr>
      `;
    })
    .join("");
}

document.querySelectorAll("[data-tx-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    txFilterMode = btn.dataset.txFilter;
    document.querySelectorAll("[data-tx-filter]").forEach((b) => b.classList.toggle("active", b === btn));
    renderDashboardTransactions();
  });
});

document.getElementById("refreshDashboardBtn").addEventListener("click", loadDashboard);

document.getElementById("exportTxCsvBtn").addEventListener("click", () => {
  if (allTransactionsCache.length === 0) {
    showToast("Belum ada data transaksi untuk di-export.", "error");
    return;
  }
  const membersMap = new Map(allMembersCache.map((m) => [m.id, m.name]));
  exportToCsv(
    `uptoyou-transaksi-${new Date().toISOString().slice(0, 10)}.csv`,
    ["Waktu", "ID Member", "Nama Member", "Jenis", "Jumlah Cup", "Perubahan Poin"],
    allTransactionsCache.map((tx) => [
      formatTimestamp(tx.created_at),
      tx.member_id || "",
      membersMap.get(tx.member_id) || "Member",
      tx.type === "redeem" ? "Penukaran Reward" : "Pembelian",
      Number(tx.cups) || 0,
      Number(tx.points_delta) || 0,
    ])
  );
  showToast("File CSV transaksi berhasil diunduh.", "success");
});

// ========================
// CASHIER & QR SCANNER
// ========================
const toggleCameraBtn = document.getElementById("toggleCameraBtn");
const uploadQrBtn = document.getElementById("uploadQrBtn");
const qrFileInput = document.getElementById("qrFileInput");
const qrReaderEl = document.getElementById("qrReader");
const scannerPlaceholder = document.getElementById("scannerPlaceholder");
const scannerStatus = document.getElementById("scannerStatus");

async function startScanner() {
  if (scannerBusy || isScanning) return;
  if (typeof Html5Qrcode === "undefined") {
    scannerStatus.textContent = "Library scanner belum termuat. Gunakan pencarian manual di bawah.";
    return;
  }

  scannerBusy = true;
  toggleCameraBtn.disabled = true;
  try {
    scannerPlaceholder.classList.add("hidden");
    qrReaderEl.classList.remove("hidden");
    qrScannerInstance = new Html5Qrcode("qrReader");
    await qrScannerInstance.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      async (decodedText) => {
        if (scanCooldown) return;
        scanCooldown = true;
        setTimeout(() => {
          scanCooldown = false;
        }, 2000);
        scannerStatus.textContent = `QR terbaca: ${decodedText}`;
        await lookupMember(decodedText);
      },
      () => {}
    );
    isScanning = true;
    toggleCameraBtn.textContent = "Hentikan Kamera";
    scannerStatus.textContent = "Kamera aktif. Arahkan QR member ke kotak pemindai.";
  } catch (err) {
    if (qrScannerInstance) {
      await qrScannerInstance.clear().catch(() => {});
      qrScannerInstance = null;
    }
    qrReaderEl.classList.add("hidden");
    scannerPlaceholder.classList.remove("hidden");
    isScanning = false;
    toggleCameraBtn.textContent = "Aktifkan Kamera";
    scannerStatus.textContent = `Kamera tidak tersedia (${err?.message || "izin ditolak"}). Gunakan Scan Gambar atau pencarian manual.`;
  } finally {
    scannerBusy = false;
    toggleCameraBtn.disabled = false;
  }
}

async function stopScanner() {
  if (scannerBusy || !qrScannerInstance) return;
  scannerBusy = true;
  toggleCameraBtn.disabled = true;
  try {
    if (isScanning) {
      await qrScannerInstance.stop().catch(() => {});
    }
    await qrScannerInstance.clear().catch(() => {});
  } finally {
    qrScannerInstance = null;
    isScanning = false;
    scannerBusy = false;
    toggleCameraBtn.disabled = false;
    qrReaderEl.classList.add("hidden");
    qrReaderEl.replaceChildren();
    scannerPlaceholder.classList.remove("hidden");
    toggleCameraBtn.textContent = "Aktifkan Kamera";
    scannerStatus.textContent = "Kamera dihentikan.";
  }
}

toggleCameraBtn.addEventListener("click", () => {
  if (isScanning) stopScanner();
  else startScanner();
});

uploadQrBtn.addEventListener("click", () => {
  qrFileInput.value = "";
  qrFileInput.click();
});

qrFileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (typeof Html5Qrcode === "undefined") {
    showToast("Library pemindai QR belum tersedia.", "error");
    return;
  }
  try {
    scannerStatus.textContent = "Membaca QR dari gambar...";
    const fileScanner = new Html5Qrcode("qrFileTempReader");
    const decodedText = await fileScanner.scanFile(file, false);
    await fileScanner.clear().catch(() => {});
    scannerStatus.textContent = `QR terbaca dari gambar: ${decodedText}`;
    await lookupMember(decodedText);
  } catch (err) {
    console.error(err);
    scannerStatus.textContent = "Tidak ada kode QR yang terbaca pada gambar tersebut.";
    showToast("QR tidak terbaca pada gambar.", "error");
  }
});

async function lookupMember(rawQuery) {
  let qText = String(rawQuery || "").trim();
  if (!qText) return;

  if (qText.startsWith("{")) {
    try {
      const parsed = JSON.parse(qText);
      qText = String(parsed.member_id || parsed.memberCode || parsed.id || qText).trim();
    } catch {
      // keep raw
    }
  }

  const resultsBox = document.getElementById("manualResults");
  resultsBox.classList.add("hidden");
  resultsBox.innerHTML = "";

  try {
    const directSnap = await getDoc(doc(db, "members", qText));
    if (directSnap.exists()) {
      const member = mapMemberDoc(directSnap);
      selectCashierMember(member);
      showToast(`Member ditemukan: ${member.name}`, "success");
      return;
    }

    if (allMembersCache.length === 0) {
      await fetchMembersCache();
    }

    const qLower = qText.toLowerCase();
    const qDigits = normalizePhone(qText);

    const matches = allMembersCache.filter((m) => {
      const phoneNorm = normalizePhone(m.phone);
      return (
        m.id.toLowerCase().includes(qLower) ||
        m.name.toLowerCase().includes(qLower) ||
        m.email.toLowerCase().includes(qLower) ||
        (qDigits && phoneNorm.includes(qDigits))
      );
    });

    if (matches.length === 0) {
      showToast("Member tidak ditemukan. Periksa QR atau kata kunci.", "error");
      return;
    }

    if (matches.length === 1) {
      selectCashierMember(matches[0]);
      showToast(`Member ditemukan: ${matches[0].name}`, "success");
      return;
    }

    resultsBox.classList.remove("hidden");
    resultsBox.innerHTML = matches
      .slice(0, 8)
      .map(
        (m) => `
        <button type="button" class="manual-result-item" data-pick-id="${escapeHtml(m.id)}">
          <div>
            <strong>${escapeHtml(m.name)}</strong>
            <div style="font-size: 12px; color: var(--text-muted);">${escapeHtml(m.id)} &middot; ${escapeHtml(m.phone)}</div>
          </div>
          <span class="badge badge-success">${m.points} poin</span>
        </button>
      `
      )
      .join("");

    resultsBox.querySelectorAll("[data-pick-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const picked = matches.find((item) => item.id === btn.dataset.pickId);
        if (picked) {
          selectCashierMember(picked);
          resultsBox.classList.add("hidden");
        }
      });
    });
  } catch (err) {
    console.error(err);
    showToast("Gagal mencari data member. Periksa koneksi & Firestore rules.", "error");
  }
}

document.getElementById("manualSearchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = document.getElementById("manualSearchInput").value.trim();
  if (!q) return;
  lookupMember(q);
});

document.getElementById("resetCashierMemberBtn").addEventListener("click", () => {
  activeCashierMember = null;
  document.getElementById("cashierMemberPanel").classList.add("hidden");
  document.getElementById("cashierEmptyState").classList.remove("hidden");
  document.getElementById("manualSearchInput").value = "";
});

async function loadCashierMemberHistory(memberId) {
  const listEl = document.getElementById("cashierMemberHistoryList");
  listEl.textContent = "Memuat riwayat...";
  try {
    const q = query(collection(db, "memberTransactions"), where("member_id", "==", memberId));
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => d.data())
      .sort((a, b) => (b.created_at?.toMillis?.() || 0) - (a.created_at?.toMillis?.() || 0))
      .slice(0, 3);

    if (items.length === 0) {
      listEl.textContent = "Belum ada riwayat transaksi.";
      return;
    }

    listEl.innerHTML = items
      .map((tx) => {
        const isRedeem = tx.type === "redeem";
        const delta = Number(tx.points_delta) || 0;
        return `
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; background: var(--cream); border-radius: 8px;">
            <span>
              <strong style="color: var(--espresso);">${isRedeem ? `Redeem ${tx.cups} cup` : `Beli ${tx.cups} cup`}</strong>
              <small style="display: block; color: var(--text-muted);">${escapeHtml(formatTimestamp(tx.created_at))}</small>
            </span>
            <strong style="color: ${isRedeem ? "var(--caramel)" : "var(--success)"};">${delta > 0 ? "+" : ""}${delta} poin</strong>
          </div>
        `;
      })
      .join("");
  } catch {
    listEl.textContent = "Riwayat member tidak dapat dimuat.";
  }
}

function selectCashierMember(member) {
  activeCashierMember = member;
  document.getElementById("cashierEmptyState").classList.add("hidden");
  document.getElementById("cashierMemberPanel").classList.remove("hidden");
  document.getElementById("cashierFeedback").classList.add("hidden");
  renderCashierMember();
  loadCashierMemberHistory(member.id);
}

function renderCashierMember() {
  if (!activeCashierMember) return;
  const m = activeCashierMember;
  const redeemableCount = Math.floor(m.points / REDEEM_COST_PER_CUP);
  const progressPct = Math.min(100, Math.round(((m.points % REDEEM_COST_PER_CUP) / REDEEM_COST_PER_CUP) * 100));
  const displayPct = redeemableCount > 0 && m.points % REDEEM_COST_PER_CUP === 0 ? 100 : progressPct;

  document.getElementById("cashierMemberCode").textContent = m.id;
  document.getElementById("cashierMemberName").textContent = m.name;
  document.getElementById("cashierMemberPhone").textContent = `${m.phone} · ${m.email}`;
  document.getElementById("cashierMemberPoints").textContent = m.points.toLocaleString("id-ID");

  document.getElementById("cashierProgressFill").style.width = `${displayPct}%`;
  document.getElementById("cashierProgressLabel").textContent =
    redeemableCount > 0
      ? `Siap klaim ${redeemableCount} Free Cup`
      : `Butuh ${REDEEM_COST_PER_CUP - m.points} poin lagi untuk 1 Free Cup`;

  const badge = document.getElementById("cashierRedeemBadge");
  badge.textContent = `${redeemableCount} Free Cup tersedia`;
  badge.className = `badge ${redeemableCount > 0 ? "badge-success" : "badge-neutral"}`;

  refreshTransactionButtonLabels();
}

function refreshTransactionButtonLabels() {
  const earnCups = Math.max(1, Number(document.getElementById("earnCupsInput").value) || 1);
  document.getElementById("earnSubmitLabel").textContent = `Tambah +${earnCups * POINTS_PER_CUP} Poin`;

  const redeemCups = Math.max(1, Number(document.getElementById("redeemCupsInput").value) || 1);
  const redeemCost = redeemCups * REDEEM_COST_PER_CUP;
  const redeemBtn = document.getElementById("btnRedeemSubmit");
  document.getElementById("redeemSubmitLabel").textContent = `Tukar ${redeemCups} Free Cup (-${redeemCost} poin)`;

  if (activeCashierMember) {
    redeemBtn.disabled = activeCashierMember.points < redeemCost;
  }
}

document.querySelectorAll("[data-cup-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.getElementById("earnCupsInput").value = btn.dataset.cupPreset;
    refreshTransactionButtonLabels();
  });
});

document.getElementById("earnCupsInput").addEventListener("input", refreshTransactionButtonLabels);
document.getElementById("redeemCupsInput").addEventListener("input", refreshTransactionButtonLabels);

async function submitCashierTransaction(kind) {
  if (!activeCashierMember) return;
  const cupsInput = document.getElementById(kind === "purchase" ? "earnCupsInput" : "redeemCupsInput");
  const cups = Number.parseInt(cupsInput.value, 10);
  const feedbackEl = document.getElementById("cashierFeedback");
  const btn = document.getElementById(kind === "purchase" ? "btnEarnSubmit" : "btnRedeemSubmit");

  if (!Number.isInteger(cups) || cups < 1) {
    feedbackEl.textContent = "Jumlah cup minimal 1.";
    feedbackEl.className = "inline-alert error";
    return;
  }

  const pointsDelta = kind === "purchase" ? cups * POINTS_PER_CUP : -(cups * REDEEM_COST_PER_CUP);
  const memberId = activeCashierMember.id;
  btn.disabled = true;

  try {
    const txRef = doc(collection(db, "memberTransactions"));
    const nextPoints = await runTransaction(db, async (transaction) => {
      const memberRef = doc(db, "members", memberId);
      const snap = await transaction.get(memberRef);
      if (!snap.exists()) throw new Error("MEMBER_NOT_FOUND");
      const data = snap.data();
      const currentPoints = Number(data.saldo_poin) || 0;
      const updatedPoints = currentPoints + pointsDelta;
      if (updatedPoints < 0) throw new Error("INSUFFICIENT_POINTS");

      transaction.update(memberRef, { saldo_poin: updatedPoints });
      transaction.set(txRef, {
        auth_uid: data.auth_uid || null,
        member_id: memberId,
        type: kind,
        cups,
        points_delta: pointsDelta,
        created_at: serverTimestamp(),
      });
      return updatedPoints;
    });

    activeCashierMember = { ...activeCashierMember, points: nextPoints };
    const cachedIdx = allMembersCache.findIndex((m) => m.id === memberId);
    if (cachedIdx !== -1) allMembersCache[cachedIdx] = activeCashierMember;

    renderCashierMember();
    loadCashierMemberHistory(memberId);

    const msg =
      kind === "purchase"
        ? `Berhasil menambah +${pointsDelta} poin untuk ${activeCashierMember.name}.`
        : `Berhasil redeem ${cups} Free Cup (${pointsDelta} poin).`;
    feedbackEl.textContent = msg;
    feedbackEl.className = "inline-alert success";
    showToast(msg, "success");
  } catch (err) {
    console.error(err);
    const errMsg =
      err.message === "INSUFFICIENT_POINTS"
        ? `Poin tidak mencukupi. Dibutuhkan ${Math.abs(pointsDelta)} poin.`
        : "Gagal memproses transaksi Firestore.";
    feedbackEl.textContent = errMsg;
    feedbackEl.className = "inline-alert error";
    showToast(errMsg, "error");
  } finally {
    btn.disabled = false;
    refreshTransactionButtonLabels();
  }
}

document.getElementById("btnEarnSubmit").addEventListener("click", () => submitCashierTransaction("purchase"));
document.getElementById("btnRedeemSubmit").addEventListener("click", () => submitCashierTransaction("redeem"));

// ========================
// ADD / EDIT MEMBER FORM
// ========================
const memberForm = document.getElementById("memberForm");
const editMemberId = document.getElementById("editMemberId");
const mfName = document.getElementById("mfName");
const mfEmail = document.getElementById("mfEmail");
const mfEmailHint = document.getElementById("mfEmailHint");
const mfPhone = document.getElementById("mfPhone");
const mfAddress = document.getElementById("mfAddress");
const mfPasswordField = document.getElementById("mfPasswordField");
const mfPassword = document.getElementById("mfPassword");
const mfCancelBtn = document.getElementById("mfCancelBtn");
const memberFormMessage = document.getElementById("memberFormMessage");

function updateLiveCardPreview() {
  document.getElementById("previewCardName").textContent = mfName.value.trim() || "Nama Pelanggan";
}

mfName.addEventListener("input", updateLiveCardPreview);
mfPhone.addEventListener("input", updateLiveCardPreview);

function createMemberId() {
  const now = new Date();
  const monthYear = `${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getFullYear()).slice(-2)}`;
  return `UTY-${monthYear}-${Math.floor(1000 + Math.random() * 9000)}`;
}

async function createMemberAccount(memberData, password) {
  const secondaryApp = initializeSecondaryApp(firebaseConfig, `member-auth-${crypto.randomUUID()}`);
  const secondaryAuth = getAuth(secondaryApp);
  let newUser = null;

  try {
    const credential = await createUserWithEmailAndPassword(secondaryAuth, memberData.email, password);
    newUser = credential.user;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const id = createMemberId();
      try {
        await runTransaction(db, async (transaction) => {
          const memberRef = doc(db, "members", id);
          const existing = await transaction.get(memberRef);
          if (existing.exists()) {
            const err = new Error("MEMBER_ID_COLLISION");
            err.code = "member/id-collision";
            throw err;
          }
          transaction.set(doc(db, "users", newUser.uid), {
            role: "customer",
            member_id: id,
            email: newUser.email,
          });
          transaction.set(memberRef, {
            ...memberData,
            auth_uid: newUser.uid,
            saldo_poin: 0,
            created_at: serverTimestamp(),
          });
        });
        return id;
      } catch (err) {
        if (err.code !== "member/id-collision") throw err;
      }
    }
    throw new Error("MEMBER_ID_ALLOCATION_FAILED");
  } catch (err) {
    if (newUser) {
      try {
        await deleteUser(newUser);
      } catch (cleanupErr) {
        console.error(cleanupErr);
      }
    }
    throw err;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

function resetMemberForm() {
  editMemberId.value = "";
  memberForm.reset();
  mfEmail.readOnly = false;
  mfEmailHint.classList.add("hidden");
  mfPasswordField.classList.remove("hidden");
  mfPassword.required = true;
  document.getElementById("memberFormHeading").textContent = "Daftarkan Member Baru";
  document.getElementById("mfSubmitLabel").textContent = "Simpan Member";
  mfCancelBtn.classList.add("hidden");
  memberFormMessage.classList.add("hidden");
  document.getElementById("previewCardQr").classList.add("hidden");
  document.getElementById("previewCardQrPlaceholder").classList.remove("hidden");
  document.getElementById("previewCardActions").classList.add("hidden");
  document.getElementById("previewCardMemberId").textContent = "ID: UTY-XXXX-XXXX";
  currentFormQr = { dataUrl: "", code: "" };
  updateLiveCardPreview();
}

mfCancelBtn.addEventListener("click", resetMemberForm);

async function showFormCardQr(memberCode) {
  const dataUrl = await generateQrDataUrl(memberCode);
  currentFormQr = { dataUrl, code: memberCode };
  document.getElementById("previewCardMemberId").textContent = `ID: ${memberCode}`;
  const img = document.getElementById("previewCardQr");
  img.src = dataUrl;
  img.classList.remove("hidden");
  document.getElementById("previewCardQrPlaceholder").classList.add("hidden");
  document.getElementById("previewCardActions").classList.remove("hidden");
}

function startEditMember(member) {
  switchTab("member-form");
  editMemberId.value = member.id;
  mfName.value = member.name;
  mfEmail.value = member.email;
  mfEmail.readOnly = Boolean(member.authUid);
  mfEmailHint.classList.toggle("hidden", !member.authUid);
  mfPhone.value = member.phone;
  mfAddress.value = member.address;
  mfPasswordField.classList.add("hidden");
  mfPassword.required = false;
  document.getElementById("memberFormHeading").textContent = `Edit Member: ${member.id}`;
  document.getElementById("mfSubmitLabel").textContent = "Simpan Perubahan";
  mfCancelBtn.classList.remove("hidden");
  memberFormMessage.classList.add("hidden");
  updateLiveCardPreview();
  showFormCardQr(member.id);
}

memberForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const isEdit = Boolean(editMemberId.value);
  const submitBtn = document.getElementById("mfSubmitBtn");
  submitBtn.disabled = true;

  const memberPayload = {
    nama_lengkap: mfName.value.trim(),
    email: mfEmail.value.trim(),
    no_whatsapp: mfPhone.value.trim(),
    alamat: mfAddress.value.trim(),
  };

  try {
    if (isEdit) {
      const id = editMemberId.value;
      await updateDoc(doc(db, "members", id), memberPayload);
      memberFormMessage.textContent = `Data member ${memberPayload.nama_lengkap} (${id}) berhasil diperbarui.`;
      memberFormMessage.className = "inline-alert success";
      showToast(memberFormMessage.textContent, "success");
      await showFormCardQr(id);
    } else {
      const newId = await createMemberAccount(memberPayload, mfPassword.value);
      memberForm.reset();
      mfName.value = memberPayload.nama_lengkap;
      mfPhone.value = memberPayload.no_whatsapp;
      updateLiveCardPreview();
      await showFormCardQr(newId);
      memberFormMessage.textContent = `Member baru ${memberPayload.nama_lengkap} (${newId}) berhasil dibuat!`;
      memberFormMessage.className = "inline-alert success";
      showToast(memberFormMessage.textContent, "success");
    }
    await fetchMembersCache();
  } catch (err) {
    console.error(err);
    const message =
      err.code === "auth/email-already-in-use"
        ? "Email sudah digunakan akun lain. Gunakan email yang berbeda."
        : err.code === "auth/weak-password"
          ? "Password terlalu lemah. Gunakan minimal 6 karakter."
          : "Data gagal disimpan. Periksa koneksi, Authentication, dan aturan Firestore.";
    memberFormMessage.textContent = message;
    memberFormMessage.className = "inline-alert error";
  } finally {
    submitBtn.disabled = false;
  }
});

function printCardElement(el) {
  const cardStack = el.closest(".member-card-stack") || el;
  const backCard = cardStack.querySelector(".member-card-premium.mc-back");
  if (!backCard) {
    showToast("Sisi belakang kartu belum tersedia untuk dicetak.", "error");
    return;
  }

  const sheet = document.createElement("div");
  sheet.className = "print-card-sheet is-print-target";

  const frontClone = el.cloneNode(true);
  frontClone.className = "member-card-summary member-card-sheet-card";
  frontClone.removeAttribute("id");
  const backClone = backCard.cloneNode(true);
  backClone.className = "member-card-premium mc-back member-card-sheet-card";
  sheet.append(frontClone, backClone);
  sheet.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
  document.body.appendChild(sheet);

  window.print();
  setTimeout(() => sheet.remove(), 500);
}

document.getElementById("btnPrintFormCard").addEventListener("click", () => {
  printCardElement(document.getElementById("formCardPreview"));
});

function showAdminQrZoom(qr) {
  if (!qr?.dataUrl) {
    showToast("QR member belum tersedia.", "error");
    return;
  }

  document.getElementById("adminQrZoomImage").src = qr.dataUrl;
  document.getElementById("adminQrZoomCode").textContent = qr.code ? `ID Member: ${qr.code}` : "";
  document.getElementById("adminQrZoomModal").classList.remove("hidden");
}

const adminQrZoomModal = document.getElementById("adminQrZoomModal");
document.getElementById("btnExpandFormQr").addEventListener("click", () => showAdminQrZoom(currentFormQr));
document.getElementById("btnExpandModalQr").addEventListener("click", () => showAdminQrZoom(currentModalQr));
document.getElementById("closeAdminQrZoom").addEventListener("click", () => adminQrZoomModal.classList.add("hidden"));
adminQrZoomModal.addEventListener("click", (event) => {
  if (event.target === adminQrZoomModal) adminQrZoomModal.classList.add("hidden");
});

// ========================
// MEMBERS DIRECTORY TABLE
// ========================
function getFilteredMembers(filterText = "") {
  const qLower = filterText.trim().toLowerCase();
  const qDigits = normalizePhone(filterText);

  return allMembersCache.filter((m) => {
    if (memberFilterMode === "redeemable" && m.points < REDEEM_COST_PER_CUP) {
      return false;
    }
    if (!qLower) return true;
    return (
      m.id.toLowerCase().includes(qLower) ||
      m.name.toLowerCase().includes(qLower) ||
      m.email.toLowerCase().includes(qLower) ||
      (qDigits && normalizePhone(m.phone).includes(qDigits))
    );
  });
}

function renderMembersTable(filterText = "") {
  const tbody = document.getElementById("membersTableBody");
  const list = getFilteredMembers(filterText);

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Tidak ada data member yang sesuai.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map(
      (m) => `
      <tr>
        <td>
          <strong>${escapeHtml(m.name)}</strong><br />
          <small style="font-family: monospace; color: var(--caramel); font-weight: 700;">${escapeHtml(m.id)}</small>
        </td>
        <td>
          <div>${escapeHtml(m.phone)}</div>
          <small style="color: var(--text-muted);">${escapeHtml(m.email)}</small>
        </td>
        <td style="max-width: 220px;">${escapeHtml(m.address)}</td>
        <td><span class="badge ${m.points >= REDEEM_COST_PER_CUP ? "badge-accent" : "badge-success"}">${m.points.toLocaleString("id-ID")} poin</span></td>
        <td>${escapeHtml(formatTimestamp(m.createdAt, false))}</td>
        <td>
          <div class="action-row">
            <button type="button" class="icon-btn" title="Lihat Kartu & QR" data-action="card" data-id="${escapeHtml(m.id)}">
              <span class="icon"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3z"/></svg></span>
            </button>
            <button type="button" class="icon-btn" title="Buka di Kasir" data-action="cashier" data-id="${escapeHtml(m.id)}">
              <span class="icon"><svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></span>
            </button>
            <button type="button" class="icon-btn" title="Edit Member" data-action="edit" data-id="${escapeHtml(m.id)}">
              <span class="icon"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></span>
            </button>
            <button type="button" class="icon-btn danger" title="Hapus Member" data-action="delete" data-id="${escapeHtml(m.id)}">
              <span class="icon"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></span>
            </button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");
}

async function loadMembersList() {
  const tbody = document.getElementById("membersTableBody");
  tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Mengambil data member...</td></tr>`;
  try {
    await fetchMembersCache();
    renderMembersTable(document.getElementById("membersSearchInput").value);
  } catch (err) {
    console.error(err);
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Gagal memuat data member. Periksa aturan Firestore.</td></tr>`;
  }
}

document.getElementById("membersSearchInput").addEventListener("input", (e) => {
  renderMembersTable(e.target.value);
});

document.querySelectorAll("[data-member-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    memberFilterMode = btn.dataset.memberFilter;
    document.querySelectorAll("[data-member-filter]").forEach((b) => b.classList.toggle("active", b === btn));
    renderMembersTable(document.getElementById("membersSearchInput").value);
  });
});

document.getElementById("refreshMembersBtn").addEventListener("click", loadMembersList);

document.getElementById("exportMembersCsvBtn").addEventListener("click", () => {
  const list = getFilteredMembers(document.getElementById("membersSearchInput").value);
  if (list.length === 0) {
    showToast("Tidak ada data member untuk di-export.", "error");
    return;
  }
  exportToCsv(
    `uptoyou-members-${new Date().toISOString().slice(0, 10)}.csv`,
    ["ID Member", "Nama Lengkap", "Email", "No. WhatsApp", "Alamat", "Saldo Poin", "Tanggal Gabung"],
    list.map((m) => [
      m.id,
      m.name,
      m.email,
      m.phone,
      m.address,
      m.points,
      formatTimestamp(m.createdAt, false),
    ])
  );
  showToast("File CSV member berhasil diunduh.", "success");
});

document.getElementById("membersTableBody").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const id = btn.dataset.id;
  const member = allMembersCache.find((m) => m.id === id);
  if (!member) return;

  const action = btn.dataset.action;
  if (action === "card") {
    openMemberCardModal(member);
  } else if (action === "cashier") {
    switchTab("cashier");
    selectCashierMember(member);
  } else if (action === "edit") {
    startEditMember(member);
  } else if (action === "delete") {
    const authNote = member.authUid
      ? " Catatan: Hapus juga akun loginnya di Firebase Console Authentication agar email bisa dipakai ulang."
      : "";
    const ok = await confirmDialog({
      title: "Hapus Member",
      message: `Yakin ingin menghapus data member ${member.name} (${member.id})? Tindakan ini tidak dapat dibatalkan.${authNote}`,
      confirmText: "Ya, Hapus",
      danger: true,
    });
    if (!ok) return;

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "members", member.id));
      if (member.authUid) batch.delete(doc(db, "users", member.authUid));
      await batch.commit();
      showToast(`Data member ${member.name} berhasil dihapus.`, "success");
      await loadMembersList();
    } catch (err) {
      console.error(err);
      showToast("Gagal menghapus data member. Periksa aturan Firestore.", "error");
    }
  }
});

// ========================
// CARD MODAL
// ========================
const cardModal = document.getElementById("cardModal");

async function openMemberCardModal(member) {
  document.getElementById("modalCardName").textContent = member.name;
  document.getElementById("modalCardMemberId").textContent = `ID: ${member.id}`;
  cardModal.classList.remove("hidden");

  const dataUrl = await generateQrDataUrl(member.id);
  document.getElementById("modalCardQr").src = dataUrl;
  currentModalQr = { dataUrl, code: member.id };
}

document.getElementById("closeCardModal").addEventListener("click", () => cardModal.classList.add("hidden"));
cardModal.addEventListener("click", (e) => {
  if (e.target === cardModal) cardModal.classList.add("hidden");
});

document.getElementById("btnPrintModalCard").addEventListener("click", () => {
  printCardElement(document.getElementById("modalMemberCard"));
});
