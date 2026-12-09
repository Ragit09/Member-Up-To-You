import {
  apiFetch,
  bindPasswordToggles,
  downloadDataUrl,
  escapeHtml,
  formatDateTime,
  showToast,
} from "./ui.js";

let memberState = null;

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
  await apiFetch("/api/auth/logout", { method: "POST" });
  window.location.replace("/login");
});

// ========================
// INIT & DATA LOADING
// ========================
(async () => {
  bindPasswordToggles(document);
  try {
    const data = await apiFetch("/api/member/dashboard");
    if (data.user.role === "admin") {
      window.location.replace("/admin");
      return;
    }
    memberState = data;
    renderMemberDashboard();
  } catch {
    window.location.replace("/login");
  }
})();

function renderMemberDashboard() {
  const { user, rules, transactionCount, transactions, qrDataUrl } = memberState;
  const cost = rules.redeemCostPerCup;
  const readyCups = Math.floor(user.points / cost);
  const remainder = user.points % cost;
  const pct = readyCups > 0 && remainder === 0 ? 100 : Math.min(100, Math.round((remainder / cost) * 100));

  document.getElementById("sidebarMemberName").textContent = user.name;
  document.getElementById("sidebarMemberCode").textContent = user.memberCode;
  document.getElementById("greetingName").textContent = user.name.split(" ")[0];

  document.getElementById("statPoints").textContent = user.points;
  document.getElementById("statRedeemed").textContent = user.totalCupsRedeemed;
  document.getElementById("statReadyReward").textContent = `${readyCups} free cup siap klaim`;
  document.getElementById("statTxCount").textContent = transactionCount;
  document.getElementById("statCupsBought").textContent = `${user.totalCupsBought} cup dibeli`;

  document.getElementById("dashProgressText").textContent =
    readyCups > 0
      ? `Kamu punya ${readyCups} Free Cup yang bisa langsung ditukar!`
      : `Kumpulkan ${cost - user.points} poin lagi untuk 1 Free Cup`;
  document.getElementById("dashProgressBadge").textContent = `${user.points} / ${cost} Poin`;
  document.getElementById("dashProgressFill").style.width = `${pct}%`;

  // Transactions Table
  document.getElementById("txCountBadge").textContent = `${transactionCount} transaksi`;
  const tbody = document.getElementById("memberTxBody");
  if (transactions.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Belum ada aktivitas transaksi.</td></tr>`;
  } else {
    tbody.innerHTML = transactions
      .map((tx) => {
        const isEarn = tx.type === "earn";
        const deltaText = isEarn ? `+${tx.pointsDelta} poin` : `${tx.pointsDelta} poin`;
        return `
          <tr>
            <td>${escapeHtml(formatDateTime(tx.createdAt))}</td>
            <td>
              <span class="badge ${isEarn ? "badge-success" : "badge-accent"}">
                ${isEarn ? "Pembelian Cup" : "Redeem Free Cup"}
              </span>
            </td>
            <td>${tx.cups} cup</td>
            <td><strong style="color: ${isEarn ? "var(--success)" : "var(--caramel)"};">${deltaText}</strong></td>
            <td>${tx.balanceAfter} poin</td>
            <td style="color: var(--text-muted);">${escapeHtml(tx.note || "-")}</td>
          </tr>
        `;
      })
      .join("");
  }

  // Digital Card
  document.getElementById("cardName").textContent = user.name;
  document.getElementById("cardQrImg").src = qrDataUrl;

  // Bright QR Modal
  document.getElementById("brightQrImg").src = qrDataUrl;
  document.getElementById("brightQrName").textContent = user.name;

  // Rewards Tab
  document.getElementById("rewardEarnTitle").textContent = `+${rules.pointsPerCup} poin per cup`;
  document.getElementById("rewardRedeemTitle").textContent = `${cost} poin = 1 Free Cup`;
  document.getElementById("rewardStatusHeading").textContent = `${user.points} Poin Tersedia`;
  document.getElementById("rewardStatusSub").textContent =
    readyCups > 0
      ? `Selamat! Kamu bisa menukarkan ${readyCups} Free Cup sekarang di kasir.`
      : `Kurang ${cost - user.points} poin lagi (${Math.ceil((cost - user.points) / rules.pointsPerCup)} cup) untuk mendapatkan 1 Free Cup.`;

  // Profile Tab
  document.getElementById("profCode").textContent = user.memberCode;
  document.getElementById("profName").textContent = user.name;
  document.getElementById("profEmail").textContent = user.email;
  document.getElementById("profPhone").textContent = user.phone;
  document.getElementById("profAddress").textContent = user.address;
}

// Card Actions
document.getElementById("copyCodeBtn").addEventListener("click", async () => {
  if (!memberState?.user?.memberCode) return;
  try {
    await navigator.clipboard.writeText(memberState.user.memberCode);
    showToast(`ID Member ${memberState.user.memberCode} disalin.`, "success");
  } catch {
    showToast(`ID Member: ${memberState.user.memberCode}`);
  }
});

const brightQrModal = document.getElementById("brightQrModal");
document.getElementById("openBrightQrBtn").addEventListener("click", () => brightQrModal.classList.remove("hidden"));
document.getElementById("closeBrightQr").addEventListener("click", () => brightQrModal.classList.add("hidden"));
brightQrModal.addEventListener("click", (e) => {
  if (e.target === brightQrModal) brightQrModal.classList.add("hidden");
});

document.getElementById("downloadMyQrBtn").addEventListener("click", () => {
  if (!memberState) return;
  downloadDataUrl(memberState.qrDataUrl, `${memberState.user.memberCode}-qr.png`);
});

// Change Password
document.getElementById("passwordForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const currentPassword = document.getElementById("currentPassword").value;
  const newPassword = document.getElementById("newPassword").value;
  const confirmPassword = document.getElementById("confirmPassword").value;
  const msgEl = document.getElementById("passwordMessage");
  const btn = document.getElementById("savePasswordBtn");

  if (newPassword !== confirmPassword) {
    msgEl.textContent = "Konfirmasi password baru tidak cocok.";
    msgEl.className = "inline-alert error";
    return;
  }

  btn.disabled = true;
  try {
    const res = await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: { currentPassword, newPassword },
    });
    e.target.reset();
    msgEl.textContent = res.message || "Password berhasil diperbarui.";
    msgEl.className = "inline-alert success";
    showToast("Password berhasil diperbarui.", "success");
  } catch (err) {
    msgEl.textContent = err.message;
    msgEl.className = "inline-alert error";
  } finally {
    btn.disabled = false;
  }
});
