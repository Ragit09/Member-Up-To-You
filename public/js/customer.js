import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signOut,
  updatePassword,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { auth, db, generateQrDataUrl } from "./firebase.js";
import {
  bindPasswordToggles,
  downloadDataUrl,
  escapeHtml,
  formatTimestamp,
  showToast,
} from "./ui.js";

const REDEEM_COST = 100;
const POINTS_PER_CUP = 10;

let currentUser = null;
let currentMemberId = null;
let currentQrDataUrl = "";

const TAB_TITLES = {
  dashboard: "Dashboard",
  card: "Kartu Digital",
  rewards: "Reward Saya",
  profile: "Profil & Password",
};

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
  document.querySelectorAll("main.content > section").forEach((sec) => {
    sec.classList.toggle("hidden", sec.id !== `tab-${tabName}`);
  });
  document.querySelectorAll(".sidebar-nav .nav-item[data-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.getElementById("topbarTitle").textContent = TAB_TITLES[tabName] || "Member";
  toggleMobileSidebar(false);
}

document.querySelectorAll(".sidebar-nav .nav-item[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.getElementById("quickShowCardBtn").addEventListener("click", () => switchTab("card"));
document.getElementById("rewardGoCardBtn").addEventListener("click", () => switchTab("card"));

document.getElementById("logoutBtn").addEventListener("click", async () => {
  await signOut(auth);
  window.location.replace("./index.html");
});
document.getElementById("mobileLogoutBtn").addEventListener("click", async () => {
  await signOut(auth);
  window.location.href = "/login.html";
});

// ========================
// AUTH GUARD & DATA LOAD
// ========================
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.replace("./login.html");
    return;
  }

  currentUser = user;
  bindPasswordToggles(document);

  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists() || userSnap.data().role !== "customer") {
      window.location.replace(userSnap.data()?.role === "admin" ? "./admin.html" : "./login.html");
      return;
    }

    const memberId = userSnap.data().member_id;
    currentMemberId = memberId;
    const memberSnap = await getDoc(doc(db, "members", memberId));
    if (!memberSnap.exists()) {
      throw new Error("Data member tidak ditemukan.");
    }

    const member = memberSnap.data();
    const name = member.nama_lengkap || "Member";
    const email = member.email || user.email || "-";
    const phone = member.no_whatsapp || "-";
    const address = member.alamat || "-";
    const points = Number(member.saldo_poin) || 0;

    currentQrDataUrl = await generateQrDataUrl(memberId);

    renderMemberProfile({ memberId, name, email, phone, address, points });

    try {
      const txQuery = query(collection(db, "memberTransactions"), where("auth_uid", "==", user.uid));
      const txSnap = await getDocs(txQuery);
      renderTransactions(txSnap.docs);
    } catch (txErr) {
      console.error(txErr);
      document.getElementById("memberTxBody").innerHTML =
        `<tr><td colspan="4" class="empty-cell">Riwayat transaksi belum dapat dimuat.</td></tr>`;
    }
  } catch (err) {
    console.error(err);
    showToast("Gagal memuat data member.", "error");
  }
});

