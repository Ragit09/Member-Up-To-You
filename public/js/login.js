import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { auth, db } from "./firebase.js";
import { bindPasswordToggles } from "./ui.js";

const loginForm = document.getElementById("loginForm");
const emailInput = document.getElementById("loginEmail");
const passwordInput = document.getElementById("loginPassword");
const authMessage = document.getElementById("authMessage");
const submitBtn = document.getElementById("loginSubmitBtn");

let formFlowInProgress = false;

bindPasswordToggles(document);

function showMessage(text, type = "error") {
  authMessage.textContent = text;
  authMessage.className = `inline-alert ${type}`;
}

async function routeUser(user) {
  const profile = await getDoc(doc(db, "users", user.uid));
  if (!profile.exists()) {
    await signOut(auth);
    showMessage("Akun belum memiliki role. Hubungi administrator.", "error");
    return;
  }
  const role = profile.data().role;
  if (role === "admin") {
    window.location.replace("./admin.html");
  } else if (role === "customer") {
    window.location.replace("./customer.html");
  } else {
    await signOut(auth);
    showMessage("Role akun tidak dikenali.", "error");
  }
}

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  formFlowInProgress = true;
  submitBtn.disabled = true;
  showMessage("Memeriksa akun...", "info");

  try {
    const credential = await signInWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
    showMessage("Login berhasil! Mengarahkan...", "success");
    await routeUser(credential.user);
  } catch (err) {
    console.error(err);
    const msg =
      err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" || err.code === "auth/user-not-found"
        ? "Email atau password tidak cocok."
        : err.code === "auth/too-many-requests"
          ? "Terlalu banyak percobaan login. Tunggu sebentar lalu coba lagi."
          : "Login gagal. Periksa koneksi internet dan konfigurasi Firebase.";
    showMessage(msg, "error");
  } finally {
    formFlowInProgress = false;
    submitBtn.disabled = false;
  }
});

onAuthStateChanged(auth, (user) => {
  if (user && !formFlowInProgress) {
    routeUser(user).catch((err) => {
      console.error(err);
      showMessage("Tidak dapat membaca role akun. Periksa aturan Firestore.", "error");
    });
  }
});
