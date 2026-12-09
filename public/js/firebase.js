import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAnalytics, isSupported as isAnalyticsSupported } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-analytics.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCHUotztnVsLWIlVlf0mnuXdKORwEUqZbA",
  authDomain: "kedai-uptoyou.firebaseapp.com",
  projectId: "kedai-uptoyou",
  storageBucket: "kedai-uptoyou.firebasestorage.app",
  messagingSenderId: "495614870617",
  appId: "1:495614870617:web:71182690837c5316d01d48",
  measurementId: "G-9905KB85VV",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Initialize Analytics only when supported (avoids errors in restricted/offline browsers)
isAnalyticsSupported()
  .then((supported) => {
    if (supported) getAnalytics(app);
  })
  .catch(() => {});

/**
 * Generate a crisp QR code data URL locally in browser, with qrserver fallback.
 */
export async function generateQrDataUrl(text) {
  const payload = String(text || "").trim();
  if (!payload) return "";
  try {
    const QRCode = (await import("https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm")).default;
    return await QRCode.toDataURL(payload, {
      width: 280,
      margin: 1,
      color: {
        dark: "#2C1B18",
        light: "#FFFFFF",
      },
      errorCorrectionLevel: "M",
    });
  } catch {
    return `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(payload)}`;
  }
}