function renderMemberProfile({ memberId, name, email, phone, address, points }) {
  const readyCups = Math.floor(points / REDEEM_COST);
  const remainder = points % REDEEM_COST;
  const pct = readyCups > 0 && remainder === 0 ? 100 : Math.min(100, Math.round((remainder / REDEEM_COST) * 100));

  document.getElementById("sidebarMemberName").textContent = name;
  document.getElementById("sidebarMemberCode").textContent = memberId;
  document.getElementById("greetingName").textContent = name.split(" ")[0];

  document.getElementById("statPoints").textContent = points.toLocaleString("id-ID");
  document.getElementById("statReadyReward").textContent = `${readyCups} free cup siap klaim`;

  document.getElementById("dashProgressText").textContent =
    readyCups > 0
      ? `Kamu punya ${readyCups} Free Cup yang bisa langsung ditukar!`
      : `Kumpulkan ${REDEEM_COST - points} poin lagi untuk 1 Free Cup`;
  document.getElementById("dashProgressBadge").textContent = `${points} / ${REDEEM_COST} Poin`;
  document.getElementById("dashProgressFill").style.width = `${pct}%`;

  // Card
  document.getElementById("cardName").textContent = name;
  document.getElementById("cardMemberId").textContent = `ID: ${memberId}`;
  document.getElementById("cardQrImg").src = currentQrDataUrl;

  document.getElementById("brightQrImg").src = currentQrDataUrl;
  document.getElementById("brightQrName").textContent = name;

  // Rewards
  document.getElementById("rewardStatusHeading").textContent = `${points.toLocaleString("id-ID")} Poin Tersedia`;
  document.getElementById("rewardStatusSub").textContent =
    readyCups > 0
      ? `Selamat! Kamu bisa menukarkan ${readyCups} Free Cup sekarang di kasir.`
      : `Kurang ${REDEEM_COST - points} poin lagi (${Math.ceil((REDEEM_COST - points) / POINTS_PER_CUP)} cup) untuk mendapatkan 1 Free Cup.`;

  // Profile
  document.getElementById("profCode").textContent = memberId;
  document.getElementById("profName").textContent = name;
  document.getElementById("profEmail").textContent = email;
  document.getElementById("profPhone").textContent = phone;
  document.getElementById("profAddress").textContent = address;

  // Mobile Card
  document.getElementById("mobileMemberName").textContent = name;
  document.getElementById("mobileMemberPoints").textContent = points.toLocaleString("id-ID");
  document.getElementById("mobileMemberQr").src = currentQrDataUrl;

  // Desktop Card
  document.getElementById("desktopMemberName").textContent = name;
  document.getElementById("desktopMemberId").textContent = `ID Card: ${memberId}`;
  document.getElementById("desktopMemberQr").src = currentQrDataUrl;

  // Summary Card
  document.getElementById("summaryCardName").textContent = name;
  document.getElementById("summaryCardMemberId").textContent = `ID: ${memberId}`;
  document.getElementById("summaryCardQrImg").src = currentQrDataUrl;
}

function renderTransactions(docs) {
  const transactions = docs.map((d) => d.data());
  transactions.sort((a, b) => (b.created_at?.toMillis?.() || 0) - (a.created_at?.toMillis?.() || 0));

  let redeemedCups = 0;
  let boughtCups = 0;
  for (const tx of transactions) {
    const cups = Number(tx.cups) || 0;
    if (tx.type === "redeem") redeemedCups += cups;
    else boughtCups += cups;
  }

  document.getElementById("statRedeemed").textContent = redeemedCups.toLocaleString("id-ID");
  document.getElementById("statTxCount").textContent = transactions.length.toLocaleString("id-ID");
  document.getElementById("statCupsBought").textContent = `${boughtCups.toLocaleString("id-ID")} cup dibeli`;
  document.getElementById("txCountBadge").textContent = `${transactions.length.toLocaleString("id-ID")} transaksi`;

  const tbody = document.getElementById("memberTxBody");
  if (transactions.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-cell">Belum ada aktivitas transaksi tercatat.</td></tr>`;
    return;
  }

  tbody.innerHTML = transactions
    .slice(0, 20)
    .map((tx) => {
      const isRedeem = tx.type === "redeem";
      const delta = Number(tx.points_delta) || 0;
      const deltaText = `${delta > 0 ? "+" : ""}${delta.toLocaleString("id-ID")} poin`;
      return `
        <tr>
          <td>${escapeHtml(formatTimestamp(tx.created_at))}</td>
          <td>
            <span class="badge ${isRedeem ? "badge-accent" : "badge-success"}">
              ${isRedeem ? "Tukar Free Cup" : "Pembelian Cup"}
            </span>
          </td>
          <td>${Number(tx.cups) || 0} cup</td>
          <td><strong style="color: ${isRedeem ? "var(--caramel)" : "var(--success)"};">${deltaText}</strong></td>
        </tr>
      `;
    })
    .join("");
}

// Card Actions
document.getElementById("copyCodeBtn").addEventListener("click", async () => {
  if (!currentMemberId) return;
  try {
    await navigator.clipboard.writeText(currentMemberId);
    showToast(`ID Member ${currentMemberId} disalin.`, "success");
  } catch {
    showToast(`ID Member: ${currentMemberId}`);
  }
});

const brightQrModal = document.getElementById("brightQrModal");
document.getElementById("openBrightQrBtn").addEventListener("click", () => brightQrModal.classList.remove("hidden"));
document.getElementById("closeBrightQr").addEventListener("click", () => brightQrModal.classList.add("hidden"));
brightQrModal.addEventListener("click", (e) => {
  if (e.target === brightQrModal) brightQrModal.classList.add("hidden");
});

// document.getElementById("downloadMyQrBtn").addEventListener("click", () => {
//   if (!currentQrDataUrl) return;
//   downloadDataUrl(currentQrDataUrl, `${currentMemberId || "member"}-qr.png`);
// });

function createMemberCardSheet() {
  const summary = document.querySelector(".member-card-summary");
  const back = document.querySelector(".member-card-stack .mc-back");

  if (!summary || !back) {
    showToast("Tampilan kartu belum siap. Coba lagi.", "error");
    return null;
  }

  const sheet = document.createElement("div");
  sheet.className = "print-card-sheet";

  const front = summary.cloneNode(true);
  front.className = "member-card-summary member-card-sheet-card";

  const backClone = back.cloneNode(true);
  backClone.className = "member-card-premium mc-back member-card-sheet-card";

  sheet.append(front, backClone);
  document.body.appendChild(sheet);
  return sheet;
}

async function downloadMemberCard() {
  if (!currentMemberId) return;

  const sheet = createMemberCardSheet();
  if (!sheet) return;

  sheet.classList.add("is-download-clone");

  try {
    if (typeof window.html2canvas !== "function") {
      throw new Error("html2canvas tidak dimuat");
    }

    const canvas = await window.html2canvas(sheet, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });

    downloadDataUrl(canvas.toDataURL("image/png", 1), `${currentMemberId}-kartu-member.png`);
  } catch (err) {
    console.error(err);
    showToast("Kartu belum dapat diunduh. Silakan gunakan Cetak Kartu.", "error");
  } finally {
    sheet.remove();
  }
}

document.getElementById("downloadMyQrBtn").addEventListener("click", downloadMemberCard);

function printMemberCard() {
  const sheet = createMemberCardSheet();
  if (!sheet) return;

  sheet.classList.add("is-print-target");
  window.print();
  setTimeout(() => sheet.remove(), 500);
}

document.getElementById("printMyCardBtn").addEventListener("click", printMemberCard);

// Change Password
document.getElementById("passwordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser?.email) return;

  const currentPassword = document.getElementById("currentPassword").value;
  const newPassword = document.getElementById("newPassword").value;
  const confirmPassword = document.getElementById("confirmPassword").value;
  const msgEl = document.getElementById("passwordMessage");
  const btn = document.getElementById("savePasswordBtn");

  if (newPassword !== confirmPassword) {
    msgEl.textContent = "Konfirmasi password baru tidak sama.";
    msgEl.className = "inline-alert error";
    return;
  }

  btn.disabled = true;
  msgEl.textContent = "Memperbarui password...";
  msgEl.className = "inline-alert info";

  try {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
    await updatePassword(currentUser, newPassword);
    e.target.reset();
    msgEl.textContent = "Password berhasil diperbarui.";
    msgEl.className = "inline-alert success";
    showToast("Password berhasil diperbarui.", "success");
  } catch (err) {
    console.error(err);
    const messages = {
      "auth/invalid-credential": "Password saat ini tidak sesuai.",
      "auth/wrong-password": "Password saat ini tidak sesuai.",
      "auth/weak-password": "Password baru terlalu lemah. Gunakan minimal 6 karakter.",
      "auth/requires-recent-login": "Sesi terlalu lama. Keluar lalu masuk kembali sebelum mengganti password.",
    };
    msgEl.textContent = messages[err.code] || "Password gagal diperbarui. Coba masuk kembali lalu ulangi.";
    msgEl.className = "inline-alert error";
  } finally {
    btn.disabled = false;
  }
});

// Connect mobile dashboard QR button to the existing QR modal
document.getElementById("mobilePassQrBtn").addEventListener("click", () => brightQrModal.classList.remove("hidden"));

// Summary Card Actions
document.getElementById("copySummaryCodeBtn").addEventListener("click", async () => {
  if (!currentMemberId) return;
  try {
    await navigator.clipboard.writeText(currentMemberId);
    showToast(`ID Member ${currentMemberId} disalin.`, "success");
  } catch {
    showToast(`ID Member: ${currentMemberId}`);
  }
});

document.getElementById("openSummaryBrightQrBtn").addEventListener("click", () => {
  brightQrModal.classList.remove("hidden");
});

document.getElementById("printSummaryCardBtn").addEventListener("click", printMemberCard);
document.getElementById("downloadSummaryQrBtn").addEventListener("click", downloadMemberCard);

document.getElementById("desktopPassQrBtn").addEventListener("click", () => brightQrModal.classList.remove("hidden"));

// Listener download QR lama dinonaktifkan; unduhan kartu ditangani oleh downloadMemberCard.
